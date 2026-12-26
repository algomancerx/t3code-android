package com.agy.util;

import android.net.Uri;

import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Redacts credentials and query strings before URLs enter logs or exported reports. */
public final class SensitiveDataRedactor {

    private static final Pattern URL = Pattern.compile("(?i)(?:https?|wss?|t3code)://[^\\s\\\"'<>]+");
    private static final Pattern SECRET_FIELD = Pattern.compile(
            "(?i)([\\\"]?(?:access[_-]?token|refresh[_-]?token|id[_-]?token|"
                    + "csrf[_-]?token|auth[_-]?token|oauth[_-]?token|client[_-]?secret|"
                    + "device[_-]?code|code[_-]?verifier|session[_-]?state|password|passwd|"
                    + "api[_-]?key|secret|token)[\\\"]?"
                    + "\\s*[:=]\\s*[\\\"]?)([^\\\"'\\s,;&}]+)");
    private static final Pattern SENSITIVE_HEADER = Pattern.compile(
            "(?i)([\\\"]?(?:authorization|cookie)[\\\"]?\\s*[:=]\\s*)[^,}\\r\\n]+");
    private static final Pattern BEARER = Pattern.compile(
            "(?i)(\\bBearer\\s+)[A-Za-z0-9._~+/-]+=*");

    private SensitiveDataRedactor() {
    }

    /** Returns only the scheme, host, and port; path, credentials, query and fragment are omitted. */
    public static String safeUrl(String value) {
        if (value == null || value.isEmpty()) {
            return "<url>";
        }
        try {
            Uri uri = Uri.parse(value);
            String scheme = uri.getScheme();
            String host = uri.getHost();
            if (scheme == null || host == null || host.isEmpty()) {
                return "<url>";
            }
            StringBuilder safe = new StringBuilder()
                    .append(scheme.toLowerCase(Locale.US)).append("://").append(host);
            int port = uri.getPort();
            if (port >= 0) {
                safe.append(':').append(port);
            }
            return safe.append("/<redacted>").toString();
        } catch (Exception ignored) {
            return "<url>";
        }
    }

    /** Redacts full URL paths and sensitive token fields embedded in arbitrary log text. */
    public static String redactLine(String line) {
        if (line == null || line.isEmpty() || !mayContainSensitiveData(line)) {
            return line;
        }
        Matcher urls = URL.matcher(line);
        StringBuffer output = new StringBuffer();
        while (urls.find()) {
            urls.appendReplacement(output, Matcher.quoteReplacement(safeUrl(urls.group())));
        }
        urls.appendTail(output);
        String redacted = SECRET_FIELD.matcher(output.toString()).replaceAll("$1<redacted>");
        redacted = SENSITIVE_HEADER.matcher(redacted).replaceAll("$1<redacted>");
        return BEARER.matcher(redacted).replaceAll("$1<redacted>");
    }

    /** Fast single-pass pre-check so plain lines skip all regex/Matcher allocations. */
    private static boolean mayContainSensitiveData(String line) {
        int len = line.length();
        for (int i = 0; i < len; i++) {
            char c = line.charAt(i);
            if (c == ':' || c == '=') {
                return true;
            }
            if ((c == 'b' || c == 'B') && i + 6 < len
                    && line.regionMatches(true, i, "bearer", 0, 6)
                    && Character.isWhitespace(line.charAt(i + 6))) {
                return true;
            }
        }
        return false;
    }
}
