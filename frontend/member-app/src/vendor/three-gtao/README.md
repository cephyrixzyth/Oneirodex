# Ambient occlusion pass from three.js

three.js 0.188 removed `GTAOPass` and its two shaders. The library rooms still use it on the High quality setting, so the files are kept here.

They are copied from three 0.187.0 (`examples/jsm`), and `GTAOPass.d.ts` from `@types/three` 0.187.0. Only the import paths were changed. The original MIT license is in `LICENSE`.

If a three.js update changes `Pass`, `CopyShader` or `SimplexNoise`, check the rooms on High. If the rooms move to three's newer renderer, use its built-in `GTAONode` and delete this folder.
