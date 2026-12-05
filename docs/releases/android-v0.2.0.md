# CipherGap Android 0.2.0

The Android app adopts the same encryption core as the desktop extensions. New one-to-one exchanges and new groups default to hybrid **ML-KEM-768 + P-256**. Messages and files use AES-256-GCM, with support for version 2 packets, group key rotation and optional message timers.

## In-app updates

CipherGap checks GitHub Releases at launch and under **Settings → App updates**. When a new stable Android version is available, tap **Download and install**. CipherGap verifies the checksum, package name, version, and production signing certificate before opening Android’s installer for confirmation. Install 0.2.0 manually to get the updater on an existing device.

## Upgrading from 0.1.4

- The signed APK uses version code 7. It must use the existing CipherGap production certificate to install over 0.1.4 and preserve its app data.
- Android 8 or newer is required for installation. The app also needs a WebView provider that supports isolated script injection.
- To protect future messages in an existing chat, start a fresh exchange after both people update. Compare the 18-digit code in **Security** over a trusted channel. To start a new post-quantum group, create an invitation and have members rejoin.
- Retained keys can open earlier messages and files. Send version 2 messages only to contacts on a compatible build. **Security → Advanced setup → Start legacy key exchange** is available for one-to-one key setup with older clients.
