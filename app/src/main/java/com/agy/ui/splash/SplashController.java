package com.agy.ui.splash;

import android.app.Activity;
import android.content.Context;
import android.graphics.Color;
import android.view.View;
import android.webkit.WebView;
import android.widget.FrameLayout;

import com.agy.theme.ThemeManager;

/**
 * Owns the 3-dot splash WebView: shows the loading animation, transient
 * restart status, and fail-closed errors; dismisses it when the UI paints.
 */
public final class SplashController {

    public static final int MODE_LOADING = 0;
    public static final int MODE_TRANSIENT = 1;
    public static final int MODE_ERROR = 2;

    private final Context context;
    private final WebView view;
    private final ThemeManager theme;
    private final FrameLayout root;

    private SplashRetryListener retryListener;
    private boolean dismissed = false;
    private boolean fatalShown = false;
    private int mode = MODE_LOADING;
    private String lastTitle;
    private String lastMessage;
    private boolean lastRetryable = false;

    public SplashController(Context context, ThemeManager theme, FrameLayout root) {
        this.context = context;
        this.theme = theme;
        this.root = root;
        this.view = new WebView(context);
        this.view.setBackgroundColor(Color.TRANSPARENT);
        android.webkit.WebSettings settings = this.view.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
    }

    public WebView view() {
        return view;
    }

    public int mode() {
        return mode;
    }

    public boolean isFatalShown() {
        return fatalShown;
    }

    public void setRetryListener(SplashRetryListener listener) {
        this.retryListener = listener;
        SplashRetryBridge.bind(view, context, listener);
    }

    /** Skip the startup loading splash; keep the overlay hidden unless a fatal error occurs. */
    public void loadInitial() {
        mode = MODE_LOADING;
        dismissed = true;
        view.setAlpha(0f);
        view.setVisibility(View.GONE);
    }

    /** Keep loading state non-blocking so the app boots straight into the WebView. */
    public void showLoading() {
        mode = MODE_LOADING;
        dismissed = true;
        view.setVisibility(View.GONE);
    }

    /** Non-fatal status (auto-restart running): overlay without a Retry button. */
    public void showTransient(String message) {
        if (fatalShown) {
            return;
        }
        setVisible();
        if (mode != MODE_TRANSIENT) {
            mode = MODE_TRANSIENT;
            lastTitle = "Restarting T3 Code";
            lastMessage = message;
            lastRetryable = false;
            SplashOverlayHtml.show(view, lastTitle, lastMessage,
                    foreground(), background(), false);
        }
    }

    /** Fail-closed startup failure: readable message with a Retry action. */
    public void showFatalError(String message) {
        if (fatalShown) {
            return;
        }
        fatalShown = true;
        mode = MODE_ERROR;
        lastTitle = "T3 Code failed to start";
        lastMessage = message;
        lastRetryable = retryListener != null;
        setVisible();
        SplashRetryBridge.bind(view, context, retryListener);
        SplashOverlayHtml.show(view, lastTitle, lastMessage,
                foreground(), background(), lastRetryable);
    }

    /** Called when a fresh ready generation begins; errors can be shown again. */
    public void clearFatal() {
        fatalShown = false;
    }

    public void setVisible() {
        dismissed = false;
        view.setAlpha(1f);
        if (view.getVisibility() != View.VISIBLE) {
            view.setVisibility(View.VISIBLE);
        }
        if (root != null) {
            root.bringChildToFront(view);
        }
    }

    /** Idempotent; called by AndroidBridge.onUiReady() on the main thread. */
    public void dismiss() {
        if (dismissed) {
            return;
        }
        dismissed = true;
        view.animate()
                .alpha(0f)
                .setDuration(280)
                .withEndAction(new Runnable() {
                    @Override
                    public void run() {
                        view.setVisibility(View.GONE);
                        try {
                            view.stopLoading();
                            view.loadUrl("about:blank");
                        } catch (Exception ignored) {
                        }
                    }
                })
                .start();
    }

    /** Re-render the splash after a theme/configuration change. */
    public void refresh() {
        view.setBackgroundColor(Color.TRANSPARENT);
        if (dismissed) {
            return;
        }
        if (mode == MODE_LOADING) {
            SplashLoadingHtml.load(view, foreground(), background());
        } else if ((mode == MODE_ERROR || mode == MODE_TRANSIENT) && lastTitle != null) {
            SplashOverlayHtml.show(view, lastTitle, lastMessage,
                    foreground(), background(), lastRetryable);
        }
    }

    /** Startup splash overlay is disabled; let the OS window transition straight to the WebView. */
    public void installExitAnimation(Activity activity) {
        // No-op: loading splash overlay removed (UI-01).
    }

    private String foreground() {
        return theme.getForegroundHex();
    }

    private String background() {
        return theme.getBackgroundHex();
    }
}
