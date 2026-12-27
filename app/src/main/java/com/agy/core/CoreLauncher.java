package com.agy.core;

import android.os.Handler;
import android.os.Looper;
import android.util.Log;

import com.agy.runtime.RuntimeManager;
import com.agy.util.ProcessUtils;
import com.agy.util.StartupPerf;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.Socket;

/** Installs (phase 1 + phase 2) then launches the core process. */
public final class CoreLauncher {

    private static final String TAG = "CoreLauncher";

    private CoreLauncher() {
    }

    /** Terminate any leftover orphan core / PRoot / tawcroot processes to prevent EADDRINUSE. */
    public static void killOrphanCoreProcesses() {
        int myPid = android.os.Process.myPid();
        File procDir = new File("/proc");
        File[] entries = procDir.listFiles();
        if (entries == null) {
            return;
        }
        boolean killedAny = false;
        for (File entry : entries) {
            String name = entry.getName();
            if (!name.matches("\\d+")) {
                continue;
            }
            try {
                int pid = Integer.parseInt(name);
                if (pid == myPid) {
                    continue;
                }
                File cmdlineFile = new File(entry, "cmdline");
                if (!cmdlineFile.canRead()) {
                    continue;
                }
                byte[] buf = new byte[512];
                int n;
                try (FileInputStream fis = new FileInputStream(cmdlineFile)) {
                    n = fis.read(buf);
                }
                if (n > 0) {
                    String cmdline = new String(buf, 0, n);
                    boolean isProot = cmdline.contains("libproot.so");
                    boolean isCore = isProot
                            || cmdline.contains("libtawcroot.so")
                            || cmdline.contains("/opt/t3/t3")
                            || cmdline.contains("runtime/t3/t3")
                            || cmdline.contains("language_server");
                    if (isCore) {
                        Log.w(TAG, "Terminating orphan core process (PID " + pid + ")");
                        // PRoot ignores SIGTERM; SIGQUIT cleanly reaps all tracees before SIGKILL.
                        if (isProot) {
                            android.os.Process.sendSignal(pid, android.os.Process.SIGNAL_QUIT);
                            ProcessUtils.sleep(100);
                        }
                        android.os.Process.sendSignal(pid, android.os.Process.SIGNAL_KILL);
                        killedAny = true;
                    }
                }
            } catch (Exception ignored) {
            }
        }
        if (killedAny) {
            ProcessUtils.sleep(200);
        }
    }

    private static boolean isLoopbackPortOpen(int port) {
        if (port <= 0 || port > 65535) {
            return false;
        }
        try (Socket socket = new Socket()) {
            socket.connect(new InetSocketAddress("127.0.0.1", port), 30);
            return true;
        } catch (IOException ignored) {
            return false;
        }
    }

    public static Process launch(RuntimeManager runtime, File filesDir) throws IOException {
        StartupPerf.mark("CoreLauncher.launchStart");
        if (isLoopbackPortOpen(runtime.getHttpsPort())) {
            killOrphanCoreProcesses();
        }

        runtime.installCore();
        StartupPerf.mark("CoreLauncher.installCoreDone");
        if (!runtime.isRootfsMode()) {
            new Handler(Looper.getMainLooper()).postDelayed(new Runnable() {
                @Override
                public void run() {
                    runtime.installEnvInBackground();
                }
            }, 3500);
        }
        ProcessBuilder pb = new ProcessBuilder(runtime.coreCommand());
        File workDir = filesDir;
        if (runtime.isRootfsMode() && com.agy.runtime.RootfsLauncher.wasTawcrootUsed()) {
            File guestRoot = new File(runtime.getRootfsDir(), "root");
            if (guestRoot.isDirectory()) {
                workDir = guestRoot;
            }
        }
        pb.directory(workDir);
        pb.redirectErrorStream(true);
        runtime.applyEnvironment(pb);
        Process proc = pb.start();
        StartupPerf.mark("CoreLauncher.coreSpawned");
        return proc;
    }
}
