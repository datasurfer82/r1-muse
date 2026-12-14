#!/usr/bin/env python3
"""Converts the Sketchfab model "Rabbit R1 | AI" by ItsKevin (CC BY 4.0) into the two files the installer page draws.

    python3 -I scripts/convert-r1-model.py path/to/rabbit-r1.glb installer/model

Writes r1.json (the part list) and r1.mesh (points, normals and triangles). Points are stored as 16-bit
numbers and normals as 8-bit numbers. The USB pins and the model's own screen picture are left out.
"""
import json, struct, sys
from pathlib import Path

PARTS = {0: ('wheel', 'gloss', 'wheel'), 3: ('axle', 'gloss', 'wheel'), 1: ('button', 'button', 'ptt'), 2: ('glass', 'bezel', ''),
         4: ('barrel', 'gloss', 'eye'), 8: ('lens ring', 'black', 'eye'), 9: ('lens', 'black', 'eye'), 13: ('lens glass', 'clear', 'eye'),
         5: ('microphone', 'black', ''), 6: ('microphone', 'black', ''), 7: ('body', 'shell', ''), 10: ('window', 'clear', ''),
         11: ('window', 'clear', ''), 30: ('usb shell', 'metal', ''), 31: ('usb body', 'black', ''), 32: ('card tray', 'shell', '')}
SCREEN = 12
RANGE = 50.0  # millimetres either side of the centre

source, out = Path(sys.argv[1]), Path(sys.argv[2])
raw = source.read_bytes()
size = struct.unpack('<I', raw[12:16])[0]
doc = json.loads(raw[20:20 + size])
data = raw[20 + size + 8:]

def read(index, kind, width):
    accessor = doc['accessors'][index]; view = doc['bufferViews'][accessor['bufferView']]
    assert accessor['componentType'] == {'f': 5126, 'H': 5123, 'I': 5125}[kind], accessor
    start = view.get('byteOffset', 0) + accessor.get('byteOffset', 0)
    step = view.get('byteStride') or struct.calcsize(kind) * width
    return [struct.unpack_from('<' + kind * width, data, start + i * step) for i in range(accessor['count'])]

blob, parts = bytearray(), []
for index, mesh in enumerate(doc['meshes']):
    if index not in PARTS: continue
    name, material, group = PARTS[index]
    prim = mesh['primitives'][0]
    points = read(prim['attributes']['POSITION'], 'f', 3)
    normals = read(prim['attributes']['NORMAL'], 'f', 3)
    kind = 'H' if doc['accessors'][prim['indices']]['componentType'] == 5123 else 'I'
    corners = [i[0] for i in read(prim['indices'], kind, 1)]
    wide = len(points) > 65535
    part = {'name': name, 'material': material, 'group': group, 'points': len(points), 'corners': len(corners), 'wide': wide, 'at': len(blob)}
    for p in points: blob += struct.pack('<3h', *(max(-32767, min(32767, round(v / RANGE * 32767))) for v in p))
    blob += b'\0' * (-len(blob) % 4)
    for n in normals: blob += struct.pack('<3bx', *(max(-127, min(127, round(v * 127))) for v in n))
    blob += struct.pack('<%d%s' % (len(corners), 'I' if wide else 'H'), *corners)
    blob += b'\0' * (-len(blob) % 4)
    parts.append(part)

box = doc['accessors'][doc['meshes'][SCREEN]['primitives'][0]['attributes']['POSITION']]
out.mkdir(parents=True, exist_ok=True)
(out / 'r1.mesh').write_bytes(blob)
(out / 'r1.json').write_text(json.dumps({'range': RANGE, 'screen': {'min': box['min'][:2], 'max': box['max'][:2]}, 'parts': parts}))
print(len(parts), 'parts,', sum(p['corners'] for p in parts) // 3, 'triangles,', len(blob), 'bytes')
