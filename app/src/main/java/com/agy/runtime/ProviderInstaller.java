package com.agy.runtime;

import android.util.Log;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.File;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Pattern;

/**
 * Runs on-demand provider CLI installs ({@code codex}, {@code claude}, {@code opencode},
 * {@code opencode2}, {@code muse}, {@code pi}, {@code kiro}, {@code fx}, {@code gemini},
 * {@code agy}, or an npm package spec) inside the Ubuntu PRoot/tawcroot rootfs
 * via {@code /usr/local/bin/t3-install-provider}.
 */
public final class ProviderInstaller {

    private static final String TAG = "ProviderInstaller";
    private static final Pattern SAFE_ID = Pattern.compile("^[a-zA-Z0-9@/_.-]{1,80}$");

    private static final class JobState {
        volatile String state = "idle";
        volatile String lastLine = "";
        volatile int exitCode = 0;
    }

    private static final Map<String, JobState> JOBS = new ConcurrentHashMap<>();

    private ProviderInstaller() {
    }

    public static String startInstall(final RuntimeManager rm, final String rawId) {
        final String providerId = rawId == null ? "" : rawId.trim();
        if (rm == null || !SAFE_ID.matcher(providerId).matches()) {
            return formatJson("error", "Invalid provider identifier", -1);
        }
        if (!rm.isRootfsMode()) {
            return formatJson("error", "Rootfs mode is not active", -1);
        }

        final String key = providerId.toLowerCase();
        JobState existing = JOBS.get(key);
        if (existing != null && "installing".equals(existing.state)) {
            return formatJson(existing.state, existing.lastLine, existing.exitCode);
        }

        final JobState job = new JobState();
        job.state = "installing";
        job.lastLine = "Starting install for " + providerId + "...";
        job.exitCode = 0;
        JOBS.put(key, job);

        Thread worker = new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    RootfsInstaller.ensureExtrasInstalled(rm);
                    boolean useTawc = RootfsLauncher.shouldUseTawcroot(rm.appContext(), rm.getRootfsDir());
                    int code = runInstallAttempt(rm, providerId, key, job, useTawc);
                    if (code != 0 && useTawc) {
                        Log.w(TAG, "[" + key + "] tawcroot install exited " + code + "; retrying under PRoot");
                        job.lastLine = "Retrying install under PRoot fallback...";
                        code = runInstallAttempt(rm, providerId, key, job, false);
                    }
                    job.exitCode = code;
                    if (code == 0) {
                        job.state = "done";
                        if (job.lastLine.isEmpty()) {
                            job.lastLine = "Installed " + providerId + " successfully.";
                        }
                    } else {
                        job.state = "error";
                        if (job.lastLine.isEmpty()) {
                            job.lastLine = "Install exited with code " + code;
                        }
                    }
                } catch (Exception e) {
                    Log.e(TAG, "Provider install failed for " + key, e);
                    job.state = "error";
                    job.exitCode = -1;
                    job.lastLine = e.getMessage() != null ? e.getMessage() : "Install failed";
                }
            }
        }, "t3-provider-install-" + key);
        worker.setDaemon(true);
        worker.start();

        return formatJson(job.state, job.lastLine, job.exitCode);
    }

    private static int runInstallAttempt(
            RuntimeManager rm, String providerId, String key, JobState job, boolean useTawc)
            throws Exception {
        Process proc = null;
        try {
            String[] cmd = RootfsLauncher.buildGuestCommand(
                    rm,
                    useTawc,
                    "/usr/local/bin/node",
                    "/usr/local/bin/t3-install-provider",
                    providerId
            );
            ProcessBuilder pb = new ProcessBuilder(cmd);
            if (useTawc) {
                File guestRoot = new File(rm.getRootfsDir(), "root");
                if (guestRoot.isDirectory()) {
                    pb.directory(guestRoot);
                }
            }
            pb.redirectErrorStream(true);
            RootfsLauncher.applyHostEnvironment(rm, pb, useTawc);
            proc = pb.start();

            String lastErrorLine = "";
            try (BufferedReader reader = new BufferedReader(
                    new InputStreamReader(proc.getInputStream(), StandardCharsets.UTF_8))) {
                String line;
                while ((line = reader.readLine()) != null) {
                    String trimmed = line.trim();
                    if (!trimmed.isEmpty()) {
                        String clipped = trimmed.length() > 180 ? trimmed.substring(0, 180) : trimmed;
                        job.lastLine = clipped;
                        if (trimmed.startsWith("[t3-install]")
                                || trimmed.contains("ERR!")
                                || trimmed.contains("Error:")
                                || trimmed.contains("failed")) {
                            lastErrorLine = clipped;
                        }
                        Log.i(TAG, "[" + key + (useTawc ? ":tawc" : ":proot") + "] " + clipped);
                    }
                }
            }

            int code = proc.waitFor();
            if (code != 0 && !lastErrorLine.isEmpty()) {
                job.lastLine = lastErrorLine;
            }
            return code;
        } finally {
            if (proc != null) {
                proc.destroy();
            }
        }
    }

    public static String getStatusJson(String rawId) {
        String key = rawId == null ? "" : rawId.trim().toLowerCase();
        JobState job = JOBS.get(key);
        if (job == null) {
            return formatJson("idle", "", 0);
        }
        return formatJson(job.state, job.lastLine, job.exitCode);
    }

    private static String formatJson(String state, String line, int code) {
        try {
            JSONObject obj = new JSONObject();
            obj.put("state", state);
            obj.put("line", line == null ? "" : line);
            obj.put("code", code);
            return obj.toString();
        } catch (Exception e) {
            return "{\"state\":\"error\",\"line\":\"json error\",\"code\":-1}";
        }
    }
}
