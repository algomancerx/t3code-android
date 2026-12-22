package com.agy.ui.webview;

import android.content.Context;
import android.webkit.WebView;

import com.agy.bridge.AndroidBridge;
import com.agy.theme.ThemeManager;
import com.agy.util.CoreUrl;

/**
 * Loads the live T3 Code web UI directly from the local HTTP server
 * (http://127.0.0.1:<port>/).
 */
public final class AppLoader {

    private AppLoader() {
    }

    public static void load(Context context, WebView webView, ThemeManager theme,
                            AndroidBridge bridge) {
        int port = bridge.getEnginePort();
        if (theme != null) {
            theme.applyToWebView(webView);
        }
        webView.loadUrl(CoreUrl.startUrl(port));
    }
}
