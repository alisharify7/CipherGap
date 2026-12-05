package com.ciphergap.mobile;

import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONObject;

final class AndroidRelease {
    static final String REPOSITORY = "alisharify7/CipherGap";
    static final long MAX_APK_BYTES = 50L * 1024 * 1024;
    private static final String VERSION = "(0|[1-9][0-9]{0,8})\\.(0|[1-9][0-9]{0,8})\\.(0|[1-9][0-9]{0,8})";
    private static final Pattern VERSION_PATTERN = Pattern.compile(VERSION);
    private static final Pattern APK_NAME = Pattern.compile("ciphergap-android-(" + VERSION + ")\\.apk");
    final String version;
    final String url;
    final String digest;
    final long size;

    private AndroidRelease(String version, String url, String digest, long size) {
        this.version = version;
        this.url = url;
        this.digest = digest;
        this.size = size;
    }

    static AndroidRelease newest(JSONArray releases, String installedVersion, AndroidRelease best) {
        if (!VERSION_PATTERN.matcher(installedVersion).matches()) {
            throw new IllegalArgumentException("Unsupported installed version.");
        }
        for (int i = 0; i < releases.length(); i++) {
            JSONObject release = releases.optJSONObject(i);
            if (release == null || release.optBoolean("draft", true) || release.optBoolean("prerelease", true)) continue;
            String tag = release.optString("tag_name");
            JSONArray assets = release.optJSONArray("assets");
            if (!tag.matches("(?:v|android-v)" + VERSION) || assets == null) continue;
            for (int j = 0; j < assets.length(); j++) {
                AndroidRelease candidate = androidAsset(tag, assets.optJSONObject(j));
                if (candidate != null && compare(candidate.version, installedVersion) > 0
                        && (best == null || compare(candidate.version, best.version) > 0)) best = candidate;
            }
        }
        return best;
    }

    private static AndroidRelease androidAsset(String tag, JSONObject asset) {
        if (asset == null || !"uploaded".equals(asset.optString("state"))) return null;
        String name = asset.optString("name");
        Matcher filename = APK_NAME.matcher(name);
        if (!filename.matches()) return null;
        String version = filename.group(1);
        if (tag.startsWith("android-v") && !tag.equals("android-v" + version)) return null;
        String url = "https://github.com/" + REPOSITORY + "/releases/download/" + tag + "/" + name;
        long size = asset.optLong("size");
        String digest = asset.optString("digest");
        if (!url.equals(asset.optString("browser_download_url")) || size <= 0 || size > MAX_APK_BYTES
                || !digest.matches("sha256:[a-f0-9]{64}")) return null;
        return new AndroidRelease(version, url, digest.substring(7), size);
    }

    private static int compare(String left, String right) {
        String[] lhs = left.split("\\.");
        String[] rhs = right.split("\\.");
        for (int i = 0; i < lhs.length; i++) {
            int difference = Integer.compare(Integer.parseInt(lhs[i]), Integer.parseInt(rhs[i]));
            if (difference != 0) return difference;
        }
        return 0;
    }
}
