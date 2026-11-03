# Third-party notices

This project vendors the following open-source assets so it can run without a
build step or a network connection at runtime.

## Three.js r160

- Location: `vendor/three/`
- Source: https://github.com/mrdoob/three.js
- License: MIT

```text
The MIT License

Copyright © 2010-2023 three.js authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```

## MediaPipe Tasks Vision

- Location: `vendor/mediapipe/`
- Source: https://github.com/google-ai-edge/mediapipe
- License: Apache License 2.0

The vendored `vision_bundle.js`, WebAssembly binaries and
`models/hand_landmarker.task` are distributed by Google under the Apache
License 2.0. A copy of the license is available at:

https://www.apache.org/licenses/LICENSE-2.0

The hand landmark model is provided through the MediaPipe model repository.

## Typefaces

The interface uses locally installed system typefaces (Bodoni/Didot/Palatino
or Songti-style serif fallbacks plus the operating system UI sans). No remote
font files are loaded.
