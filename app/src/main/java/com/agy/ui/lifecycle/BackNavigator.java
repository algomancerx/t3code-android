package com.agy.ui.lifecycle;

import android.webkit.WebBackForwardList;
import android.webkit.WebHistoryItem;
import android.webkit.WebView;

/** Back handling: walk WebView history before finishing the activity. */
public final class BackNavigator {

    private BackNavigator() {
    }

    /** Returns true when the WebView consumed the back press. */
    public static boolean handle(WebView webView) {
        if (webView == null || !webView.canGoBack()) {
            return false;
        }
        WebBackForwardList list = webView.copyBackForwardList();
        int prevIndex = list != null ? list.getCurrentIndex() - 1 : -1;
        if (prevIndex >= 0) {
            WebHistoryItem prev = list.getItemAtIndex(prevIndex);
            String prevUrl = prev != null ? prev.getUrl() : null;
            if (prevUrl != null) {
                String lower = prevUrl.toLowerCase(java.util.Locale.US);
                if (lower.contains("/pair") || lower.contains("#token=")) {
                    return false;
                }
            }
        }
        webView.goBack();
        return true;
    }
}
