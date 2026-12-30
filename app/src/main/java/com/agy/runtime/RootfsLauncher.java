package com.agy.runtime;

import android.content.Context;
import android.os.Build;
import android.system.Os;
import android.util.Log;

import com.agy.core.CoreProcessSupervisor;
import com.agy.gateway.SystemGatewayServer;
import com.agy.install.TextFileDetector;
import com.agy.util.AtomicFileWriter;

import java.io.File;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * Builds the process command and environment to run {@code /opt/t3/t3} inside
 * the Ubuntu 24.04 ARM64 rootfs using:
 *  - Phase 2: {@code libtawcroot.so} (seccomp + SIGSYS, no ptrace) when bundled
 *    on Android 10+ (API 29+) and not flagged failed;
 *  - Phase 1: {@code libproot.so} (Termux PRoot) as automatic fallback / baseline.
 */
public final class RootfsLauncher {

    private static final String TAG = "RootfsLauncher";
    public static final String LIB_PROOT = "libproot.so";
    public static final String LIB_PROOT_LOADER = "libproot-loader.so";
    public static final String LIB_TAWCROOT = "libtawcroot.so";
    private static final String TAWCROOT_FAILED_MARKER = ".tawcroot_failed.v2";
    private static final String LEGACY_TAWCROOT_FAILED_MARKER = ".tawcroot_failed";

    private static final String[] DEV_NODES = {
            "null", "zero", "full", "urandom", "tty", "ptmx", "pts"
    };

    private static volatile boolean lastLaunchUsedTawcroot = false;

    private RootfsLauncher() {
    }

    public static boolean wasTawcrootUsed() {
        return lastLaunchUsedTawcroot;
    }

    public static void markTawcrootFailed(File rootfsDir) {
        try {
            AtomicFileWriter.writeText(new File(rootfsDir, TAWCROOT_FAILED_MARKER), "1\n");
        } catch (Exception e) {
            Log.w(TAG, "cannot write tawcroot failed marker: " + e.getMessage());
        }
    }

    public static void clearTawcrootFailed(File rootfsDir) {
        File marker = new File(rootfsDir, TAWCROOT_FAILED_MARKER);
        if (marker.exists()) {
            marker.delete();
        }
        File legacy = new File(rootfsDir, LEGACY_TAWCROOT_FAILED_MARKER);
        if (legacy.exists()) {
            legacy.delete();
        }
    }

    public static boolean shouldUseTawcroot(Context ctx, File rootfsDir) {
        if (Build.VERSION.SDK_INT < 29) {
            return false;
        }
        String nativeLibDir = ctx.getApplicationInfo().nativeLibraryDir;
        if (nativeLibDir == null || nativeLibDir.isEmpty()) {
            return false;
        }
        File tawc = new File(nativeLibDir, LIB_TAWCROOT);
        if (!tawc.isFile()) {
            return false;
        }
        return !new File(rootfsDir, TAWCROOT_FAILED_MARKER).isFile();
    }

    public static String[] buildCommand(RuntimeManager rm) {
        boolean useTawc = shouldUseTawcroot(rm.appContext(), rm.getRootfsDir());
        lastLaunchUsedTawcroot = useTawc;
        return buildGuestCommand(
                rm,
                useTawc,
                "/opt/t3/t3",
                "serve",
                "--mode",
                "web",
                "--host",
                "127.0.0.1",
                "--port",
                String.valueOf(rm.getHttpsPort()),
                "--base-dir",
                "/root/.t3",
                "--no-browser",
                "/root/workspaces"
        );
    }

    /** Builds a PRoot/tawcroot command running {@code guestArgs} inside the Ubuntu 24.04 rootfs. */
    public static String[] buildGuestCommand(RuntimeManager rm, String... guestArgs) {
        boolean useTawc = shouldUseTawcroot(rm.appContext(), rm.getRootfsDir());
        return buildGuestCommand(rm, useTawc, guestArgs);
    }

    /** Builds a PRoot/tawcroot command with an explicit launcher choice (safe for concurrent subprocesses). */
    public static String[] buildGuestCommand(RuntimeManager rm, boolean useTawc, String... guestArgs) {
        Context ctx = rm.appContext();
        File rootfsDir = rm.getRootfsDir();
        String nativeLibDir = ctx.getApplicationInfo().nativeLibraryDir;
        if (nativeLibDir == null || nativeLibDir.isEmpty()) {
            throw new IllegalStateException("nativeLibraryDir is unavailable");
        }

        File files = ctx.getFilesDir();
        File t3Home = ensureDir(new File(files, "t3-home"));
        File workspaces = ensureDir(new File(files, "workspaces"));
        File projects = ensureDir(new File(files, "projects"));
        File emptySelinux = ensureDir(new File(rootfsDir, "var/lib/t3code/empty"));
        File shmDir = ensureDir(new File(rootfsDir, "var/lib/t3code/shm"));
        ensureDir(new File(rootfsDir, "root/.l2s"));

        List<String> cmd = new ArrayList<>();
        if (useTawc) {
            File devView = prepareDevView(files);
            Log.i(TAG, "launch method: tawcroot (Phase 2 seccomp+SIGSYS)");
            cmd.add(new File(nativeLibDir, LIB_TAWCROOT).getAbsolutePath());
            cmd.add("-s");
            cmd.add("-r");
            cmd.add(rootfsDir.getAbsolutePath());
            cmd.add("-b");
            cmd.add(devView.getAbsolutePath() + ":/dev");
            cmd.add("-b");
            cmd.add("/proc:/proc");
            cmd.add("-b");
            cmd.add("/sys:/sys");
            cmd.add("-b");
            cmd.add(emptySelinux.getAbsolutePath() + ":/sys/fs/selinux");
            cmd.add("-b");
            cmd.add(shmDir.getAbsolutePath() + ":/dev/shm");
            cmd.add("-b");
            cmd.add("/system:/system");
            if (new File("/apex").isDirectory()) {
                cmd.add("-b");
                cmd.add("/apex:/apex");
            }
            cmd.add("-b");
            cmd.add(t3Home.getAbsolutePath() + ":/root/.t3");
            cmd.add("-b");
            cmd.add(workspaces.getAbsolutePath() + ":/root/workspaces");
            cmd.add("-b");
            cmd.add(projects.getAbsolutePath() + ":/root/projects");
            cmd.add("--");
            // tawcroot does not accept -w; cd to /root inside guest before exec so Node process.cwd() succeeds.
            cmd.add("/bin/sh");
            cmd.add("-c");
            cmd.add("cd /root && exec \"$@\"");
            cmd.add("t3-entry");
        } else {
            File proot = new File(nativeLibDir, LIB_PROOT);
            if (!proot.isFile()) {
                throw new IllegalStateException("PRoot launcher missing: " + proot);
            }
            Log.i(TAG, "launch method: proot (Phase 1 compatible launch)");
            cmd.add(proot.getAbsolutePath());
            cmd.add("--kill-on-exit");
            cmd.add("--link2symlink");
            cmd.add("--sysvipc");
            cmd.add("-L");
            cmd.add("-0");
            cmd.add("--rootfs=" + rootfsDir.getAbsolutePath());
            cmd.add("--cwd=/root");
            cmd.add("-b");
            cmd.add("/dev");
            cmd.add("-b");
            cmd.add("/dev/urandom:/dev/random");
            cmd.add("-b");
            cmd.add("/proc");
            cmd.add("-b");
            cmd.add("/proc/self/fd:/dev/fd");
            cmd.add("-b");
            cmd.add("/proc/self/fd/0:/dev/stdin");
            cmd.add("-b");
            cmd.add("/proc/self/fd/1:/dev/stdout");
            cmd.add("-b");
            cmd.add("/proc/self/fd/2:/dev/stderr");
            cmd.add("-b");
            cmd.add("/sys");
            cmd.add("-b");
            cmd.add(emptySelinux.getAbsolutePath() + ":/sys/fs/selinux");
            cmd.add("-b");
            cmd.add(shmDir.getAbsolutePath() + ":/dev/shm");
            cmd.add("-b");
            cmd.add("/system");
            if (new File("/apex").isDirectory()) {
                cmd.add("-b");
                cmd.add("/apex");
            }
            cmd.add("-b");
            cmd.add(t3Home.getAbsolutePath() + ":/root/.t3");
            cmd.add("-b");
            cmd.add(workspaces.getAbsolutePath() + ":/root/workspaces");
            cmd.add("-b");
            cmd.add(projects.getAbsolutePath() + ":/root/projects");
        }

        // Guest environment via /usr/bin/env -i inside Ubuntu rootfs
        cmd.add("/usr/bin/env");
        cmd.add("-i");
        cmd.add("HOME=/root");
        cmd.add("USER=root");
        cmd.add("LOGNAME=root");
        cmd.add("TMPDIR=/tmp");
        cmd.add("PATH=/usr/local/sbin:/usr/local/bin:/root/.local/bin:/root/.opencode/bin:/opt/t3:/usr/sbin:/usr/bin:/sbin:/bin");
        cmd.add("SHELL=/bin/bash");
        cmd.add("TERM=xterm-256color");
        cmd.add("LANG=C.UTF-8");
        cmd.add("LC_ALL=C.UTF-8");
        cmd.add("SSL_CERT_FILE=/etc/ssl/certs/ca-certificates.crt");
        cmd.add("CURL_CA_BUNDLE=/etc/ssl/certs/ca-certificates.crt");
        cmd.add("REQUESTS_CA_BUNDLE=/etc/ssl/certs/ca-certificates.crt");
        cmd.add("NODE_EXTRA_CA_CERTS=/etc/ssl/certs/ca-certificates.crt");
        cmd.add("NODE_OPTIONS=--dns-result-order=ipv4first --import=/opt/t3/proot-dns.mjs");
        cmd.add("GODEBUG=netdns=go");
        cmd.add("UV_USE_IO_URING=0");
        cmd.add("IS_SANDBOX=1");
        cmd.add("DISABLE_AUTOUPDATER=1");
        cmd.add("MUSE_NO_AUTO_UPDATE=1");
        cmd.add("T3CODE_HOST=127.0.0.1");
        cmd.add("T3CODE_NO_BROWSER=1");
        cmd.add("T3CODE_HOME=/root/.t3");
        cmd.add("BROWSER=/usr/local/bin/xdg-open");
        cmd.add("DISPLAY=:0");
        cmd.add("XDG_DATA_DIRS=/usr/local/share:/usr/share:/system");
        cmd.add("XDG_CONFIG_HOME=/root/.config");
        cmd.add("XDG_DATA_HOME=/root/.local/share");
        cmd.add("XDG_CACHE_HOME=/root/.cache");
        cmd.add("XDG_STATE_HOME=/root/.local/state");
        cmd.add("NPM_CONFIG_PREFIX=/usr/local");
        cmd.add("NPM_CONFIG_CACHE=/root/.npm");
        cmd.add("NPM_CONFIG_PACKAGE_IMPORT_METHOD=copy");
        cmd.add("npm_config_package_import_method=copy");
        cmd.add("NPM_CONFIG_INCLUDE=optional");
        cmd.add("NPM_CONFIG_AUDIT=false");
        cmd.add("NPM_CONFIG_FUND=false");
        cmd.add("NPM_CONFIG_UPDATE_NOTIFIER=false");
        cmd.add("AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1");
        cmd.add("AGY_ACP_FORCE_FILE_STORAGE=1");
        cmd.add("AGY_GATEWAY_PORT=" + SystemGatewayServer.getActivePort());
        cmd.add("AGY_CORE_STATE_FILE=" + new File(files, CoreProcessSupervisor.CORE_STATE_REL_PATH).getAbsolutePath());

        if (guestArgs != null) {
            for (String arg : guestArgs) {
                cmd.add(arg);
            }
        }

        return cmd.toArray(new String[0]);
    }

    /** Host environment for libproot.so / libtawcroot.so itself (guest env is passed via /usr/bin/env -i). */
    public static void applyHostEnvironment(RuntimeManager rm, ProcessBuilder pb) {
        applyHostEnvironment(rm, pb, lastLaunchUsedTawcroot);
    }

    /** Host environment tuned for either tawcroot (strips PROOT_* / LD_LIBRARY_PATH) or PRoot. */
    public static void applyHostEnvironment(RuntimeManager rm, ProcessBuilder pb, boolean useTawc) {
        Context ctx = rm.appContext();
        String nativeLibDir = ctx.getApplicationInfo().nativeLibraryDir;
        File prootTmp = ensureDir(new File(ctx.getCacheDir(), "proot-tmp"));

        Map<String, String> env = pb.environment();
        env.clear();
        env.put("PATH", "/system/bin:/system/xbin");
        env.put("HOME", ctx.getFilesDir().getAbsolutePath());
        env.put("TMPDIR", prootTmp.getAbsolutePath());
        env.put("ANDROID_ROOT", System.getenv("ANDROID_ROOT") != null ? System.getenv("ANDROID_ROOT") : "/system");
        env.put("ANDROID_DATA", System.getenv("ANDROID_DATA") != null ? System.getenv("ANDROID_DATA") : "/data");
        if (!useTawc) {
            if (nativeLibDir != null && !nativeLibDir.isEmpty()) {
                env.put("LD_LIBRARY_PATH", nativeLibDir);
                env.put("PROOT_LOADER", new File(nativeLibDir, LIB_PROOT_LOADER).getAbsolutePath());
            }
            File l2sDir = ensureDir(new File(rm.getRootfsDir(), "root/.l2s"));
            env.put("PROOT_TMP_DIR", prootTmp.getAbsolutePath());
            env.put("PROOT_L2S_DIR", l2sDir.getAbsolutePath());
        }
    }

    /**
     * Prepares a directory of symlinks for tawcroot's /dev bind (tawcroot binds
     * directories only, and Android apps cannot list /dev directly).
     */
    private static File prepareDevView(File filesDir) {
        File devView = ensureDir(new File(filesDir, "tawcroot-dev-view"));
        for (String node : DEV_NODES) {
            if (new File("/dev", node).exists()) {
                ensureSymlink(new File(devView, node), "/dev/" + node);
            }
        }
        ensureSymlink(new File(devView, "random"), "/dev/urandom");
        ensureSymlink(new File(devView, "fd"), "/proc/self/fd");
        ensureSymlink(new File(devView, "stdin"), "/proc/self/fd/0");
        ensureSymlink(new File(devView, "stdout"), "/proc/self/fd/1");
        ensureSymlink(new File(devView, "stderr"), "/proc/self/fd/2");
        return devView;
    }

    private static void ensureSymlink(File link, String target) {
        try {
            if (TextFileDetector.isSymlink(link)) {
                String existing = Os.readlink(link.getAbsolutePath());
                if (target.equals(existing)) {
                    return;
                }
                Os.remove(link.getAbsolutePath());
            } else if (link.exists()) {
                link.delete();
            }
            Os.symlink(target, link.getAbsolutePath());
        } catch (Exception e) {
            Log.w(TAG, "cannot create dev-view symlink " + link + " -> " + target + ": " + e.getMessage());
        }
    }

    private static File ensureDir(File d) {
        if (!d.isDirectory()) {
            d.mkdirs();
        }
        return d;
    }
}
