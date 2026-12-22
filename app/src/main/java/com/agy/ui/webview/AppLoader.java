package com.agy.ui.webview;

import android.content.Context;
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
        String pairingUrl = CoreRuntimeState.pairingUrl;
        if (pairingUrl != null && !pairingUrl.isEmpty()) {
            CoreRuntimeState.pairingUrl = null;
            // Hide the WebView while /pair#token=... exchanges the session cookie so the
            // "Pair with this environment" card never flashes on startup (UI-02).
            webView.setAlpha(0f);
            webView.postDelayed(new Runnable() {
                @Override
                public void run() {
                    if (webView.getAlpha() < 1f) {
                        webView.setAlpha(1f);
                    }
                }
            }, 3500L);
            webView.loadUrl(pairingUrl);
        } else {
            webView.loadUrl(CoreUrl.startUrl(port));
        }
    }
}
