# CipherGap Android 0.2.0

Brings the 1.8.0 desktop features to Android and adopts the new teal design.
This build is **not yet published as a signed release**: the production signing
key is kept outside the repository, so the signed APK must be built by the
maintainer (`./android/gradlew -p android assembleRelease`, see `android/README.md`).
Continuous integration produces an unsigned/debug build for testing.

## In-app updates


CipherGap checks GitHub Releases at launch and under **Settings → App updates**. When a new stable Android version is available, tap **Download and install**. CipherGap verifies the checksum, package name, version, and production signing certificate before opening Android’s installer for confirmation. Install 0.2.0 manually to get the updater on an existing device.

## What's included

- Message format v2 with forward secrecy (daily key ratchet and retention
  window), HKDF/PBKDF2 key derivation and authenticated headers. **Both people
  must update**: Android 0.1.4 and desktop 1.7.0 cannot read v2 messages.
- Self-destructing messages (timer or burn after reading).
- New one-to-one key exchanges and new groups use hybrid ML-KEM-768 + P-256.
  Messages and files continue to use AES-256-GCM. Compare the 18-digit
  verification code for a new hybrid exchange on both devices.
- Secure group chats let you invite and approve members from the in-chat cards
  and the popup's Group section. New groups use hybrid key exchange to protect
  group key delivery and rotation.
- New teal theme, bottom tab bar and status hero in the in-app security screen
  and the in-chat controls (same shared core as the browser extension).
- The new storage settings (forward secrecy, retention, burned-message markers)
  are allowed for messenger pages; keys remain in the Keystore-encrypted store.

## Upgrading from 0.1.4

- The Android 0.2.0 APK uses version code 7. It must use the existing CipherGap
  production certificate to install over 0.1.4 and preserve app data.
- Android 8 or newer and a WebView provider supporting isolated script injection
  are required.
- Start a new exchange to protect future messages after both clients update.
  Create a new post-quantum group invitation and have members rejoin to upgrade
  an existing group. Retained keys can still open earlier messages and files.
- For a one-to-one exchange with an older client, use **Security → Advanced setup
  → Start legacy key exchange**.

## Not included

- The passphrase app lock is a browser-extension feature. On Android all keys
  are already stored in an Android Keystore-encrypted private store, and the
  lock control is hidden. A native biometric/device-credential lock is not part
  of this build.
- Not run on a physical device in this change set; validate on your device and
  WebView before distributing.
