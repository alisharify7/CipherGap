package com.ciphergap.mobile;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

import static org.junit.Assert.*;

public class AndroidReleaseTest {
    private static final String CHECKSUM = "sha256:" + "a".repeat(64);

    private JSONObject release(String tag, String version) throws Exception {
        String name = "ciphergap-android-" + version + ".apk";
        return new JSONObject().put("tag_name", tag).put("draft", false).put("prerelease", false)
                .put("assets", new JSONArray().put(new JSONObject().put("name", name).put("size", 100)
                        .put("state", "uploaded").put("digest", CHECKSUM)
                        .put("browser_download_url", "https://github.com/alisharify7/CipherGap/releases/download/" + tag + "/" + name)));
    }

    @Test public void selectsHighestStableAndroidVersionInMixedReleases() throws Exception {
        JSONArray releases = new JSONArray()
                .put(release("v1.9.0", "0.2.9"))
                .put(release("v1.10.0", "0.2.10"))
                .put(release("android-v0.3.0", "0.3.0").put("prerelease", true))
                .put(release("android-v0.4.0", "0.4.0").put("draft", true))
                .put(new JSONObject().put("tag_name", "v2.0.0").put("assets", new JSONArray()
                        .put(new JSONObject().put("name", "ciphergap-2.0.0-chrome.zip"))));
        assertEquals("0.2.10", AndroidRelease.newest(releases, "0.2.0", null).version);
        assertNull(AndroidRelease.newest(releases, "0.2.10", null));
    }

    @Test public void rejectsWrongRepositoryDebugUploadsAndInvalidAssets() throws Exception {
        JSONObject foreign = release("android-v0.3.0", "0.3.0");
        foreign.getJSONArray("assets").getJSONObject(0)
                .put("browser_download_url", "https://github.com/elsewhere/CipherGap/releases/download/android-v0.3.0/ciphergap-android-0.3.0.apk");
        JSONObject debug = release("android-v0.3.1", "0.3.1");
        debug.getJSONArray("assets").getJSONObject(0).put("name", "ciphergap-android-0.3.1-debug.apk");
        JSONObject noDigest = release("android-v0.3.2", "0.3.2");
        noDigest.getJSONArray("assets").getJSONObject(0).remove("digest");
        JSONObject oversize = release("android-v0.3.3", "0.3.3");
        oversize.getJSONArray("assets").getJSONObject(0).put("size", Long.MAX_VALUE);
        assertNull(AndroidRelease.newest(new JSONArray().put(foreign).put(debug).put(noDigest).put(oversize), "0.2.0", null));
    }

    @Test public void preservesAValidCandidateAcrossPages() throws Exception {
        AndroidRelease candidate = AndroidRelease.newest(new JSONArray().put(release("android-v0.3.0", "0.3.0")), "0.2.0", null);
        assertSame(candidate, AndroidRelease.newest(new JSONArray().put(release("android-v0.2.9", "0.2.9")), "0.2.0", candidate));
    }
}
