# Offline QR support

Only the trusted popup loads these files. Keys/images never go to a QR service.

- qrcode-generator 2.0.4 (`dist/qrcode.js`), MIT: https://github.com/kazuhikoarase/qrcode-generator
- jsQR 1.4.0 (`dist/jsQR.js`), Apache-2.0: https://github.com/cozmo/jsQR

Vendored from the pinned npm tarballs after checking their SHA-512 integrity.
Original license files are included. QR contains ASCII Base64 of the exact UTF-8
key, so Persian/emoji keys survive scanner and device differences.

## Hybrid key encapsulation

`noble-pq.js` bundles the `ml_kem768_p256` export from `@noble/post-quantum` 0.7.1 with `@noble/curves` and `@noble/hashes` 2.4.0. Chrome, Firefox and Android load the same bundled script locally. The package is MIT-licensed and its maintainers document the implementation's [audit and timing limitations](https://github.com/paulmillr/noble-post-quantum#security).

To reproduce the bundle, run the following in an empty directory. The SHA-256 of `noble-pq.js` is `9a3529970092c60b8f10518c973a3e36c0f0eb302a0f410319de27c7337c8afd`.

```sh
npm install --save-exact @noble/post-quantum@0.7.1 @noble/curves@2.4.0 @noble/hashes@2.4.0 @noble/ciphers@2.4.0 esbuild@0.27.2
cat > noble-pq-entry.js <<'EOF'
import { ml_kem768_p256 } from "@noble/post-quantum/hybrid.js";
globalThis.CipherGapShared.hybridKem = ml_kem768_p256;
EOF
./node_modules/.bin/esbuild noble-pq-entry.js --bundle --format=iife --target=es2020 \
  --legal-comments=none --banner:js='// Generated from pinned noble packages. See README.md and noble-pq-LICENSE.txt.' \
  --outfile=noble-pq.js
```
