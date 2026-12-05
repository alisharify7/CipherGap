package com.ciphergap.mobile;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.os.Build;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONArray;

final class AndroidUpdateInstaller {
    // This fingerprint is from android/ciphergap-release-cert.pem.
    private static final String RELEASE_CERT = "62eec94b261348313fd379124c7e118ac126878eff5062cfae00ba0edeae9718";
    private static final int PER_PAGE = 30;
    private static final int MAX_PAGES = 10;
    private static final int MAX_RELEASE_JSON = 4 * 1024 * 1024;
    private static final String GITHUB_API = "https://api.github.com/repos/" + AndroidRelease.REPOSITORY + "/releases";

    private AndroidUpdateInstaller() {}

    static AndroidRelease findUpdate() throws Exception {
        AndroidRelease best = null;
        for (int page = 1; page <= MAX_PAGES; page++) {
            URL url = new URL(GITHUB_API + "?per_page=" + PER_PAGE + "&page=" + page);
            HttpsURLConnection connection = connect(url, "application/vnd.github+json");
            try {
                ByteArrayOutputStream json = new ByteArrayOutputStream();
                try (InputStream in = connection.getInputStream()) { copy(in, json, MAX_RELEASE_JSON, null); }
                JSONArray releases = new JSONArray(new String(json.toByteArray(), StandardCharsets.UTF_8));
                best = AndroidRelease.newest(releases, BuildConfig.VERSION_NAME, best);
                if (releases.length() < PER_PAGE) return best;
            } finally {
                connection.disconnect();
            }
        }
        throw new IOException("Could not check every release page.");
    }

    static int prepare(Context context, AndroidRelease release) throws Exception {
        File apk = File.createTempFile("ciphergap-update-", ".apk", context.getCacheDir());
        try {
            download(release, apk);
            verify(context, apk, release.version);
            return stage(context, apk, release.size);
        } finally {
            apk.delete();
        }
    }

    private static void download(AndroidRelease release, File apk) throws Exception {
        URL url = new URL(release.url);
        for (int redirects = 0; redirects < 5; redirects++) {
            if (!"https".equals(url.getProtocol()) || url.getUserInfo() != null || url.getPort() != -1
                    || !("github.com".equals(url.getHost()) || "release-assets.githubusercontent.com".equals(url.getHost())
                    || "objects.githubusercontent.com".equals(url.getHost()))) {
                throw new IOException("Unexpected APK download host.");
            }
            HttpsURLConnection connection = connect(url, "application/octet-stream");
            try {
                int response = connection.getResponseCode();
                if (response == 301 || response == 302 || response == 303 || response == 307 || response == 308) {
                    String location = connection.getHeaderField("Location");
                    if (location == null) throw new IOException("Missing download redirect.");
                    url = new URL(url, location);
                    continue;
                }
                if (response != 200) throw new IOException("GitHub rejected the download.");
                MessageDigest sha256 = MessageDigest.getInstance("SHA-256");
                long received;
                try (InputStream in = connection.getInputStream(); FileOutputStream out = new FileOutputStream(apk)) {
                    received = copy(in, out, release.size, sha256);
                }
                if (received != release.size || !release.digest.equals(hex(sha256.digest()))) {
                    throw new IOException("The APK checksum does not match.");
                }
                return;
            } finally {
                connection.disconnect();
            }
        }
        throw new IOException("Too many APK download redirects.");
    }

    private static HttpsURLConnection connect(URL url, String accept) throws IOException {
        HttpsURLConnection connection = (HttpsURLConnection) url.openConnection();
        connection.setInstanceFollowRedirects(false);
        connection.setConnectTimeout(10000);
        connection.setReadTimeout(15000);
        connection.setRequestProperty("Accept", accept);
        connection.setRequestProperty("User-Agent", "CipherGap-Android/" + BuildConfig.VERSION_NAME);
        return connection;
    }

    private static long copy(InputStream in, OutputStream out, long maxBytes, MessageDigest digest) throws IOException {
        byte[] buffer = new byte[32768];
        long total = 0;
        for (int read; (read = in.read(buffer)) != -1; ) {
            total += read;
            if (total > maxBytes || Thread.currentThread().isInterrupted()) throw new IOException("Update transfer stopped.");
            if (digest != null) digest.update(buffer, 0, read);
            out.write(buffer, 0, read);
        }
        return total;
    }

    @SuppressWarnings("deprecation") // API 26 and 27 use GET_SIGNATURES.
    private static void verify(Context context, File apk, String version) throws Exception {
        PackageManager manager = context.getPackageManager();
        int flags = Build.VERSION.SDK_INT >= 28 ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
        PackageInfo installed = manager.getPackageInfo(context.getPackageName(), flags);
        PackageInfo candidate = manager.getPackageArchiveInfo(apk.getAbsolutePath(), flags);
        if (candidate == null || !context.getPackageName().equals(candidate.packageName)
                || !version.equals(candidate.versionName) || versionCode(candidate) <= versionCode(installed)
                || !signedForRelease(installed) || !signedForRelease(candidate)) {
            throw new SecurityException("The APK does not match the installed CipherGap release.");
        }
    }

    @SuppressWarnings("deprecation")
    private static long versionCode(PackageInfo info) {
        return Build.VERSION.SDK_INT >= 28 ? info.getLongVersionCode() : info.versionCode;
    }

    @SuppressWarnings("deprecation")
    private static boolean signedForRelease(PackageInfo info) throws Exception {
        Signature[] signers;
        if (Build.VERSION.SDK_INT >= 28) {
            if (info.signingInfo == null) return false;
            signers = info.signingInfo.getApkContentsSigners();
        } else {
            signers = info.signatures;
        }
        return signers != null && signers.length == 1
                && RELEASE_CERT.equals(hex(MessageDigest.getInstance("SHA-256").digest(signers[0].toByteArray())));
    }

    private static String hex(byte[] bytes) {
        StringBuilder value = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) {
            value.append(Character.forDigit((b >>> 4) & 15, 16));
            value.append(Character.forDigit(b & 15, 16));
        }
        return value.toString();
    }

    private static int stage(Context context, File apk, long size) throws IOException {
        PackageInstaller installer = context.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        params.setAppPackageName(context.getPackageName());
        params.setSize(size);
        if (Build.VERSION.SDK_INT >= 31) params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_REQUIRED);
        int id = installer.createSession(params);
        try (PackageInstaller.Session session = installer.openSession(id)) {
            try (InputStream in = new FileInputStream(apk); OutputStream out = session.openWrite("base.apk", 0, size)) {
                copy(in, out, size, null);
                session.fsync(out);
            }
            return id;
        } catch (Exception error) {
            installer.abandonSession(id);
            throw error;
        }
    }

    static void launch(Context context, int id) throws IOException {
        Intent callback = new Intent(context, UpdateInstallReceiver.class).setAction(UpdateInstallReceiver.ACTION);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= 31) flags |= PendingIntent.FLAG_MUTABLE;
        PendingIntent pending = PendingIntent.getBroadcast(context, id, callback, flags);
        try (PackageInstaller.Session session = context.getPackageManager().getPackageInstaller().openSession(id)) {
            session.commit(pending.getIntentSender());
        } catch (Exception error) {
            pending.cancel();
            throw error;
        }
    }
}
