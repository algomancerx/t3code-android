package com.agy.ui.splash;

import android.webkit.WebView;

/**
 * Clean T3 Code boot screen shown while the local t3 server starts and pairs.
 */
public final class SplashLoadingHtml {

    private SplashLoadingHtml() {
    }

    public static String getLoadingHtml(String foregroundColor, String backgroundColor) {
        return "<!DOCTYPE html>\n"
                + "<html>\n"
                + "<head>\n"
                + "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1.0\">\n"
                + "<style>\n"
                + "  :root {\n"
                + "    --bg: " + backgroundColor + ";\n"
                + "    --fg: " + foregroundColor + ";\n"
                + "  }\n"
                + "  html, body {\n"
                + "    margin: 0;\n"
                + "    padding: 0;\n"
                + "    height: 100%;\n"
                + "    width: 100%;\n"
                + "    background: var(--bg);\n"
                + "    color: var(--fg);\n"
                + "    font-family: system-ui, -apple-system, sans-serif;\n"
                + "    display: flex;\n"
                + "    flex-direction: column;\n"
                + "    align-items: center;\n"
                + "    justify-content: center;\n"
                + "    gap: 12px;\n"
                + "    overflow: hidden;\n"
                + "    -webkit-user-select: none;\n"
                + "  }\n"
                + "  .brand {\n"
                + "    font-size: 22px;\n"
                + "    font-weight: 700;\n"
                + "    letter-spacing: -0.02em;\n"
                + "  }\n"
                + "  .status {\n"
                + "    font-size: 13px;\n"
                + "    opacity: 0.6;\n"
                + "  }\n"
                + "  .bar {\n"
                + "    width: 120px;\n"
                + "    height: 2px;\n"
                + "    border-radius: 2px;\n"
                + "    background: rgba(128,128,128,0.22);\n"
                + "    overflow: hidden;\n"
                + "  }\n"
                + "  .bar::after {\n"
                + "    content: '';\n"
                + "    display: block;\n"
                + "    width: 45%;\n"
                + "    height: 100%;\n"
                + "    background: var(--fg);\n"
                + "    opacity: 0.75;\n"
                + "    animation: slide 1.1s ease-in-out infinite;\n"
                + "  }\n"
                + "  @keyframes slide {\n"
                + "    0% { transform: translateX(-100%); }\n"
                + "    100% { transform: translateX(260%); }\n"
                + "  }\n"
                + "</style>\n"
                + "</head>\n"
                + "<body>\n"
                + "  <div class=\"brand\">T3 Code</div>\n"
                + "  <div class=\"bar\"></div>\n"
                + "  <div class=\"status\">Starting T3 server\u2026</div>\n"
                + "</body>\n"
                + "</html>\n";
    }

    public static void load(WebView splashView, String foregroundColor, String backgroundColor) {
        if (splashView == null) {
            return;
        }
        splashView.loadDataWithBaseURL(null, getLoadingHtml(foregroundColor, backgroundColor),
                "text/html", "utf-8", null);
    }
}
