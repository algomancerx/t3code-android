package com.agy.ui.webview;

import android.content.Context;
import android.webkit.CookieManager;
import android.webkit.WebView;

import com.agy.bridge.AndroidBridge;
import com.agy.core.CoreRuntimeState;
import com.agy.theme.ThemeManager;
import com.agy.util.CoreUrl;

/**
 * Loads the live T3 Code web UI directly from the local HTTP server
 * (http://127.0.0.1:<port>/), automatically passing the one-time #token=
 * pairing URL when no persisted browser session cookie exists.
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
        String baseUrl = CoreUrl.baseUrl(port);
        String cookies = CookieManager.getInstance().getCookie(baseUrl);
        String pairingUrl = CoreRuntimeState.pairingUrl;
        if ((cookies == null || cookies.trim().isEmpty()) && pairingUrl != null && !pairingUrl.isEmpty()) {
            webView.loadUrl(pairingUrl);
        } else {
            webView.loadUrl(CoreUrl.startUrl(port));
        }
    }
}
