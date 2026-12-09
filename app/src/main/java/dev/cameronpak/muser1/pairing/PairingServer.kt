/*
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 * Licensed under the Apache License, Version 2.0.
 */
package dev.cameronpak.muser1.pairing

import android.Manifest
import android.bluetooth.*
import android.bluetooth.le.AdvertiseCallback
import android.bluetooth.le.AdvertiseData
import android.bluetooth.le.AdvertiseSettings
import android.content.Context
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Build
import android.os.ParcelUuid
import dev.cameronpak.muser1.DeviceCredentials
import dev.cameronpak.muser1.DeviceIdentity
import dev.cameronpak.muser1.gadget.GadgetSession
import kotlinx.coroutines.*
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONObject
import java.nio.charset.StandardCharsets.UTF_8
import java.util.UUID
import java.util.concurrent.ConcurrentLinkedQueue

class PairingServer(
    private val context: Context,
    val identity: DeviceIdentity,
    private val sdkTokenProvider: () -> String?,
    private val onProvisioned: (DeviceCredentials) -> Boolean,
    private val onStatus: (String) -> Unit,
    /** Non-null turns on the Bluetooth gadget link: the musegadgets service next to setup, confirmed by a press. */
    private val gadgetKey: (() -> ByteArray?)? = null,
    private val saveGadgetKey: (ByteArray) -> Unit = {},
    private val battery: () -> Int = { 100 },
    /** The current token pair, for the sealed hand-over to the owner's phone. */
    private val currentCredentials: () -> DeviceCredentials? = { null },
    /** The phone swapped the token pair for a new one and handed it back. True once it is stored. */
    private val saveTokens: (access: String, refresh: String) -> Boolean = { _, _ -> false },
) : AutoCloseable {
    internal val gadget: GadgetSession? = gadgetKey?.let { key -> GadgetSession(key, battery, { control, bytes ->
        (if (control) controlChar else dataChar)?.let { synchronized(this) { if (peer != null) { outgoing.add(it to bytes); notifyNext() } } }
    }, { if (dev.cameronpak.muser1.BuildConfig.DEBUG) android.util.Log.i("Gadget", it) },
        credentials = { currentCredentials()?.let { Triple(identity.nodeId, it.accessToken, it.refreshToken) } },
        saveTokens = { access, refresh -> saveTokens(access, refresh) },
        room = { mtu - 3 }) }
    private var controlChar: BluetoothGattCharacteristic? = null
    private var dataChar: BluetoothGattCharacteristic? = null
    private val pendingServices = ArrayDeque<BluetoothGattService>()
    private val advertisedName get() = if (gadgetKey != null) identity.gadgetName else identity.bleName
    /** What a read of the setup TX characteristic returns: the last plaintext status, or that the last one was encrypted. */
    @Volatile private var lastStatus = ""
    private var ticker: Job? = null
    private var startedAt = 0L
    private val stale = java.util.Collections.synchronizedSet(HashSet<String>())
    private var armed = false
    private var pressed = false
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val assembler = BleFraming.Assembler()
    private val crypto = PairingCrypto(identity.deviceId, identity.nodeId, identity.mac)
    private val outgoing = ConcurrentLinkedQueue<Pair<BluetoothGattCharacteristic, ByteArray>>()
    private var manager: BluetoothManager? = null
    private var server: BluetoothGattServer? = null
    private var advertiser: android.bluetooth.le.BluetoothLeAdvertiser? = null
    private var tx: BluetoothGattCharacteristic? = null
    private var peer: BluetoothDevice? = null
    private var mtu = 23
    private var notifying = false
    private var closeAfterDrain = false
    private var generation = 0L
    private var provisioning = false
    private var subscribed = false
    private val namePreferences = context.getSharedPreferences("pairing-bluetooth", Context.MODE_PRIVATE)
    @Volatile private var running = false

    @Synchronized fun start(): Boolean {
        if (running) return true
        if (Build.VERSION.SDK_INT >= 31 &&
            (context.checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) != PackageManager.PERMISSION_GRANTED ||
             context.checkSelfPermission(Manifest.permission.BLUETOOTH_ADVERTISE) != PackageManager.PERMISSION_GRANTED)) {
            onStatus("Bluetooth permissions are required")
            return false
        }
        return try {
            manager = context.getSystemService(BluetoothManager::class.java)
            val adapter = manager?.adapter
            if (adapter == null || !adapter.isEnabled || !adapter.isMultipleAdvertisementSupported) {
                onStatus("Bluetooth LE peripheral mode is unavailable")
                false
            } else {
                startedAt = android.os.SystemClock.elapsedRealtime()
                server = manager!!.openGattServer(context, callback) ?: return false
                val service = BluetoothGattService(SERVICE_UUID, BluetoothGattService.SERVICE_TYPE_PRIMARY)
                val rx = BluetoothGattCharacteristic(RX_UUID,
                    BluetoothGattCharacteristic.PROPERTY_WRITE or BluetoothGattCharacteristic.PROPERTY_WRITE_NO_RESPONSE,
                    BluetoothGattCharacteristic.PERMISSION_WRITE)
                tx = BluetoothGattCharacteristic(TX_UUID,
                    BluetoothGattCharacteristic.PROPERTY_READ or BluetoothGattCharacteristic.PROPERTY_NOTIFY,
                    BluetoothGattCharacteristic.PERMISSION_READ).also {
                    it.addDescriptor(BluetoothGattDescriptor(CCCD_UUID,
                        BluetoothGattDescriptor.PERMISSION_READ or BluetoothGattDescriptor.PERMISSION_WRITE))
                }
                service.addCharacteristic(rx); service.addCharacteristic(tx)
                advertiser = adapter.bluetoothLeAdvertiser ?: run { close(); return false }
                // Android advertises only the adapter's local name. Restore it after the pairing window.
                if (!namePreferences.contains("previous")) namePreferences.edit().putString("previous", adapter.name).commit()
                if (!adapter.setName(advertisedName)) { close(); return false }
                running = true
                // The session's clock: reply-audio credit, and asking the phone again for the tunnel. It runs here,
                // not in a screen's scope, so it lives exactly as long as this server does.
                ticker?.cancel()
                ticker = scope.launch { while (true) { delay(250); try { gadget?.tick() } catch (_: Exception) {} } }
                pendingServices.clear()
                if (gadget != null) { crypto.policy = "confirm_press"; pendingServices += gadgetServices() }
                if (!server!!.addService(service)) { close(); return false }
                // A link left over from before this start has lost its subscriptions. Drop it so the phone connects afresh.
                onStatus("Opening pairing")
                true
            }
        } catch (_: SecurityException) { close(); onStatus("Bluetooth permissions are required"); false }
          catch (_: Exception) { close(); onStatus("Bluetooth setup failed"); false }
    }

    @Synchronized override fun close() {
        running = false
        generation++
        provisioning = false
        scope.coroutineContext.cancelChildren()
        rotation?.cancel()
        try { advertiser?.stopAdvertising(advertiseCallback) } catch (_: Exception) {}
        try { advertiser?.stopAdvertisingSet(setCallback) } catch (_: Exception) {}
        activeSet = null
        try { server?.close() } catch (_: Exception) {}
        try {
            val previous = namePreferences.getString("previous", null)
            if (previous != null) {
                if (manager?.adapter?.name == advertisedName) manager?.adapter?.setName(previous)
                namePreferences.edit().remove("previous").commit()
            }
        } catch (_: Exception) {}
        advertiser = null; server = null; peer = null; tx = null
        outgoing.clear(); notifying = false; closeAfterDrain = false; assembler.reset(); crypto.reset()
    }

    private val advertiseCallback = object : AdvertiseCallback() {
        override fun onStartFailure(errorCode: Int) { onStatus("Bluetooth advertising failed ($errorCode)"); close() }
        override fun onStartSuccess(settingsInEffect: AdvertiseSettings) { onStatus("Pairing as ${advertisedName}") }
    }

    private val callback = object : BluetoothGattServerCallback() {
        override fun onServiceAdded(status: Int, service: BluetoothGattService) {
            if (status != BluetoothGatt.GATT_SUCCESS) { close(); onStatus("Bluetooth service failed"); return }
            synchronized(this@PairingServer) { pendingServices.removeFirstOrNull() }?.let { server?.addService(it); return }
            scope.launch {
                repeat(20) { if (manager?.adapter?.name == advertisedName) return@repeat; delay(50) }
                synchronized(this@PairingServer) {
                    if (!running) return@launch
                    if (gadget != null) { advertiseGadget(); return@launch }
                    val settings = AdvertiseSettings.Builder().setAdvertiseMode(AdvertiseSettings.ADVERTISE_MODE_LOW_LATENCY)
                        .setConnectable(true).setTimeout(0).setTxPowerLevel(AdvertiseSettings.ADVERTISE_TX_POWER_MEDIUM).build()
                    val data = AdvertiseData.Builder().addServiceUuid(ParcelUuid(if (gadget != null) MG_SERVICE else SERVICE_UUID)).setIncludeDeviceName(false).build()
                    val scan = AdvertiseData.Builder().setIncludeDeviceName(true).build()
                    advertiser?.startAdvertising(settings, data, scan, advertiseCallback)
                }
            }
        }
        override fun onConnectionStateChange(device: BluetoothDevice, status: Int, newState: Int) {
            synchronized(this@PairingServer) {
                android.util.Log.i("Gadget", if (newState == BluetoothProfile.STATE_CONNECTED) "bluetooth: a device connected" else "bluetooth: a device disconnected")
                if (newState == BluetoothProfile.STATE_CONNECTED) {
                    // In gadget mode the phone is whichever device first talks to these services: Android also reports
                    // speakers and other links here, and they must neither take the place nor be cut off.
                    if (gadget == null) { if (peer != null && peer != device) server?.cancelConnection(device) else peer = device }
                    // A link that was already up when this server started has lost its subscriptions, and the phone
                    // does not know. Drop it so the phone connects afresh.
                    // Android only lets a server end a link it has claimed first, so claim it, then let it go.
                    else if (android.os.SystemClock.elapsedRealtime() - startedAt < 3000 && stale.add(device.address)) {
                        android.util.Log.i("Gadget", "bluetooth: dropping a link left from before")
                        try { server?.connect(device, false) } catch (_: Exception) {}
                        scope.launch { delay(500); try { server?.cancelConnection(device) } catch (_: Exception) {} }
                    }
                } else if (device == peer) { clearSession(); if (gadget != null) readvertise() }
            }
        }
        override fun onMtuChanged(device: BluetoothDevice, value: Int) { if (device == peer || gadget != null) mtu = value.coerceIn(23, 512) }
        override fun onCharacteristicReadRequest(device: BluetoothDevice, requestId: Int, offset: Int, characteristic: BluetoothGattCharacteristic) {
            val fixed = when (characteristic.uuid) {
                short(0x2A19) -> byteArrayOf(battery().coerceIn(0, 100).toByte())
                short(0x2A29) -> "Rabbit".toByteArray()
                short(0x2A24) -> "r1".toByteArray()
                short(0x2A26) -> dev.cameronpak.muser1.BuildConfig.VERSION_NAME.toByteArray()
                short(0x2A28) -> "mg1".toByteArray()
                else -> null
            }
            if (fixed != null && gadget != null) { server?.sendResponse(device, requestId, BluetoothGatt.GATT_SUCCESS, offset, fixed.drop(offset).toByteArray()); return }
            if ((device != peer && !(gadget != null && peer == null)) || characteristic.uuid != TX_UUID || offset != 0) respond(device, requestId, BluetoothGatt.GATT_INVALID_OFFSET)
            else server?.sendResponse(device, requestId, BluetoothGatt.GATT_SUCCESS, 0, (if (gadget != null) lastStatus else "").toByteArray(UTF_8))
        }
        override fun onCharacteristicWriteRequest(device: BluetoothDevice, requestId: Int, characteristic: BluetoothGattCharacteristic,
            preparedWrite: Boolean, responseNeeded: Boolean, offset: Int, value: ByteArray) {
            if (gadget != null && peer == null) peer = device
            if (gadget != null && device == peer && !preparedWrite && offset == 0 &&
                (characteristic.uuid == MG_CONTROL || characteristic.uuid == MG_DATA || characteristic.uuid == NUS_RX)) {
                if (responseNeeded) respond(device, requestId, BluetoothGatt.GATT_SUCCESS)
                try { when (characteristic.uuid) { MG_CONTROL -> gadget.onControl(value); MG_DATA -> gadget.onData(value) } }
                catch (e: Exception) { android.util.Log.i("Gadget", "command failed: " + e.javaClass.simpleName) }
                return
            }
            val valid = device == peer && characteristic.uuid == RX_UUID && !preparedWrite && offset == 0 && value.size <= 512
            if (responseNeeded) respond(device, requestId, if (valid) BluetoothGatt.GATT_SUCCESS else BluetoothGatt.GATT_FAILURE)
            synchronized(this@PairingServer) { if (valid && subscribed) assembler.feed(value)?.let(::handle) }
        }
        override fun onDescriptorWriteRequest(device: BluetoothDevice, requestId: Int, descriptor: BluetoothGattDescriptor,
            preparedWrite: Boolean, responseNeeded: Boolean, offset: Int, value: ByteArray) {
            val valid = (device == peer || (gadget != null && peer == null)) && descriptor.uuid == CCCD_UUID && !preparedWrite && offset == 0 &&
                (value.contentEquals(BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE) || value.contentEquals(BluetoothGattDescriptor.DISABLE_NOTIFICATION_VALUE))
            if (gadget != null && peer == null) peer = device
            val on = value.contentEquals(BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE)
            when (descriptor.characteristic.uuid) {
                MG_CONTROL -> if (valid) gadget?.subscribed(true, on)
                MG_DATA -> if (valid) gadget?.subscribed(false, on)
                NUS_TX -> {}
                else -> if (valid) subscribed = on
            }
            if (responseNeeded) respond(device, requestId, if (valid) BluetoothGatt.GATT_SUCCESS else BluetoothGatt.GATT_FAILURE)
        }
        override fun onNotificationSent(device: BluetoothDevice, status: Int) {
            synchronized(this@PairingServer) {
                if (device != peer) return
                notifying = false
                if (status != BluetoothGatt.GATT_SUCCESS) { clearSession(); return }
                notifyNext()
            }
        }
    }

    private fun respond(device: BluetoothDevice, id: Int, status: Int) { server?.sendResponse(device, id, status, 0, null) }
    private fun short(id: Int) = UUID.fromString(String.format("%08x-0000-1000-8000-00805f9b34fb", id))
    private fun gadgetServices(): List<BluetoothGattService> {
        fun channel(id: UUID) = BluetoothGattCharacteristic(id, BluetoothGattCharacteristic.PROPERTY_WRITE_NO_RESPONSE or
            BluetoothGattCharacteristic.PROPERTY_NOTIFY, BluetoothGattCharacteristic.PERMISSION_WRITE).apply {
            addDescriptor(BluetoothGattDescriptor(CCCD_UUID, BluetoothGattDescriptor.PERMISSION_READ or BluetoothGattDescriptor.PERMISSION_WRITE)) }
        fun text(id: Int) = BluetoothGattCharacteristic(short(id), BluetoothGattCharacteristic.PROPERTY_READ, BluetoothGattCharacteristic.PERMISSION_READ)
        controlChar = channel(MG_CONTROL); dataChar = channel(MG_DATA)
        return listOf(
            BluetoothGattService(MG_SERVICE, BluetoothGattService.SERVICE_TYPE_PRIMARY).apply { addCharacteristic(controlChar); addCharacteristic(dataChar) },
            BluetoothGattService(short(0x180F), BluetoothGattService.SERVICE_TYPE_PRIMARY).apply { addCharacteristic(text(0x2A19)) },
            BluetoothGattService(short(0x180A), BluetoothGattService.SERVICE_TYPE_PRIMARY).apply {
                addCharacteristic(text(0x2A29)); addCharacteristic(text(0x2A24)); addCharacteristic(text(0x2A26)); addCharacteristic(text(0x2A28)) },
            BluetoothGattService(NUS, BluetoothGattService.SERVICE_TYPE_PRIMARY).apply {
                addCharacteristic(BluetoothGattCharacteristic(NUS_RX, BluetoothGattCharacteristic.PROPERTY_WRITE or
                    BluetoothGattCharacteristic.PROPERTY_WRITE_NO_RESPONSE, BluetoothGattCharacteristic.PERMISSION_WRITE))
                addCharacteristic(BluetoothGattCharacteristic(NUS_TX, BluetoothGattCharacteristic.PROPERTY_NOTIFY, 0).apply {
                    addDescriptor(BluetoothGattDescriptor(CCCD_UUID, BluetoothGattDescriptor.PERMISSION_READ or BluetoothGattDescriptor.PERMISSION_WRITE)) }) })
    }
    /** Android stops a connectable advertisement when a phone connects. Start it again once the phone has gone. */
    private fun readvertise() { scope.launch { delay(400); synchronized(this@PairingServer) { if (running && peer == null) advertiseGadget() } } }

    private var rotation: Job? = null
    private val setCallback = object : android.bluetooth.le.AdvertisingSetCallback() {
        override fun onAdvertisingSetStarted(set: android.bluetooth.le.AdvertisingSet?, txPower: Int, status: Int) {
            if (status != ADVERTISE_SUCCESS || set == null) { android.util.Log.i("Gadget", "bluetooth: advertising failed $status"); return }
            activeSet = set
            onStatus("Pairing as ${advertisedName}")
            // One advertiser, so one address, taking turns between the gadget service and the setup service: a phone
            // that looks for either finds the same device (muse-gadget-sdk, protocols/README.md, Gadget setup v2).
            rotation?.cancel()
            rotation = scope.launch { var setup = false
                while (true) { delay(1500); setup = !setup; try { set.setAdvertisingData(advertisement(setup)) } catch (_: Exception) { break } } }
        }
    }
    private fun advertisement(setup: Boolean): AdvertiseData =
        if (!setup) AdvertiseData.Builder().addServiceUuid(ParcelUuid(MG_SERVICE)).setIncludeDeviceName(false).build()
        // Flags: bit 0 set up, bit 1 a Bluetooth gadget. Company id 0xFFFF is the test id the protocol names.
        else AdvertiseData.Builder().addServiceUuid(ParcelUuid(SERVICE_UUID))
            .addManufacturerData(0xFFFF, byteArrayOf(if (currentCredentials() != null) 3 else 2)).setIncludeDeviceName(false).build()
    private var activeSet: android.bluetooth.le.AdvertisingSet? = null
    private fun advertiseGadget() {
        // Android switches the set off when a phone connects. Switch the same set back on: stopping and starting one
        // callback in quick succession can leave nothing advertising.
        activeSet?.let { set -> try { set.enableAdvertising(true, 0, 0); android.util.Log.i("Gadget", "bluetooth: advertising again"); return } catch (_: Exception) { activeSet = null } }
        rotation?.cancel()
        val parameters = android.bluetooth.le.AdvertisingSetParameters.Builder().setLegacyMode(true).setConnectable(true).setScannable(true)
            // INTERVAL_LOW is the short interval (100 ms). INTERVAL_HIGH is one advertisement a second: with two
            // advertisements taking turns, a phone scanning in the background could go minutes without seeing this r1.
            .setInterval(android.bluetooth.le.AdvertisingSetParameters.INTERVAL_LOW)
            .setTxPowerLevel(android.bluetooth.le.AdvertisingSetParameters.TX_POWER_MEDIUM).build()
        try { advertiser?.startAdvertisingSet(parameters, advertisement(false), AdvertiseData.Builder().setIncludeDeviceName(true).build(), null, null, setCallback) }
        catch (e: Exception) { android.util.Log.i("Gadget", "bluetooth: advertising failed " + e.javaClass.simpleName) }
    }

    /**
     * This r1 swapped its token pair itself, so the copy the phone took at the start of this connection is stale.
     * End the link: the phone connects again and asks for the pair afresh.
     */
    @Synchronized fun dropPhone() {
        val device = peer ?: return
        android.util.Log.i("Gadget", "bluetooth: ending the link so the phone takes the new token pair")
        try { server?.connect(device, false) } catch (_: Exception) {}
        scope.launch { delay(500); try { server?.cancelConnection(device) } catch (_: Exception) {} }
    }

    /** The owner's confirmation on the r1 itself. It counts only after the phone has been told to wait for it. */
    @Synchronized fun press(): Boolean {
        if (!armed || !crypto.confirmed) return false
        armed = false; pressed = true; crypto.extend()
        val status = JSONObject().put("type", "status").put("status", "pairing_confirmed")
        sdkTokenProvider()?.takeIf { it.isNotBlank() }?.let { status.put("sdk_token", it) }
        sendEncrypted(status); onStatus("pairing_confirmed")
        return true
    }
    /**
     * Android changes this r1's Bluetooth address every few minutes, and the phone remembers a gadget by address.
     * Bonding hands the phone the key that lets it recognise the r1 under every later address. Called only once the
     * phone has proved it is the owner's, so it can never disturb a setup.
     */
    fun bond() {
        val device = synchronized(this) { peer } ?: return
        scope.launch {
            try {
                if (device.bondState != BluetoothDevice.BOND_NONE) { android.util.Log.i("Gadget", "bluetooth: bond state " + device.bondState); return@launch }
                // This Android build's Bluetooth service crashes when it shows a pairing code for a device whose name
                // it does not know. Ask for the phone's name first, and never bond without it.
                var asked = false
                repeat(10) {
                    if (device.name != null) return@repeat
                    if (!asked) { asked = true; android.util.Log.i("Gadget", "bluetooth: asking the phone's name, started=" + device.fetchUuidsWithSdp()) }
                    delay(700)
                }
                if (device.name == null) { android.util.Log.i("Gadget", "bluetooth: the phone's name is unknown, not bonding"); return@launch }
                android.util.Log.i("Gadget", "bluetooth: bonding started=" + device.createBond())
            } catch (e: Exception) { android.util.Log.i("Gadget", "bluetooth: bonding failed " + e.javaClass.simpleName) }
        }
    }
    @Synchronized fun dismiss() { if (armed) { armed = false; crypto.reset() } }

    @Synchronized private fun clearSession() { armed = false; pressed = false; gadget?.reset(); generation++; provisioning = false; subscribed = false; peer = null; mtu = 23; assembler.reset(); crypto.reset(); outgoing.clear(); notifying = false; closeAfterDrain = false }

    private fun handle(bytes: ByteArray) {
        val command = try { JSONObject(String(bytes, UTF_8)) } catch (_: Exception) { sendPlain("error_invalid_command"); return }
        if (dev.cameronpak.muser1.BuildConfig.DEBUG) android.util.Log.i("Gadget", "setup < " + command.optString("action").take(40))
        when (val action = command.optString("action")) {
            "get_device_info" -> send(JSONObject().put("type", "device_info").put("node_id", identity.nodeId)
                .put("device_id", identity.deviceId).put("mac", identity.mac).put("model", "hatch_link")
                .put("version", "1.0.0").put("build_sha", "").put("network_ready", online())
                .put("pairing_protocol", 5).put("pairing_auth", "none").put("pairing_auth_epoch", 0)
                .put("pairing_policy", crypto.policy).apply {
                    // "optional": this r1 joins Wi-Fi by itself, so the phone may hand over the token alone.
                    if (gadget != null) put("wifi", "optional").put("mgcommands", 1) })
            "pairing_client_hello" -> try { generation++; provisioning = false; armed = false; pressed = false; send(crypto.hello(command)) } catch (_: PairingException) { sendPlain("error_pairing_invalid_hello") }
            "pairing_encrypted" -> try { handleEncrypted(crypto.decrypt(command)) } catch (_: PairingException) {
                sendPlain("error_pairing_decrypt"); peer?.let { server?.cancelConnection(it) }
            }
            "wifi_scan", "provision", "provision_v2", "set_wifi", "set_auth", "ota", "device.ota", "unpair" -> sendPlain("error_encryption_required")
            else -> if (!crypto.confirmed) sendPlain("error_unknown_action")
        }
    }

    private fun handleEncrypted(command: JSONObject) {
        if (dev.cameronpak.muser1.BuildConfig.DEBUG) android.util.Log.i("Gadget", "setup < (encrypted) " + command.optString("action").take(40) + " keys=" + command.keys().asSequence().filter { !it.contains("token") && it != "password" }.joinToString(","))
        if (!crypto.confirmed && command.optString("action") != "pairing_client_finished") {
            resetWithError()
            return
        }
        when (command.optString("action")) {
            "pairing_client_finished" -> if (crypto.confirm(command) && gadget != null) {
                sendEncryptedStatus("confirm_required"); armed = true
            } else if (crypto.confirmed) {
                val status = JSONObject().put("type", "status").put("status", "pairing_confirmed")
                sdkTokenProvider()?.takeIf { it.isNotBlank() }?.let { status.put("sdk_token", it) }
                sendEncrypted(status)
            } else resetWithError()
            "wifi_scan" -> if (crypto.confirmed) sendEncrypted(JSONObject().put("type", "wifi_scan_result").put("networks",
                if (online()) JSONArray().put(JSONObject().put("ssid", "Current connection").put("rssi", -30).put("auth", "open")) else JSONArray()))
            "provision_v2" -> if (crypto.confirmed && (gadget == null || pressed)) provision(command) else sendEncryptedStatus("error_pairing_confirm_required")
            else -> sendEncryptedStatus("error_unknown_action")
        }
    }

    @Synchronized private fun provision(command: JSONObject) {
        if (provisioning) { sendEncryptedStatus("error_operation_in_progress"); return }
        val access = command.optString("access_token"); val refresh = command.optString("refresh_token")
        val api = command.optString("api_url_v2").ifBlank { "https://api.muse.ai" }.trimEnd('/')
        val noise = command.optString("noise_host").ifBlank { "hatch.metaaivm.com" }
        if (command.optString("token_type") != "device" || access.isBlank() || refresh.isBlank() ||
            !firstPartyApi(api) || !firstPartyNoise(noise)) { sendEncryptedStatus("error_missing_credentials"); return }
        crypto.extend()
        provisioning = true
        val stamp = generation
        scope.launch {
            try {
                // A gadget set up with no Wi-Fi details gets its token only, and reports no Wi-Fi steps.
                val tokenOnly = gadget != null && command.optString("ssid").isEmpty()
                synchronized(this@PairingServer) {
                    if (stamp != generation) return@launch
                    if (!tokenOnly) sendEncryptedStatus("wifi_connecting")
                    if (!online() && !tokenOnly) { sendEncryptedStatus("wifi_failed"); return@launch }
                    if (!tokenOnly) sendEncryptedStatus("wifi_connected")
                }
                val credentials = DeviceCredentials(identity.deviceId, access, refresh, api, noise)
                // Offline, a token-only setup is taken as it comes, as the SDK's Bluetooth gadgets take it: they never
                // reach Muse themselves. Online, the pair is checked first.
                val valid = (tokenOnly && !online()) || verify(credentials)
                synchronized(this@PairingServer) {
                    if (stamp != generation || !running || !crypto.confirmed) return@launch
                    if (!valid) { sendEncryptedStatus("auth_failed"); return@launch }
                    if (!onProvisioned(credentials)) { sendEncryptedStatus("error_storage"); return@launch }
                    if (gadget != null) saveGadgetKey(GadgetSession.proofKey(access, identity.nodeId))
                    sendEncryptedStatus("auth_ok")
                    // A gadget keeps its link for the phone. Its setup session is used up: a new setup needs a new hello and press.
                    if (gadget != null) { crypto.reset(); pressed = false } else closeAfterDrain = true
                    notifyNext()
                }
            } finally { synchronized(this@PairingServer) { if (stamp == generation) provisioning = false } }
        }
    }

    private fun verify(value: DeviceCredentials): Boolean = try {
        val response = OkHttpClient.Builder().followRedirects(false).callTimeout(java.time.Duration.ofSeconds(15)).build().newCall(
            Request.Builder().url("${value.apiUrlV2}/fetch_vms").header("Authorization", "Bearer ${value.accessToken}")
                .header("X-API-Version", "1.0.0").get().build()).execute()
        response.use { it.isSuccessful && (JSONObject(it.body?.string().orEmpty()).optJSONArray("vm_list")?.length() ?: 0) > 0 }
    } catch (_: Exception) { false }
    private fun firstPartyApi(value: String) = try { java.net.URI(value).let { uri ->
        val host = uri.host?.lowercase()?.trimEnd('.') ?: return@let false
        uri.scheme.equals("https", true) && uri.userInfo == null && (host == "api.muse.ai" || host.endsWith(".api.muse.ai"))
    } } catch (_: Exception) { false }
    private fun firstPartyNoise(value: String) = value.lowercase().trimEnd('.').let { host -> host == "metaaivm.com" || host.endsWith(".metaaivm.com") || host == "muse.ai" || host.endsWith(".muse.ai") }
    private fun online(): Boolean = context.getSystemService(ConnectivityManager::class.java).let { cm -> cm.getNetworkCapabilities(cm.activeNetwork)?.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) == true }
    private fun resetWithError() { crypto.reset(); sendPlain("error_pairing_decrypt"); peer?.let { server?.cancelConnection(it) } }
    private fun sendEncryptedStatus(status: String) { onStatus(status); sendEncrypted(JSONObject().put("type", "status").put("status", status)) }
    @Synchronized private fun sendEncrypted(value: JSONObject) { crypto.encrypt(value)?.let { lastStatus = "encrypted_status"; send(it) } }
    private fun sendPlain(value: String) { lastStatus = value.take(31); if (gadget != null && dev.cameronpak.muser1.BuildConfig.DEBUG) android.util.Log.i("Gadget", "setup > $value"); queue(value.toByteArray(UTF_8)) }
    private fun send(value: JSONObject) = queue(value.toString().toByteArray(UTF_8))
    @Synchronized private fun queue(value: ByteArray) { val target = tx ?: return; BleFraming.chunks(value, mtu).forEach { outgoing.add(target to it) }; notifyNext() }
    @Synchronized private fun notifyNext() {
        if (notifying) return
        val next = outgoing.poll()
        if (next == null) { if (closeAfterDrain) close(); return }
        val device = peer ?: return; val characteristic = next.first; val packet = next.second
        notifying = true
        val ok = if (Build.VERSION.SDK_INT >= 33) server?.notifyCharacteristicChanged(device, characteristic, false, packet) == BluetoothStatusCodes.SUCCESS
            else { @Suppress("DEPRECATION") characteristic.value = packet; @Suppress("DEPRECATION") server?.notifyCharacteristicChanged(device, characteristic, false) == true }
        if (!ok) { notifying = false; clearSession() }
    }

    companion object {
        val SERVICE_UUID: UUID = UUID.fromString("7fdd3d1c-38ea-46cf-8b46-314ecf5f240c")
        val RX_UUID: UUID = UUID.fromString("4d593029-28a2-4a6e-a1f0-3c2d5e8f9b01")
        val TX_UUID: UUID = UUID.fromString("d75dc4ca-7b2b-4e9c-8f0a-1d2e3f4a5b6c")
        private val CCCD_UUID: UUID = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb")
        val MG_SERVICE: UUID = UUID.fromString("65E6635D-174A-4AF0-805E-D1EDED7C2A63")
        val MG_CONTROL: UUID = UUID.fromString("732CE4AB-9F36-4F11-9147-0BAC4FCE97C4")
        val MG_DATA: UUID = UUID.fromString("5B84AFDF-3B31-4FEF-89E6-514A4A97ABB3")
        private val NUS: UUID = UUID.fromString("6E400001-B5A3-F393-E0A9-E50E24DCCA9E")
        private val NUS_RX: UUID = UUID.fromString("6E400002-B5A3-F393-E0A9-E50E24DCCA9E")
        private val NUS_TX: UUID = UUID.fromString("6E400003-B5A3-F393-E0A9-E50E24DCCA9E")
    }
}
