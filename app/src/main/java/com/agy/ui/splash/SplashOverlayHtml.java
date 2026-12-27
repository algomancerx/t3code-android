package com.agy.ui.splash;

import android.webkit.WebView;

/** Renders status/failure overlays whose Retry button calls window.SplashRetry. */
public final class SplashOverlayHtml {

    private SplashOverlayHtml() {
    }

    /** Transient status (e.g. auto-restart in progress): message, optional Retry. */
    public static void show(WebView splashView, String title, String message,
                            String foregroundColor, String backgroundColor, boolean retryable) {
        if (splashView == null) {
            return;
        }
        splashView.loadDataWithBaseURL("http://app.t3code.local/",
                getOverlayHtml(title, message, foregroundColor, backgroundColor, retryable),
                "text/html", "utf-8", null);
    }

    public static String getOverlayHtml(String title, String message,
                                        String foregroundColor, String backgroundColor,
                                        boolean retryable) {
        String safeTitle = escape(title == null ? "T3 Code" : title);
        String safe = escape(message == null ? "unknown error" : message);
        boolean dark = isDarkHex(backgroundColor);
        String cardBg = dark ? "#1A1A1F" : "#F4F4F5";
        String logBg = dark ? "#121216" : "#FFFFFF";
        String mutedFg = dark ? "#A1A1AA" : "#52525B";
        String secBg = dark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)";
        String badgeHtml = retryable
                ? "    <div class=\"badge err\" aria-hidden=\"true\">"
                + "<svg width=\"20\" height=\"20\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\">"
                + "<circle cx=\"12\" cy=\"12\" r=\"9\"/><line x1=\"12\" y1=\"8\" x2=\"12\" y2=\"12\"/><circle cx=\"12\" cy=\"16\" r=\"0.5\" fill=\"currentColor\"/></svg></div>\n"
                : "    <div class=\"badge spin\" aria-hidden=\"true\"></div>\n";
        String badgeErrBg = dark ? "rgba(248,113,113,0.14)" : "rgba(220,38,38,0.10)";
        String badgeErrFg = dark ? "#F87171" : "#DC2626";
        String button = retryable
                ? "    <div class=\"btn-group\">\n"
                + "      <button class=\"btn retry\" onclick=\"agyRetry()\">Retry</button>\n"
                + "      <button class=\"btn sec\" onclick=\"agyCopyLogs(this)\">Copy Logs</button>\n"
                + "      <button class=\"btn sec\" onclick=\"agySaveLogs()\">Save Logs</button>\n"
                + "    </div>\n"
                : "";
        return "<!DOCTYPE html>\n"
                + "<html>\n"
                + "<head>\n"
                + "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1.0\">\n"
                + "<style>\n"
                + "  * { box-sizing: border-box; }\n"
                + "  html, body {\n"
                + "    margin: 0; padding: 0; height: 100%; width: 100%;\n"
                + "    background: " + backgroundColor + ";\n"
                + "    color: " + foregroundColor + ";\n"
                + "    font-family: system-ui, -apple-system, sans-serif;\n"
                + "  }\n"
                + "  body {\n"
                + "    display: flex; align-items: center; justify-content: center;\n"
                + "    padding: 24px;\n"
                + "  }\n"
                + "  .card {\n"
                + "    width: 100%; max-width: 440px;\n"
                + "    background: " + cardBg + ";\n"
                + "    border-radius: 16px;\n"
                + "    padding: 24px;\n"
                + "    display: flex; flex-direction: column; align-items: center; text-align: center;\n"
                + "    box-shadow: 0 8px 24px rgba(0,0,0," + (dark ? "0.40" : "0.08") + "), 0 1px 3px rgba(0,0,0," + (dark ? "0.24" : "0.06") + ");\n"
                + "  }\n"
                + "  .badge {\n"
                + "    width: 40px; height: 40px; border-radius: 9999px;\n"
                + "    display: flex; align-items: center; justify-content: center;\n"
                + "    margin-bottom: 16px;\n"
                + "  }\n"
                + "  .badge.err { background: " + badgeErrBg + "; color: " + badgeErrFg + "; }\n"
                + "  .badge.spin {\n"
                + "    width: 32px; height: 32px;\n"
                + "    border: 2.5px solid " + secBg + ";\n"
                + "    border-top-color: " + foregroundColor + ";\n"
                + "    animation: spin 0.8s linear infinite;\n"
                + "  }\n"
                + "  @keyframes spin { to { transform: rotate(360deg); } }\n"
                + "  .title { font-size: 16px; font-weight: 600; line-height: 1.25; margin: 0 0 8px; }\n"
                + "  .subtitle { font-size: 13px; color: " + mutedFg + "; line-height: 1.45; margin: 0 0 16px; }\n"
                + "  .msg {\n"
                + "    width: 100%; max-width: 65ch; max-height: 220px;\n"
                + "    overflow: auto; -webkit-overflow-scrolling: touch;\n"
                + "    background: " + logBg + ";\n"
                + "    color: " + mutedFg + ";\n"
                + "    border-radius: 12px;\n"
                + "    padding: 12px 16px;\n"
                + "    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;\n"
                + "    font-size: 12px; line-height: 1.5;\n"
                + "    text-align: left; word-break: break-word; white-space: pre-wrap;\n"
                + "  }\n"
                + "  .btn-group {\n"
                + "    width: 100%; display: flex; flex-wrap: wrap; gap: 8px;\n"
                + "    justify-content: center; margin-top: 24px;\n"
                + "  }\n"
                + "  .btn {\n"
                + "    flex: 1 1 auto; min-height: 44px; min-width: 44px;\n"
                + "    padding: 12px 16px; border: none; border-radius: 8px;\n"
                + "    font-size: 13px; font-weight: 600; font-family: inherit;\n"
                + "    cursor: pointer;\n"
                + "    transition: transform 120ms ease-out, opacity 140ms ease;\n"
                + "  }\n"
                + "  .btn:active { transform: scale(0.97); }\n"
                + "  .btn:disabled { opacity: 0.6; cursor: default; }\n"
                + "  .retry {\n"
                + "    flex-basis: 100%;\n"
                + "    color: " + backgroundColor + ";\n"
                + "    background: " + foregroundColor + ";\n"
                + "  }\n"
                + "  .sec {\n"
                + "    color: " + foregroundColor + ";\n"
                + "    background: " + secBg + ";\n"
                + "  }\n"
                + "</style>\n"
                + "</head>\n"
                + "<body>\n"
                + "  <div class=\"card\">\n"
                + badgeHtml
                + "    <div class=\"title\">" + safeTitle + "</div>\n"
                + (retryable ? "    <div class=\"subtitle\">Check the details below, retry startup, or share logs.</div>\n" : "")
                + "    <div class=\"msg\">" + safe + "</div>\n"
                + button
                + "  </div>\n"
                + "  <script>\n"
                + "    function agyRetry() {\n"
                + "      var btn = document.querySelector('.btn.retry');\n"
                + "      if (btn) { btn.disabled = true; btn.textContent = 'Retrying\u2026'; }\n"
                + "      if (window.SplashRetry && window.SplashRetry.retry) {\n"
                + "        window.SplashRetry.retry();\n"
                + "      }\n"
                + "    }\n"
                + "    function agyCopyLogs(btn) {\n"
                + "      if (window.SplashRetry && window.SplashRetry.copyLogs) {\n"
                + "        window.SplashRetry.copyLogs();\n"
                + "        if (btn) {\n"
                + "          var orig = btn.textContent;\n"
                + "          btn.textContent = 'Copied \u2713';\n"
                + "          setTimeout(function() { btn.textContent = orig; }, 1500);\n"
                + "        }\n"
                + "      }\n"
                + "    }\n"
                + "    function agySaveLogs() {\n"
                + "      if (window.SplashRetry && window.SplashRetry.saveLogs) {\n"
                + "        window.SplashRetry.saveLogs();\n"
                + "      }\n"
                + "    }\n"
                + "  </script>\n"
                + "</body>\n"
                + "</html>\n";
    }

    private static boolean isDarkHex(String hex) {
        if (hex == null || hex.isEmpty()) {
            return true;
        }
        String clean = hex.trim().replace("#", "");
        if (clean.length() == 3) {
            clean = "" + clean.charAt(0) + clean.charAt(0)
                    + clean.charAt(1) + clean.charAt(1)
                    + clean.charAt(2) + clean.charAt(2);
        }
        if (clean.length() != 6) {
            return true;
        }
        try {
            int r = Integer.parseInt(clean.substring(0, 2), 16);
            int g = Integer.parseInt(clean.substring(2, 4), 16);
            int b = Integer.parseInt(clean.substring(4, 6), 16);
            return (0.299 * r + 0.587 * g + 0.114 * b) < 128.0;
        } catch (NumberFormatException ignored) {
            return true;
        }
    }

    private static String escape(String value) {
        return value.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;");
    }
}
