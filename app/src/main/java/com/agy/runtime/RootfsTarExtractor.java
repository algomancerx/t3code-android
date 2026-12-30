package com.agy.runtime;

import android.system.ErrnoException;
import android.system.Os;
import android.util.Log;

import com.agy.install.TarHeader;
import com.agy.install.TarPath;
import com.agy.install.TextFileDetector;
import com.agy.util.FileModeUtil;
import com.agy.util.PathSafety;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.zip.GZIPInputStream;

/**
 * Pure-Java .tar.gz extractor tailored for Ubuntu ARM64 rootfs archives.
 *
 * Unlike {@link com.agy.install.TarExtractor}, this extractor:
 *  - Permits rootfs-internal absolute symlinks (e.g. /etc/alternatives/...)
 *    because they are resolved strictly inside PRoot/tawcroot guest /.
 *  - Materializes hard links (type '1') as file copies so Android filesystems
 *    never fail with EPERM on link(2).
 *  - Parses PAX ('x') path/linkpath headers and GNU ('L'/'K') long headers.
 *  - Safely skips device/FIFO entries ('3', '4', '6'), since /dev is bound at runtime.
 */
public final class RootfsTarExtractor {

    private static final String TAG = "RootfsTarExtractor";
    private static final int IO_BUFFER_BYTES = 256 * 1024;

    private RootfsTarExtractor() {
    }

    public static int untarGz(InputStream raw, File dest) throws IOException {
        return untarGz(raw, dest, false);
    }

    public static int untarGz(InputStream raw, File dest, boolean freshDest) throws IOException {
        try (InputStream in = new GZIPInputStream(new BufferedInputStream(raw, IO_BUFFER_BYTES), IO_BUFFER_BYTES)) {
            return untar(in, dest, freshDest);
        }
    }

    public static int untar(InputStream in, File dest) throws IOException {
        return untar(in, dest, false);
    }

    public static int untar(InputStream in, File dest, boolean freshDest) throws IOException {
        byte[] header = new byte[512];
        String gnuLongName = null;
        String gnuLongLink = null;
        String paxPath = null;
        String paxLinkPath = null;
        int extracted = 0;

        while (TarHeader.readBlock(in, header)) {
            if (TarHeader.isZeroBlock(header)) {
                break;
            }
            String name = TarHeader.readField(header, 0, 100);
            long mode = TarHeader.readOctal(header, 100, 8);
            long size = TarHeader.readOctal(header, 124, 12);
            int type = header[156] & 0xff;
            String link = TarHeader.readField(header, 157, 100);
            String dirPrefix = TarHeader.readField(header, 345, 155);

            if (type == 0) {
                type = '0';
            }
            if (type == 'L') {
                gnuLongName = trimNulls(new String(readEntry(in, size), StandardCharsets.UTF_8));
                continue;
            }
            if (type == 'K') {
                gnuLongLink = trimNulls(new String(readEntry(in, size), StandardCharsets.UTF_8));
                continue;
            }
            if (type == 'x') {
                String pax = new String(readEntry(in, size), StandardCharsets.UTF_8);
                String[] parsed = parsePax(pax);
                if (parsed[0] != null) {
                    paxPath = parsed[0];
                }
                if (parsed[1] != null) {
                    paxLinkPath = parsed[1];
                }
                continue;
            }
            if (type == 'g') {
                skipEntry(in, size);
                continue;
            }

            if (dirPrefix != null && !dirPrefix.isEmpty()) {
                name = dirPrefix + "/" + name;
            }
            if (gnuLongName != null) {
                name = gnuLongName;
                gnuLongName = null;
            }
            if (paxPath != null) {
                name = paxPath;
                paxPath = null;
            }
            if (gnuLongLink != null) {
                link = gnuLongLink;
                gnuLongLink = null;
            }
            if (paxLinkPath != null) {
                link = paxLinkPath;
                paxLinkPath = null;
            }

            name = TarPath.normalize(name);
            if (name == null) {
                throw new IOException("unsafe rootfs tar entry path");
            }
            if (name.isEmpty()) {
                skipEntry(in, size);
                continue;
            }

            File out = new File(dest, name);
            ensureParentInside(dest, out);

            if (type == '5') {
                skipEntry(in, size);
                if (!freshDest) removeConflictingLeaf(out, true);
                if (!out.isDirectory() && !out.mkdirs() && !out.isDirectory()) {
                    throw new IOException("cannot create dir " + out);
                }
                FileModeUtil.applyMode(out, mode == 0 ? 0755 : mode);
                extracted++;
            } else if (type == '0') {
                if (!freshDest) removeConflictingLeaf(out, false);
                writeFile(in, out, size, dest);
                FileModeUtil.applyMode(out, mode == 0 ? 0644 : mode);
                extracted++;
            } else if (type == '2') {
                skipEntry(in, size);
                if (link == null || link.isEmpty() || link.indexOf('\0') >= 0) {
                    throw new IOException("invalid symlink target at " + name);
                }
                if (!freshDest) removeConflictingLeaf(out, false);
                try {
                    Os.symlink(link, out.getAbsolutePath());
                } catch (ErrnoException e) {
                    throw new IOException("cannot create symlink " + out + " -> " + link, e);
                }
                extracted++;
            } else if (type == '1') {
                skipEntry(in, size);
                String normTarget = TarPath.normalize(link);
                if (normTarget == null || normTarget.isEmpty()) {
                    Log.w(TAG, "skipping invalid hardlink " + name + " -> " + link);
                    continue;
                }
                File targetFile = new File(dest, normTarget);
                if (!PathSafety.isInside(dest, targetFile) || !targetFile.isFile()) {
                    Log.w(TAG, "skipping unresolved hardlink " + name + " -> " + normTarget);
                    continue;
                }
                if (!freshDest) removeConflictingLeaf(out, false);
                copyFile(targetFile, out);
                FileModeUtil.applyMode(out, mode == 0 ? 0644 : mode);
                extracted++;
            } else if (type == '3' || type == '4' || type == '6') {
                // Device nodes and FIFOs are skipped; /dev is bind-mounted at runtime.
                skipEntry(in, size);
            } else {
                skipEntry(in, size);
                Log.w(TAG, "skipping unsupported rootfs tar entry type " + (char) type + " at " + name);
            }
        }
        return extracted;
    }

    private static String trimNulls(String s) {
        int end = s.length();
        while (end > 0 && (s.charAt(end - 1) == '\0' || s.charAt(end - 1) == '\n')) {
            end--;
        }
        return s.substring(0, end);
    }

    private static String[] parsePax(String pax) {
        String path = null;
        String linkPath = null;
        int idx = 0;
        int len = pax.length();
        while (idx < len) {
            int sp = pax.indexOf(' ', idx);
            if (sp <= idx) {
                break;
            }
            int recLen;
            try {
                recLen = Integer.parseInt(pax.substring(idx, sp));
            } catch (NumberFormatException e) {
                break;
            }
            if (recLen <= 0 || idx + recLen > len) {
                break;
            }
            String kv = pax.substring(sp + 1, idx + recLen);
            if (kv.endsWith("\n")) {
                kv = kv.substring(0, kv.length() - 1);
            }
            if (kv.startsWith("path=")) {
                path = kv.substring(5);
            } else if (kv.startsWith("linkpath=")) {
                linkPath = kv.substring(9);
            }
            idx += recLen;
        }
        return new String[]{path, linkPath};
    }

    private static void ensureParentInside(File dest, File out) throws IOException {
        File parent = out.getParentFile();
        if (parent != null && !PathSafety.isInside(dest, parent)) {
            throw new IOException("tar entry parent escapes rootfs: " + out);
        }
        if (parent != null && !parent.isDirectory() && !parent.mkdirs() && !parent.isDirectory()) {
            throw new IOException("cannot create parent " + parent);
        }
    }

    private static void removeConflictingLeaf(File out, boolean allowDirectory) throws IOException {
        if (TextFileDetector.isSymlink(out)) {
            try {
                Os.remove(out.getAbsolutePath());
            } catch (ErrnoException e) {
                throw new IOException("cannot replace symlink " + out, e);
            }
            return;
        }
        if (!out.exists()) {
            return;
        }
        if (out.isDirectory()) {
            if (allowDirectory) {
                return;
            }
            if (!out.delete()) {
                throw new IOException("cannot replace non-empty directory " + out);
            }
            return;
        }
        if (!out.delete()) {
            throw new IOException("cannot replace file " + out);
        }
    }

    private static void copyFile(File src, File dst) throws IOException {
        try (InputStream in = new FileInputStream(src);
             OutputStream out = new FileOutputStream(dst)) {
            byte[] buf = new byte[64 * 1024];
            int n;
            while ((n = in.read(buf)) > 0) {
                out.write(buf, 0, n);
            }
        }
    }

    private static byte[] readEntry(InputStream in, long size) throws IOException {
        if (size < 0 || size > (8L << 20)) {
            throw new IOException("unreasonable tar entry size: " + size);
        }
        ByteArrayOutputStream out = new ByteArrayOutputStream((int) size);
        copy(in, out, size);
        skipPadding(in, size);
        return out.toByteArray();
    }

    private static void skipEntry(InputStream in, long size) throws IOException {
        skipExactly(in, size);
        skipPadding(in, size);
    }

    private static void writeFile(InputStream in, File out, long size, File dest) throws IOException {
        ensureParentInside(dest, out);
        try (OutputStream os = new FileOutputStream(out)) {
            copy(in, os, size);
        }
        skipPadding(in, size);
    }

    private static void copy(InputStream in, OutputStream out, long size) throws IOException {
        if (size < 0) {
            throw new IOException("negative tar entry size: " + size);
        }
        byte[] buffer = new byte[IO_BUFFER_BYTES];
        long remaining = size;
        while (remaining > 0) {
            int read = in.read(buffer, 0, (int) Math.min(buffer.length, remaining));
            if (read < 0) {
                throw new IOException("truncated tar entry");
            }
            out.write(buffer, 0, read);
            remaining -= read;
        }
    }

    private static void skipExactly(InputStream in, long size) throws IOException {
        if (size <= 0) {
            return;
        }
        byte[] buffer = new byte[8192];
        long remaining = size;
        while (remaining > 0) {
            int read = in.read(buffer, 0, (int) Math.min(buffer.length, remaining));
            if (read < 0) {
                throw new IOException("truncated tar entry");
            }
            remaining -= read;
        }
    }

    private static void skipPadding(InputStream in, long size) throws IOException {
        long pad = (512 - (size % 512)) % 512;
        skipExactly(in, pad);
    }
}
