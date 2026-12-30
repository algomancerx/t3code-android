package com.agy.runtime;

import android.content.Context;
import android.system.Os;
import android.util.Log;

import com.agy.install.TextFileDetector;
import com.agy.util.AtomicFileWriter;
import com.agy.util.FileModeUtil;
import com.agy.util.IoUtil;
import com.agy.util.Sha256;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.UUID;

/**
 * Extracts and verifies the bundled Ubuntu 24.04 ARM64 rootfs
 * ({@code assets/rootfs/rootfs-arm64-v8a.tar.gz}) into {@code filesDir/rootfs/}.
 *
 * Idempotent: skips extraction when {@code rootfs/.installed} matches the
 * SHA-256 of {@code assets/rootfs/manifest.json} and {@code /opt/t3/t3} exists.
 */
public final class RootfsInstaller {

    private static final String TAG = "RootfsInstaller";
    private static final Object EXTRAS_LOCK = new Object();

    private RootfsInstaller() {
    }

    /** Returns true when this APK bundles deferred rootfs extras (node/npm, heavy wasm/fonts, optional deps). */
    public static boolean hasBundledExtras(Context ctx) {
        try (InputStream ignored = ctx.getAssets().open(RuntimePaths.ROOTFS_EXTRAS_ARCHIVE_ASSET)) {
            return true;
        } catch (IOException e) {
            return false;
        }
    }

    /** Returns true when this APK bundles the Ubuntu rootfs assets. */
    public static boolean hasBundledRootfs(Context ctx) {
        try (InputStream ignored = ctx.getAssets().open(RuntimePaths.ROOTFS_MANIFEST_ASSET)) {
            return true;
        } catch (IOException e) {
            return false;
        }
    }

    public static void installRootfs(RuntimeManager rm) {
        Context ctx = rm.appContext();
        File rootfsDir = rm.getRootfsDir();
        String expectedHash = getAssetManifestHash(ctx);
        boolean hasExtras = hasBundledExtras(ctx);
        boolean upToDate = isRootfsUpToDate(rootfsDir, expectedHash, hasExtras);

        if (!upToDate) {
            Log.i(TAG, "extracting Ubuntu ARM64 rootfs (first launch or runtime update)");
            File stagingDir = new File(rootfsDir.getParentFile(), rootfsDir.getName() + ".tmp");
            try {
                wipeSafe(ctx, stagingDir);
                if (!stagingDir.mkdirs() && !stagingDir.isDirectory()) {
                    throw new IOException("cannot create staging rootfs dir " + stagingDir);
                }
                int count;
                try (InputStream raw = ctx.getAssets().open(RuntimePaths.ROOTFS_ARCHIVE_ASSET)) {
                    // stagingDir was just wiped empty above, so skip per-entry lstat/removeConflictingLeaf.
                    count = RootfsTarExtractor.untarGz(raw, stagingDir, true);
                }
                Log.i(TAG, "extracted " + count + " rootfs entries into " + stagingDir);

                File t3Bin = new File(stagingDir, "opt/t3/t3");
                if (!t3Bin.isFile()) {
                    throw new IOException("rootfs extraction incomplete: missing " + t3Bin);
                }
                FileModeUtil.setExec(t3Bin);

                // Ensure all bundled /usr/local/bin executables (node, xdg-open, t3-install-provider) have +x (CMP-002).
                File usrLocalBin = new File(stagingDir, "usr/local/bin");
                if (usrLocalBin.isDirectory()) {
                    File[] bins = usrLocalBin.listFiles();
                    if (bins != null) {
                        for (File b : bins) {
                            if (b.isFile()) {
                                FileModeUtil.setExec(b);
                            }
                        }
                    }
                }
                File nodeBin = new File(stagingDir, "usr/local/bin/node");
                if (!hasExtras && !nodeBin.isFile()) {
                    throw new IOException("rootfs extraction incomplete: missing " + nodeBin);
                }

                // Clear any prior tawcroot failure flag on a fresh rootfs update.
                RootfsLauncher.clearTawcrootFailed(stagingDir);
                AtomicFileWriter.writeText(new File(stagingDir, RuntimePaths.ROOTFS_MARKER), expectedHash + "\n");

                swapRootfsAsyncCleanup(ctx, stagingDir, rootfsDir);
            } catch (IOException e) {
                throw new IllegalStateException(
                        "cannot unpack " + RuntimePaths.ROOTFS_ARCHIVE_ASSET
                                + " into " + rootfsDir + ": " + e.getMessage(), e);
            }
        } else {
            Log.i(TAG, "Ubuntu rootfs up to date (manifest hash matched); skipping extract");
        }

        cleanupStaleOldRootfsAsync(ctx, rootfsDir);
        ensureRuntimeDirs(ctx, rootfsDir);
    }

    private static void cleanupStaleOldRootfsAsync(final Context ctx, File rootfsDir) {
        File parent = rootfsDir.getParentFile();
        if (parent == null) {
            return;
        }
        final String prefix = rootfsDir.getName() + ".old.";
        final File[] stale = parent.listFiles((dir, name) -> name.startsWith(prefix));
        if (stale == null || stale.length == 0) {
            return;
        }
        Thread cleanup = new Thread(new Runnable() {
            @Override
            public void run() {
                for (File oldDir : stale) {
                    try {
                        wipeSafe(ctx, oldDir);
                    } catch (IOException e) {
                        Log.w(TAG, "stale rootfs cleanup failed for " + oldDir + ": " + e.getMessage());
                    }
                }
            }
        }, "RootfsStaleCleanup");
        cleanup.setDaemon(true);
        cleanup.setPriority(Thread.MIN_PRIORITY);
        cleanup.start();
    }

    private static void ensureRuntimeDirs(Context ctx, File rootfsDir) {
        File files = ctx.getFilesDir();
        String[] rootfsRel = {
                "tmp", "root", "root/.t3", "root/.local/bin", "root/.local/share",
                "root/.local/state", "root/.opencode/bin", "root/.config", "root/.cache",
                "root/.codex", "root/.l2s", "root/workspaces", "root/projects",
                "etc", "etc/ssl/certs", "var/lib/dbus", "var/lib/t3code/empty", "var/lib/t3code/shm"
        };
        for (String rel : rootfsRel) {
            File d = new File(rootfsDir, rel);
            if (!d.isDirectory()) {
                d.mkdirs();
            }
        }
        File l2s = new File(rootfsDir, "root/.l2s");
        if (l2s.isDirectory()) {
            try {
                Os.chmod(l2s.getAbsolutePath(), 0700);
            } catch (Throwable ignored) {
            }
        }
        String[] hostRel = {"t3-home", "workspaces", "projects"};
        for (String rel : hostRel) {
            File d = new File(files, rel);
            if (!d.isDirectory()) {
                d.mkdirs();
            }
        }
        ensureMachineId(files, rootfsDir);
        ensureProviderDefaults(rootfsDir);
    }

    private static void ensureProviderDefaults(File rootfsDir) {
        try {
            File certPem = new File(rootfsDir, "etc/ssl/cert.pem");
            if (!certPem.exists() && !TextFileDetector.isSymlink(certPem)) {
                Os.symlink("certs/ca-certificates.crt", certPem.getAbsolutePath());
            }
        } catch (Throwable e) {
            Log.w(TAG, "cannot ensure /etc/ssl/cert.pem symlink: " + e.getMessage());
        }
        try {
            File npmrc = new File(rootfsDir, "etc/npmrc");
            if (!npmrc.isFile()) {
                AtomicFileWriter.writeText(npmrc,
                        "prefix=/usr/local\n"
                                + "package-import-method=copy\n"
                                + "include=optional\n"
                                + "update-notifier=false\n"
                                + "fund=false\n"
                                + "audit=false\n");
            }
        } catch (Throwable e) {
            Log.w(TAG, "cannot write /etc/npmrc: " + e.getMessage());
        }
        try {
            // Avoid D-Bus/gnome-keyring failures when Codex saves or reads credentials in PRoot/tawcroot.
            File codexConfig = new File(rootfsDir, "root/.codex/config.toml");
            if (!codexConfig.isFile()) {
                AtomicFileWriter.writeText(codexConfig, "cli_auth_credentials_store = \"file\"\n");
                try {
                    Os.chmod(codexConfig.getAbsolutePath(), 0600);
                } catch (Throwable ignored) {
                }
            }
        } catch (Throwable e) {
            Log.w(TAG, "cannot seed ~/.codex/config.toml: " + e.getMessage());
        }
    }

    private static void ensureMachineId(File filesDir, File rootfsDir) {
        try {
            File persisted = new File(filesDir, "machine-id");
            String id = "";
            if (persisted.isFile()) {
                try (FileInputStream in = new FileInputStream(persisted)) {
                    id = IoUtil.readAll(in, "UTF-8").trim();
                }
            }
            if (id.length() != 32) {
                id = UUID.randomUUID().toString().replace("-", "");
                AtomicFileWriter.writeText(persisted, id + "\n");
            }
            File etcId = new File(rootfsDir, "etc/machine-id");
            if (!etcId.isFile() || etcId.length() < 32) {
                AtomicFileWriter.writeText(etcId, id + "\n");
            }
            File dbusId = new File(rootfsDir, "var/lib/dbus/machine-id");
            if (!dbusId.isFile() || dbusId.length() < 32) {
                AtomicFileWriter.writeText(dbusId, id + "\n");
            }
        } catch (Exception e) {
            Log.w(TAG, "cannot write /etc/machine-id: " + e.getMessage());
        }
    }

    /** Starts asynchronous extraction of deferred rootfs extras (safe to call repeatedly). */
    public static void installExtrasInBackground(final RuntimeManager rm) {
        if (rm == null) {
            return;
        }
        final Context ctx = rm.appContext();
        if (!hasBundledExtras(ctx)) {
            return;
        }
        Thread worker = new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    ensureExtrasInstalled(rm);
                } catch (Exception e) {
                    Log.w(TAG, "background rootfs extras extraction failed: " + e.getMessage());
                }
            }
        }, "RootfsExtrasInstaller");
        worker.setDaemon(true);
        worker.setPriority(Thread.MIN_PRIORITY);
        worker.start();
    }

    /** Ensures deferred rootfs extras are extracted into {@code rootfsDir} before callers use node/npm. */
    public static void ensureExtrasInstalled(RuntimeManager rm) {
        if (rm == null) {
            return;
        }
        Context ctx = rm.appContext();
        if (!hasBundledExtras(ctx)) {
            return;
        }
        synchronized (EXTRAS_LOCK) {
            File rootfsDir = rm.getRootfsDir();
            String expectedHash = getAssetManifestHash(ctx);
            if (isExtrasUpToDate(rootfsDir, expectedHash) || !rootfsDir.isDirectory()) {
                return;
            }
            long t0 = System.currentTimeMillis();
            Log.i(TAG, "extracting deferred rootfs extras in background");
            try {
                int count;
                try (InputStream raw = ctx.getAssets().open(RuntimePaths.ROOTFS_EXTRAS_ARCHIVE_ASSET)) {
                    count = RootfsTarExtractor.untarGz(raw, rootfsDir, false);
                }
                File usrLocalBin = new File(rootfsDir, "usr/local/bin");
                if (usrLocalBin.isDirectory()) {
                    File[] bins = usrLocalBin.listFiles();
                    if (bins != null) {
                        for (File b : bins) {
                            if (b.isFile()) {
                                FileModeUtil.setExec(b);
                            }
                        }
                    }
                }
                AtomicFileWriter.writeText(new File(rootfsDir, RuntimePaths.ROOTFS_EXTRAS_MARKER), expectedHash + "\n");
                Log.i(TAG, "extracted " + count + " rootfs extras entries in " + (System.currentTimeMillis() - t0) + "ms");
            } catch (IOException e) {
                throw new IllegalStateException("cannot unpack " + RuntimePaths.ROOTFS_EXTRAS_ARCHIVE_ASSET
                        + " into " + rootfsDir + ": " + e.getMessage(), e);
            }
        }
    }

    private static boolean isExtrasUpToDate(File rootfsDir, String expectedHash) {
        if (expectedHash == null || expectedHash.isEmpty()) {
            return false;
        }
        File marker = new File(rootfsDir, RuntimePaths.ROOTFS_EXTRAS_MARKER);
        File nodeBin = new File(rootfsDir, "usr/local/bin/node");
        if (!marker.isFile() || !nodeBin.isFile()) {
            return false;
        }
        try (FileInputStream in = new FileInputStream(marker)) {
            String actual = IoUtil.readAll(in, "UTF-8").trim();
            return expectedHash.equals(actual);
        } catch (Exception e) {
            return false;
        }
    }

    private static boolean isRootfsUpToDate(File rootfsDir, String expectedHash, boolean hasExtras) {
        if (expectedHash == null || expectedHash.isEmpty()) {
            return false;
        }
        File marker = new File(rootfsDir, RuntimePaths.ROOTFS_MARKER);
        File t3Bin = new File(rootfsDir, "opt/t3/t3");
        File nodeBin = new File(rootfsDir, "usr/local/bin/node");
        File ldLinux = new File(rootfsDir, "lib/ld-linux-aarch64.so.1");
        File usrLdLinux = new File(rootfsDir, "usr/lib/ld-linux-aarch64.so.1");
        if (!marker.isFile() || !t3Bin.isFile() || (!hasExtras && !nodeBin.isFile())
                || (!ldLinux.exists() && !usrLdLinux.exists())) {
            return false;
        }
        try (FileInputStream in = new FileInputStream(marker)) {
            String actual = IoUtil.readAll(in, "UTF-8").trim();
            return expectedHash.equals(actual);
        } catch (Exception e) {
            return false;
        }
    }

    private static String getAssetManifestHash(Context ctx) {
        try (InputStream in = ctx.getAssets().open(RuntimePaths.ROOTFS_MANIFEST_ASSET)) {
            return Sha256.of(in);
        } catch (Exception e) {
            Log.w(TAG, "cannot hash rootfs manifest: " + e.getMessage());
            return "";
        }
    }

    private static void swapRootfsAsyncCleanup(final Context ctx, File stagingDir, File rootfsDir)
            throws IOException {
        File oldRootfs = null;
        if (rootfsDir.exists() || TextFileDetector.isSymlink(rootfsDir)) {
            oldRootfs = new File(rootfsDir.getParentFile(),
                    rootfsDir.getName() + ".old." + System.currentTimeMillis());
            if (!rootfsDir.renameTo(oldRootfs)) {
                wipeSafe(ctx, rootfsDir);
                oldRootfs = null;
            }
        }
        if (!stagingDir.renameTo(rootfsDir)) {
            if (oldRootfs != null && !rootfsDir.exists()) {
                oldRootfs.renameTo(rootfsDir);
            }
            throw new IOException("cannot swap staging rootfs " + stagingDir + " -> " + rootfsDir);
        }
        if (oldRootfs != null) {
            final File toDelete = oldRootfs;
            Thread cleanup = new Thread(new Runnable() {
                @Override
                public void run() {
                    try {
                        wipeSafe(ctx, toDelete);
                    } catch (IOException e) {
                        Log.w(TAG, "background cleanup of old rootfs failed: " + e.getMessage());
                    }
                }
            }, "RootfsOldCleanup");
            cleanup.setDaemon(true);
            cleanup.setPriority(Thread.MIN_PRIORITY);
            cleanup.start();
        }
    }

    private static void cleanupStaleOldRootfsAsync(final Context ctx, File rootfsDir) {
        File parent = rootfsDir.getParentFile();
        if (parent == null) {
            return;
        }
        final String prefix = rootfsDir.getName() + ".old.";
        final File[] stale = parent.listFiles((dir, name) -> name.startsWith(prefix));
        if (stale == null || stale.length == 0) {
            return;
        }
        Thread cleanup = new Thread(new Runnable() {
            @Override
            public void run() {
                for (File oldDir : stale) {
                    try {
                        wipeSafe(ctx, oldDir);
                    } catch (IOException e) {
                        Log.w(TAG, "stale rootfs cleanup failed for " + oldDir + ": " + e.getMessage());
                    }
                }
            }
        }, "RootfsStaleCleanup");
        cleanup.setDaemon(true);
        cleanup.setPriority(Thread.MIN_PRIORITY);
        cleanup.start();
    }

    private static void wipeSafe(Context ctx, File dir) throws IOException {
        File files = ctx.getFilesDir();
        String filesPath = files.getCanonicalPath();
        String target = dir.getCanonicalPath();
        if (!target.startsWith(filesPath + File.separator)) {
            throw new IOException("refusing to wipe outside filesDir: " + dir);
        }
        deleteRecursive(dir);
    }

    private static void deleteRecursive(File f) throws IOException {
        if (TextFileDetector.isSymlink(f)) {
            try {
                Os.remove(f.getAbsolutePath());
            } catch (Exception e) {
                throw new IOException("cannot remove symlink " + f, e);
            }
            return;
        }
        if (!f.exists()) {
            return;
        }
        if (f.isDirectory()) {
            File[] children = f.listFiles();
            if (children != null) {
                for (File child : children) {
                    deleteRecursive(child);
                }
            }
        }
        if (!f.delete()) {
            throw new IOException("cannot delete " + f);
        }
    }
}
