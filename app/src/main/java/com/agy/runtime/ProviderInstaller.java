package com.agy.runtime;

import android.util.Log;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Pattern;

/**
 * Runs on-demand provider CLI installs ({@code codex}, {@code claude}, {@code gemini},
 * {@code opencode}, {@code pi}, or an npm package spec) inside the Ubuntu PRoot rootfs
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
                Process proc = null;
                try {
                    RootfsInstaller.ensureExtrasInstalled(rm);
                    String[] cmd = RootfsLauncher.buildGuestCommand(
                            rm,
                            "/usr/local/bin/node",
                            "/usr/local/bin/t3-install-provider",
                            providerId
                    );
                    ProcessBuilder pb = new ProcessBuilder(cmd);
                    pb.redirectErrorStream(true);
                    RootfsLauncher.applyHostEnvironment(rm, pb);
                    proc = pb.start();

                    try (BufferedReader reader = new BufferedReader(
                            new InputStreamReader(proc.getInputStream(), StandardCharsets.UTF_8))) {
                        String line;
                        while ((line = reader.readLine()) != null) {
                            String trimmed = line.trim();
                            if (!trimmed.isEmpty()) {
                                job.lastLine = trimmed.length() > 180 ? trimmed.substring(0, 180) : trimmed;
                                Log.i(TAG, "[" + key + "] " + job.lastLine);
                            }
                        }
                    }

                    int code = proc.waitFor();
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
                } finally {
                    if (proc != null) {
                        proc.destroy();
                    }
                }
            }
        }, "t3-provider-install-" + key);
        worker.setDaemon(true);
        worker.start();

        return formatJson(job.state, job.lastLine, job.exitCode);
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
