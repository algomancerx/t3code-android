package com.agy.core;

import android.util.Log;

import com.agy.util.SensitiveDataRedactor;

import java.io.BufferedWriter;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStreamWriter;
import java.io.Writer;
import java.nio.charset.StandardCharsets;

/** Appends core stdout to files/logs/core.log. */
public final class CoreLogWriter {

    private static final String TAG = "CoreLogWriter";
    private static final int BUFFER_BYTES = 8192;
    private static final int FLUSH_EVERY_LINES = 64;
    private static final long FLUSH_INTERVAL_MS = 250L;

    private static final class BufferedLogWriter extends BufferedWriter {
        private int linesSinceFlush = 0;
        private long lastFlushMs = System.currentTimeMillis();

        BufferedLogWriter(Writer out) {
            super(out, BUFFER_BYTES);
        }

        void writeLineBuffered(String safeLine) throws IOException {
            synchronized (lock) {
                write(safeLine);
                write('\n');
                linesSinceFlush++;
                long now = System.currentTimeMillis();
                if (linesSinceFlush >= FLUSH_EVERY_LINES
                        || (now - lastFlushMs) >= FLUSH_INTERVAL_MS
                        || isErrorLine(safeLine)) {
                    flush();
                    linesSinceFlush = 0;
                    lastFlushMs = now;
                }
            }
        }
    }

    private CoreLogWriter() {
    }

    public static Writer open(File filesDir) {
        try {
            File dir = new File(filesDir, "logs");
            dir.mkdirs();
            return new BufferedLogWriter(new OutputStreamWriter(
                    new FileOutputStream(new File(dir, "core.log"), false),
                    StandardCharsets.UTF_8));
        } catch (Exception e) {
            Log.w(TAG, "cannot open core log", e);
            return null;
        }
    }

    public static void writeLine(Writer log, String line) {
        if (log == null || line == null) {
            return;
        }
        writePreRedactedLine(log, SensitiveDataRedactor.redactLine(line));
    }

    public static void writePreRedactedLine(Writer log, String safeLine) {
        if (log == null || safeLine == null) {
            return;
        }
        try {
            if (log instanceof BufferedLogWriter) {
                ((BufferedLogWriter) log).writeLineBuffered(safeLine);
            } else {
                log.write(safeLine);
                log.write('\n');
                log.flush();
            }
        } catch (Exception ignored) {
            flushQuietly(log);
        }
    }

    public static void closeQuietly(Writer writer) {
        if (writer != null) {
            try {
                writer.close();
            } catch (Exception ignored) {
            }
        }
    }

    private static void flushQuietly(Writer writer) {
        try {
            writer.flush();
        } catch (Exception ignored) {
        }
    }

    private static boolean isErrorLine(String line) {
        return line.contains("ERROR")
                || line.contains("FATAL")
                || line.contains("PANIC")
                || line.contains("Exception")
                || line.contains("Error")
                || line.contains("error")
                || line.contains("fatal")
                || line.contains("panic");
    }
}
