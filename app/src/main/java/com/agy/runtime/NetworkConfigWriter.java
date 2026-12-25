package com.agy.runtime;

import android.content.Context;
import android.util.Log;

import com.agy.net.DnsCollector;
import com.agy.util.AtomicFileWriter;
import com.agy.util.IoUtil;

import java.io.File;
import java.io.FileInputStream;

/**
 * Materializes resolv.conf, hosts, and nsswitch.conf atomically for both the
 * legacy filesDir/etc directory and the Ubuntu rootfs filesDir/rootfs/etc directory.
 */
public final class NetworkConfigWriter {

    private static final String TAG = "NetworkConfigWriter";

    private NetworkConfigWriter() {
    }

    public static void write(Context appContext) {
        StringBuilder resolv = new StringBuilder();
        resolv.append("options timeout:1 attempts:1 rotate\n");
        for (String ip : DnsCollector.collectDnsServers(appContext)) {
            resolv.append("nameserver ").append(ip).append('\n');
        }
        String resolvContent = resolv.toString();
        String hostsContent = "127.0.0.1 localhost\n::1 localhost ip6-localhost ip6-loopback\n";
        String nssContent = "hosts: files dns\n";

        File filesDir = appContext.getFilesDir();
        writeEtcDir(new File(filesDir, "etc"), resolvContent, hostsContent, nssContent);

        File rootfsDir = new File(filesDir, RuntimePaths.ROOTFS_ASSET);
        if (rootfsDir.isDirectory()) {
            writeEtcDir(new File(rootfsDir, "etc"), resolvContent, hostsContent, nssContent);
        }
    }

    private static void writeEtcDir(File etc, String resolv, String hosts, String nss) {
        if (!etc.exists() && !etc.mkdirs()) {
            Log.w(TAG, "cannot create " + etc);
            return;
        }
        writeIfChanged(new File(etc, "resolv.conf"), resolv);
        writeIfChanged(new File(etc, "hosts"), hosts);
        writeIfChanged(new File(etc, "nsswitch.conf"), nss);
    }

    private static void writeIfChanged(File target, String content) {
        if (target.isFile() && target.length() == content.length()) {
            try (FileInputStream in = new FileInputStream(target)) {
                if (content.equals(IoUtil.readAll(in, "UTF-8"))) {
                    return;
                }
            } catch (Exception ignored) {
            }
        }
        AtomicFileWriter.writeText(target, content);
    }
}
