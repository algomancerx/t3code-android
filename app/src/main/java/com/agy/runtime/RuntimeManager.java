package com.agy.runtime;

import android.content.Context;

import com.agy.core.CoreEnvironment;
import com.agy.core.CoreRuntimeState;

import java.io.File;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Unpacks the bundled Ubuntu ARM64 rootfs (or legacy runtime) and web UI into
 * getFilesDir(), verifies integrity, and describes how to launch T3 Code via
 * tawcroot (Phase 2), PRoot (Phase 1), or legacy glibc loader.
 */
public final class RuntimeManager {

    public static final String CORE_VERSION = RuntimeConfig.CORE_VERSION;

    private static final String[] REQUIRED_CPU_FEATURES = {
            "atomics",  // FEAT_LSE     (ARMv8.1-A)
            "asimdrdm", // FEAT_RDM     (ARMv8.1-A)
            "fcma",     // FEAT_FCMA    (ARMv8.3-A)
            "lrcpc",    // FEAT_LRCPC   (ARMv8.3-A)
            "asimddp",  // FEAT_DotProd (ARMv8.2-A/8.4-A)
            "ilrcpc"    // FEAT_LRCPC2  (ARMv8.4-A)
    };

    private final Context appContext;
    private final String csrfToken;
    private final RuntimePaths paths;
    private final NetworkMonitorHolder network;
    private final AtomicBoolean envInstallStarted = new AtomicBoolean(false);

    public RuntimeManager(Context context) {
        this.appContext = context.getApplicationContext();
        this.csrfToken = UUID.randomUUID().toString();
        this.paths = new RuntimePaths(context);
        this.network = new NetworkMonitorHolder(context);
    }

    public Context appContext() {
        return appContext;
    }

    public int getHttpsPort() {
        return RuntimeConfig.httpsPort(appContext);
    }

    public String getCsrfToken() {
        return csrfToken;
    }

    public File getRuntimeDir() {
        return paths.getRuntimeDir();
    }

    public File getRootfsDir() {
        return paths.getRootfsDir();
    }

    public boolean isRootfsMode() {
        return new File(getRootfsDir(), "opt/t3/t3").isFile()
                || RootfsInstaller.hasBundledRootfs(appContext);
    }

    public File getWebDir() {
        return paths.getWebDir();
    }

    public File getBinDir() {
        return paths.getBinDir();
    }

    public File getLibDir() {
        return paths.getLibDir();
    }

    public File getT3Dir() {
        return paths.getT3Dir();
    }

    public File getCertFile() {
        return paths.getCertFile();
    }

    public File getGeminiDir() {
        return paths.getGeminiDir();
    }

    public File getAppDataDir() {
        return paths.getAppDataDir();
    }

    public File getProjectsDir() {
        return paths.getProjectsDir();
    }

    public synchronized void installCore() {
        CoreInstaller.installCore(this);
    }

    public void installEnvInBackground() {
        if (isRootfsMode()) {
            return;
        }
        EnvInstallScheduler.schedule(this, envInstallStarted);
    }

    /** Command to boot the T3 Code server (tawcroot/PRoot Ubuntu rootfs or legacy glibc). */
    public String[] coreCommand() {
        if (isRootfsMode()) {
            return RootfsLauncher.buildCommand(this);
        }

        File lib = getLibDir();
        File t3Dir = getT3Dir();
        File t3Lib = new File(t3Dir, "lib");
        File loader = new File(t3Dir, RuntimePaths.LOADER_NAME);
        File core = new File(t3Dir, RuntimePaths.CORE_NAME);
        File androidCompat = new File(lib, "libandroid_compat.so");
        File lseCompat = new File(lib, "liblse_compat.so");
        if (!loader.isFile()) {
            throw new IllegalStateException("glibc loader missing: " + loader);
        }
        if (!core.isFile()) {
            throw new IllegalStateException("t3 binary missing: " + core);
        }

        java.util.List<String> cmd = new java.util.ArrayList<>();
        cmd.add(loader.getAbsolutePath());
        cmd.add("--library-path");
        cmd.add(lib.getAbsolutePath() + ":" + t3Lib.getAbsolutePath());

        StringBuilder preload = new StringBuilder();
        if (androidCompat.isFile()) {
            preload.append(androidCompat.getAbsolutePath());
        }
        if (lseCompat.isFile() && shouldPreloadLseCompat()) {
            if (preload.length() > 0) {
                preload.append(':');
            }
            preload.append(lseCompat.getAbsolutePath());
        } else if (lseCompat.isFile()) {
            android.util.Log.i("RuntimeManager",
                    "CPU supports all emulated ARMv8.1+ features; skipping liblse_compat.so preload");
        }
        if (preload.length() > 0) {
            cmd.add("--preload");
            cmd.add(preload.toString());
        }

        File t3Home = new File(appContext.getFilesDir(), "t3-home");
        if (!t3Home.isDirectory()) {
            t3Home.mkdirs();
        }
        File workspaceDir = new File(appContext.getFilesDir(), "workspaces");
        if (!workspaceDir.isDirectory()) {
            workspaceDir.mkdirs();
        }

        cmd.add(core.getAbsolutePath());
        cmd.add("serve");
        cmd.add("--mode");
        cmd.add("web");
        cmd.add("--host");
        cmd.add("127.0.0.1");
        cmd.add("--port");
        cmd.add(String.valueOf(getHttpsPort()));
        cmd.add("--base-dir");
        cmd.add(t3Home.getAbsolutePath());
        cmd.add("--no-browser");
        cmd.add(workspaceDir.getAbsolutePath());

        return cmd.toArray(new String[0]);
    }

    public void applyEnvironment(ProcessBuilder pb) {
        if (isRootfsMode()) {
            RootfsLauncher.applyHostEnvironment(this, pb);
            return;
        }
        CoreEnvironment.apply(this, pb);
    }

    static boolean hasAllEmulatedCpuFeatures(String cpuInfo) {
        if (cpuInfo == null || cpuInfo.isEmpty()) {
            return false;
        }
        boolean sawFeaturesLine = false;
        String[] lines = cpuInfo.split("\\r?\\n");
        for (int i = 0; i < lines.length; i++) {
            String line = lines[i];
            int colon = line.indexOf(':');
            if (colon <= 0) {
                continue;
            }
            if (!"Features".equals(line.substring(0, colon).trim())) {
                continue;
            }
            sawFeaturesLine = true;
            String featuresText = line.substring(colon + 1).trim();
            if (featuresText.isEmpty()) {
                return false;
            }
            java.util.Set<String> present = new java.util.HashSet<>();
            String[] tokens = featuresText.split("\\s+");
            for (int j = 0; j < tokens.length; j++) {
                if (!tokens[j].isEmpty()) {
                    present.add(tokens[j]);
                }
            }
            for (int j = 0; j < REQUIRED_CPU_FEATURES.length; j++) {
                if (!present.contains(REQUIRED_CPU_FEATURES[j])) {
                    return false;
                }
            }
        }
        return sawFeaturesLine;
    }

    private static boolean shouldPreloadLseCompat() {
        try {
            File cpuInfoFile = new File("/proc/cpuinfo");
            if (!cpuInfoFile.isFile() || !cpuInfoFile.canRead()) {
                return true;
            }
            StringBuilder sb = new StringBuilder(1024);
            try (java.io.BufferedReader br = new java.io.BufferedReader(
                    new java.io.FileReader(cpuInfoFile))) {
                String line;
                while ((line = br.readLine()) != null) {
                    if (line.startsWith("Features")) {
                        sb.append(line).append('\n');
                    }
                }
            }
            return !hasAllEmulatedCpuFeatures(sb.toString());
        } catch (Exception e) {
            return true;
        }
    }

    public void startNetworkMonitor() {
        network.start();
    }

    public void stopNetworkMonitor() {
        network.unregister();
    }

    public synchronized void refreshNetwork() {
        writeNetworkConfig();
        if (CoreRuntimeState.serverUrl != null) {
            android.util.Log.d("RuntimeManager", "network changed; rewrote DNS config (core stays up)");
        } else {
            android.util.Log.d("RuntimeManager", "network changed; DNS config refreshed");
        }
    }

    public synchronized void writeNetworkConfig() {
        NetworkConfigWriter.write(appContext);
    }
}
