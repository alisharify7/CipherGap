# CipherGap development instructions

- Implement every feature for the Chrome extension, Firefox extension, and Android app. Make it available through the normal user interface on each platform.
- Use the shared `CipherGap/` code for common behavior and update platform-specific integration where needed. After each implementation, bring the other platforms up to date in the same change using the existing Firefox and Android synchronization workflows.
- Verify the feature on all three platforms, including interoperability for shared protocols and formats. Report any platform validation that is still pending before calling the feature complete.
