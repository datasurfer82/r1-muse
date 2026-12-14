# R1 model

`r1.json` and `r1.mesh` hold the 3D shape the installer page draws. They are adapted from
["Rabbit R1 | AI"](https://sketchfab.com/3d-models/rabbit-r1-ai-603e8491e9494904827369f6408a265a) by
[ItsKevin](https://sketchfab.com/ItsKevin) on Sketchfab, licensed under
[Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/).

Changes: `scripts/convert-r1-model.py` stores the points as 16-bit numbers and the normals as 8-bit numbers,
names the parts, and leaves out the USB pins and the model's own screen picture. `r1.js` sets the colours and
adds the lit display.
