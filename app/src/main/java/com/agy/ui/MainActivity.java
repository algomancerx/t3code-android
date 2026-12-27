package com.agy.ui;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebView;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.Toast;

import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

import com.agy.bridge.AndroidBridge;
import com.agy.core.CoreRuntimeState;
import com.agy.core.CoreServiceLauncher;
import com.agy.core.VoiceForegroundService;
import com.agy.oauth.OAuthManager;
import com.agy.oauth.OAuthTokenStore;
import com.agy.runtime.RuntimeManager;
import com.agy.shell.ShizukuBridge;
import com.agy.theme.ThemeManager;
import com.agy.ui.extra.ExtraKeysBarView;
import com.agy.ui.extra.LocalPreviewDialog;
import com.agy.ui.extra.VoiceDictationController;
import com.agy.ui.lifecycle.AppLifecycle;
import com.agy.ui.lifecycle.BackNavigator;
import com.agy.ui.lifecycle.ThemeRefresher;
import com.agy.ui.splash.SplashController;
import com.agy.ui.webview.AgyWebChromeClient;
import com.agy.ui.webview.DesktopModePrefs;
import com.agy.ui.webview.WebViewHost;
import com.agy.util.SensitiveDataRedactor;
import com.agy.util.StartupPerf;
import com.agy.util.ViewParams;

/**
 * Activity host: builds the WebView, starts CoreServerService, shows the
 * three-dot splash until the core UI has rendered, and wires theming/OAuth.
 * All logic lives in the helper classes; this only wires them and polls.
 */
public class MainActivity extends Activity
        implements WebViewHost.Listener,
        AgyWebChromeClient.FileChooserCallback,
        AgyWebChromeClient.AudioPermissionCallback {

    private static final String TAG = "MainActivity";
    public static final String EXTRA_SHARED_PAYLOAD_JSON = "com.agy.EXTRA_SHARED_PAYLOAD_JSON";
    private static final String ACTION_SHORTCUT_NEW_THREAD = "com.t3code.SHORTCUT_NEW_THREAD";
    private static final String ACTION_SHORTCUT_SETTINGS = "com.t3code.SHORTCUT_SETTINGS";
    private static final int REQUEST_FILE_CHOOSER = 1002;
    private static final int REQUEST_RECORD_AUDIO = 1003;
    private static final long SPLASH_TIMEOUT_MS = 180000;
    private static final long POLL_STARTUP_INTERVAL_MS = 50;
    private static final long POLL_READY_INTERVAL_MS = 1000;
    private static final long BACK_EXIT_WINDOW_MS = 2000;

    public static volatile MainActivity activeActivity;

    private ValueCallback<Uri[]> filePathCallback;

    private ThemeManager themeManager;
    private OAuthManager oauthManager;
    private RuntimeManager runtimeManager;
    private ShizukuBridge shizukuBridge;
    private AndroidBridge androidBridge;
    private WebViewHost webViewHost;
    private SplashController splash;
    private FrameLayout rootLayout;
    private ExtraKeysBarView extraKeysBar;
    private boolean extraKeysEnabled = false;
    private boolean terminalActive = false;
    private LocalPreviewDialog localPreviewDialog;
    private VoiceDictationController voiceDictation;
    private VoiceForegroundService.StateListener voiceServiceStateListener;

    private boolean appLoaded = false;
    private boolean uiReady = false;
    private boolean activityResumed = false;
    private int loadedGeneration = -1;
    private long splashDeadline;
    private long lastBackPressMs = 0L;
    private String pendingShortcutAction = null;
    private final List<String> pendingSharedPayloads = new ArrayList<>();

    private final Handler handler = new Handler(Looper.getMainLooper());

    /**
     * Runs for the whole activity life: it drives the splash, loads the app on
     * ready, and keeps watching for a post-ready core death.
     */
    private final Runnable pollServer = new Runnable() {
        @Override
        public void run() {
            watchCore();
            if (activityResumed) {
                handler.postDelayed(this, appLoaded
                        ? POLL_READY_INTERVAL_MS : POLL_STARTUP_INTERVAL_MS);
            }
        }
    };

    private void watchCore() {
        String error = CoreRuntimeState.lastError;
        if (error != null) {
            if (CoreRuntimeState.restarting) {
                splash.showTransient(error);
            } else {
                splash.showFatalError(error);
            }
            return;
        }
        if (CoreRuntimeState.serverUrl != null && webViewHost != null) {
            int generation = CoreRuntimeState.readyGeneration;
            if (!appLoaded || (loadedGeneration > 0 && generation != loadedGeneration)) {
                appLoaded = true;
                uiReady = false;
                loadedGeneration = generation;
                splash.clearFatal();
                if (generation > 1) {
                    splash.showLoading();
                }
                webViewHost.loadApp();
                handler.postDelayed(new Runnable() {
                    @Override
                    public void run() {
                        if (appLoaded && !uiReady && !splash.isFatalShown()) {
                            Log.w(TAG, "watchdog: auto-dismissing splash after timeout");
                            dismissSplash();
                        }
                    }
                }, 10000);
            }
            return;
        }
        if (!appLoaded && CoreRuntimeState.serverUrl == null && !splash.isFatalShown()
                && System.currentTimeMillis() > splashDeadline) {
            splash.showFatalError("core did not start within " + (SPLASH_TIMEOUT_MS / 1000) + "s");
        }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        StartupPerf.reset("MainActivity.onCreate");
        activeActivity = this;
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);

        // Kick off CoreServerService immediately so core boot overlaps with
        // WebView creation, splash loading, and controller setup on the UI thread.
        String earlyServiceError = startCoreServiceSafe();
        StartupPerf.mark("MainActivity.serviceStarted");

        themeManager = new ThemeManager(this);
        themeManager.applyToActivity(this);


        oauthManager = new OAuthManager();
        runtimeManager = new RuntimeManager(this);
        shizukuBridge = new ShizukuBridge(this);
        androidBridge = new AndroidBridge(this, runtimeManager, shizukuBridge, themeManager);
        androidBridge.setActivity(this);
        webViewHost = new WebViewHost(this, themeManager, oauthManager, androidBridge, this, this);
        webViewHost.setListener(this);

        rootLayout = new FrameLayout(this);
        rootLayout.setBackgroundColor(themeManager.getBackgroundColor());
        setContentView(rootLayout);

        LinearLayout contentColumn = new LinearLayout(this);
        contentColumn.setOrientation(LinearLayout.VERTICAL);
        contentColumn.addView(webViewHost.getWebView(),
                new LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT, 0, 1.0f));

        extraKeysBar = new ExtraKeysBarView(this);
        extraKeysBar.applyTheme(themeManager.isDark());
        extraKeysEnabled = ExtraKeysBarView.isVisiblePref(this);
        terminalActive = false;
        updateExtraKeysBarVisibility();
        extraKeysBar.setListener(new ExtraKeysBarView.Listener() {
            @Override
            public void onKeyPressed(String key, boolean ctrlActive, boolean altActive) {
                dispatchExtraKeyToJs(key, ctrlActive, altActive);
            }

            @Override
            public void onHideRequested() {
                ExtraKeysBarView.setVisiblePref(MainActivity.this, false);
                setExtraKeysVisible(false);
                notifyExtraKeysVisibilityChanged(false);
            }
        });
        contentColumn.addView(extraKeysBar,
                new LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        rootLayout.addView(contentColumn, ViewParams.full());

        splash = new SplashController(this, themeManager, rootLayout);
        splash.setRetryListener(this::retryCore);
        rootLayout.addView(splash.view(), ViewParams.full());
        splash.loadInitial();

        splash.installExitAnimation(this);

        voiceDictation = new VoiceDictationController(this, new VoiceDictationController.Listener() {
            @Override
            public void onVoiceText(String text, boolean isFinal) {
                deliverVoiceTextToJs(text, isFinal);
            }

            @Override
            public void onDictationStateChanged(boolean listening, String error) {
                notifyVoiceDictationStateChanged(listening, error);
            }
        });

        voiceServiceStateListener = new VoiceForegroundService.StateListener() {
            @Override
            public void onStateChanged(boolean active, boolean muted) {
                notifyVoiceServiceStateChanged(active, muted);
            }
        };
        VoiceForegroundService.setStateListener(voiceServiceStateListener);

        installDynamicShortcuts();
        handleShortcutIntent(getIntent());
        handleSharedIntent(getIntent());

        splashDeadline = System.currentTimeMillis() + SPLASH_TIMEOUT_MS;

        if (earlyServiceError != null) {
            showFatalError(earlyServiceError);
        }
        StartupPerf.mark("MainActivity.onCreateDone");
    }

    private String startCoreServiceSafe() {
        try {
            CoreServiceLauncher.start(this);
            return null;
        } catch (Exception e) {
            return "cannot start core service: "
                    + (e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage());
        }
    }

    private void startCoreService() {
        String err = startCoreServiceSafe();
        if (err != null) {
            showFatalError(err);
        }
    }

    /** Keep the splash visible and replace it with a readable failure message. */
    public void showFatalError(String message) {
        splash.showFatalError(message);
    }

    /** Retry re-runs install + start: stop the service, then start it again. */
    private void retryCore() {
        splash.clearFatal();
        appLoaded = false;
        uiReady = false;
        loadedGeneration = -1;
        splashDeadline = System.currentTimeMillis() + SPLASH_TIMEOUT_MS;
        splash.showLoading();
        CoreServiceLauncher.stop(this);
        try {
            java.io.File marker = new java.io.File(runtimeManager.getRuntimeDir(), com.agy.runtime.RuntimePaths.RUNTIME_MARKER);
            if (marker.exists()) {
                marker.delete();
            }
        } catch (Exception ignored) {
        }
        handler.postDelayed(this::startCoreService, 400);
    }

    /**
     * Page load finished, but the Web UI has NOT necessarily painted yet (the
     * app bundle is large), so the splash is NOT dismissed here. Dismissal is
     * driven by web/patches/startup_ready.js -> AndroidBridge.onUiReady().
     */
    @Override
    public void onPageFinished(String url) {
        StartupPerf.mark("MainActivity.onPageFinished");
        Log.i(TAG, "onPageFinished " + SensitiveDataRedactor.safeUrl(url));
    }

    /** Idempotent; called by AndroidBridge.onUiReady() on the main thread. */
    public void dismissSplash() {
        Log.i(TAG, "dismissSplash: fading out splashView (280ms)");
        splash.dismiss();
        if (!pendingSharedPayloads.isEmpty()) {
            flushPendingSharedPayloads();
        }
        flushPendingShortcutAction();
    }

    /** Called on the main thread when startup_ready.js signals AndroidBridge.onUiReady(). */
    public void onWebUiReady() {
        StartupPerf.mark("MainActivity.webUiReady");
        uiReady = true;
        flushPendingSharedPayloads();
        flushPendingShortcutAction();
        if (VoiceForegroundService.isActive()) {
            notifyVoiceServiceStateChanged(true, VoiceForegroundService.isMuted());
        }
    }

    public void setExtraKeysVisible(boolean visible) {
        extraKeysEnabled = visible;
        updateExtraKeysBarVisibility();
    }

    public void setTerminalActive(boolean active) {
        terminalActive = active;
        updateExtraKeysBarVisibility();
    }

    public void onVisualThemeApplied(boolean dark) {
        if (extraKeysBar != null) {
            extraKeysBar.applyTheme(dark);
        }
        if (rootLayout != null) {
            rootLayout.setBackgroundColor(dark
                    ? com.agy.theme.ThemeColors.COLOR_DARK
                    : com.agy.theme.ThemeColors.COLOR_LIGHT);
        }
    }

    private void updateExtraKeysBarVisibility() {
        if (extraKeysBar != null) {
            boolean show = extraKeysEnabled && terminalActive;
            extraKeysBar.setVisibility(show ? View.VISIBLE : View.GONE);
            if (!show) {
                extraKeysBar.resetStickyModifiers();
            }
        }
    }

    public void openLocalPreview(String url) {
        if (!LocalPreviewDialog.isAllowedLoopbackUrl(url)) {
            Log.w(TAG, "refusing non-loopback local preview URL");
            return;
        }
        dismissLocalPreview();
        try {
            boolean dark = themeManager == null || themeManager.isDark();
            localPreviewDialog = new LocalPreviewDialog(this, url, dark, false);
            localPreviewDialog.show();
        } catch (Exception e) {
            Log.w(TAG, "failed opening LocalPreviewDialog", e);
        }
    }

    public void openNativeBrowser(String url) {
        if (!LocalPreviewDialog.isAllowedWebUrl(url)) {
            Log.w(TAG, "refusing disallowed browser URL");
            return;
        }
        dismissLocalPreview();
        try {
            boolean dark = themeManager == null || themeManager.isDark();
            localPreviewDialog = new LocalPreviewDialog(this, url, dark, true);
            localPreviewDialog.show();
        } catch (Exception e) {
            Log.w(TAG, "failed opening native browser LocalPreviewDialog", e);
        }
    }

    private void dismissLocalPreview() {
        if (localPreviewDialog != null) {
            try {
                if (localPreviewDialog.isShowing()) {
                    localPreviewDialog.dismiss();
                }
            } catch (Exception ignored) {
            }
            localPreviewDialog = null;
        }
    }

    public void openRemotePortal(String url) {
        if (url == null || !url.startsWith("https://antigravity.google.com")) {
            return;
        }
        Uri uri = Uri.parse(url);
        String defaultPkg = com.agy.oauth.CustomTabLauncher.resolveDefaultBrowserPackage(this);
        if (defaultPkg != null) {
            Intent customTab = new Intent(Intent.ACTION_VIEW, uri);
            customTab.addCategory(Intent.CATEGORY_BROWSABLE);
            customTab.setPackage(defaultPkg);
            Bundle extras = new Bundle();
            extras.putBinder("android.support.customtabs.extra.SESSION", null);
            customTab.putExtras(extras);
            customTab.putExtra("android.support.customtabs.extra.TOOLBAR_COLOR",
                    themeManager != null ? themeManager.getBackgroundColor() : 0xFF101010);
            customTab.putExtra("android.support.customtabs.extra.TITLE_VISIBILITY", 1);
            customTab.putExtra("android.support.customtabs.extra.ENABLE_URLBAR_HIDING", true);
            try {
                startActivity(customTab);
                Log.i(TAG, "opened remote portal in Custom Tab pkg=" + defaultPkg);
                return;
            } catch (Exception e) {
                Log.w(TAG, "Custom Tab launch failed, falling back to browser: " + e.getMessage());
            }
        }
        if (oauthManager != null) {
            oauthManager.openInBrowser(this, url);
        } else {
            new com.agy.oauth.CustomTabLauncher().openInBrowser(this, url);
        }
    }

    private void installDynamicShortcuts() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N_MR1) {
            return;
        }
        try {
            android.content.pm.ShortcutManager sm = getSystemService(android.content.pm.ShortcutManager.class);
            if (sm == null) {
                return;
            }
            Intent newThreadIntent = new Intent(this, getClass());
            newThreadIntent.setAction(ACTION_SHORTCUT_NEW_THREAD);
            newThreadIntent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);

            Intent settingsIntent = new Intent(this, getClass());
            settingsIntent.setAction(ACTION_SHORTCUT_SETTINGS);
            settingsIntent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);

            android.content.pm.ShortcutInfo newThread = new android.content.pm.ShortcutInfo.Builder(this, "new_thread")
                    .setShortLabel("New Thread")
                    .setLongLabel("Start a new thread")
                    .setIntent(newThreadIntent)
                    .build();
            android.content.pm.ShortcutInfo settings = new android.content.pm.ShortcutInfo.Builder(this, "settings")
                    .setShortLabel("Settings")
                    .setLongLabel("Open Settings")
                    .setIntent(settingsIntent)
                    .build();
            sm.setDynamicShortcuts(java.util.Arrays.asList(newThread, settings));
        } catch (Throwable t) {
            Log.w(TAG, "failed registering dynamic shortcuts: " + t.getMessage());
        }
    }

    private void handleShortcutIntent(Intent intent) {
        if (intent == null) {
            return;
        }
        String action = intent.getAction();
        if (!ACTION_SHORTCUT_NEW_THREAD.equals(action) && !ACTION_SHORTCUT_SETTINGS.equals(action)) {
            return;
        }
        intent.setAction(Intent.ACTION_MAIN);
        pendingShortcutAction = action;
        if (uiReady) {
            flushPendingShortcutAction();
        }
    }

    private void flushPendingShortcutAction() {
        if (pendingShortcutAction == null) {
            return;
        }
        WebView wv = webViewHost != null ? webViewHost.getWebView() : null;
        if (wv == null) {
            return;
        }
        String action = pendingShortcutAction;
        pendingShortcutAction = null;
        if (ACTION_SHORTCUT_NEW_THREAD.equals(action)) {
            wv.evaluateJavascript(
                    "(function(){window.history.pushState({},'','/');window.dispatchEvent(new PopStateEvent('popstate'));})();",
                    null);
        } else if (ACTION_SHORTCUT_SETTINGS.equals(action)) {
            wv.evaluateJavascript(
                    "(function(){var b=document.querySelector('a[href*=\"settings\" i],button[aria-label*=\"settings\" i]');if(b){b.click();}else{window.history.pushState({},'','/settings');window.dispatchEvent(new PopStateEvent('popstate'));}})();",
                    null);
        }
    }

    private void handleSharedIntent(Intent intent) {
        if (intent == null) {
            return;
        }
        String payloadJson = intent.getStringExtra(EXTRA_SHARED_PAYLOAD_JSON);
        if (payloadJson == null || payloadJson.isEmpty()) {
            return;
        }
        intent.removeExtra(EXTRA_SHARED_PAYLOAD_JSON);
        pendingSharedPayloads.add(payloadJson);
        if (uiReady) {
            flushPendingSharedPayloads();
        }
    }

    private void flushPendingSharedPayloads() {
        if (pendingSharedPayloads.isEmpty()) {
            return;
        }
        WebView wv = webViewHost != null ? webViewHost.getWebView() : null;
        if (wv == null) {
            return;
        }
        List<String> batch = new ArrayList<>(pendingSharedPayloads);
        pendingSharedPayloads.clear();
        for (String payloadJson : batch) {
            deliverSharedPayloadToJs(wv, payloadJson);
        }
    }

    private void deliverSharedPayloadToJs(WebView webView, String payloadJson) {
        String quoted = JSONObject.quote(payloadJson)
                .replace("\u2028", "\\u2028")
                .replace("\u2029", "\\u2029");
        String js = "(function(raw){try{var p=JSON.parse(raw);"
                + "if(typeof window.__agDeliverSharedPayload==='function'){"
                + "window.__agDeliverSharedPayload(p);"
                + "}else{window.__AG_PENDING_SHARED_PAYLOAD__=p;}"
                + "}catch(e){console.error('share payload delivery failed',e);}})("
                + quoted + ");";
        webView.evaluateJavascript(js, null);
    }

    private void dispatchExtraKeyToJs(String key, boolean ctrlActive, boolean altActive) {
        WebView wv = webViewHost != null ? webViewHost.getWebView() : null;
        if (wv == null) {
            return;
        }
        String js = "window.__agExtraKey && window.__agExtraKey("
                + JSONObject.quote(key) + ", " + (ctrlActive ? "true" : "false")
                + ", " + (altActive ? "true" : "false") + ");";
        wv.evaluateJavascript(js, null);
    }

    private void notifyExtraKeysVisibilityChanged(boolean visible) {
        WebView wv = webViewHost != null ? webViewHost.getWebView() : null;
        if (wv == null) {
            return;
        }
        wv.evaluateJavascript(
                "window.__agExtraKeysVisibilityChanged && window.__agExtraKeysVisibilityChanged("
                        + (visible ? "true" : "false") + ");", null);
    }

    public boolean startVoiceDictation() {
        return voiceDictation != null && voiceDictation.start();
    }

    public boolean stopVoiceDictation() {
        return voiceDictation != null && voiceDictation.stop();
    }

    public boolean isVoiceDictating() {
        return voiceDictation != null && voiceDictation.isListening();
    }

    private void deliverVoiceTextToJs(String text, boolean isFinal) {
        WebView wv = webViewHost != null ? webViewHost.getWebView() : null;
        if (wv == null || text == null) {
            return;
        }
        String quoted = JSONObject.quote(text)
                .replace("\u2028", "\\u2028")
                .replace("\u2029", "\\u2029");
        String js = "window.__agDeliverVoiceText && window.__agDeliverVoiceText("
                + quoted + ", " + (isFinal ? "true" : "false") + ");";
        wv.evaluateJavascript(js, null);
    }

    private void notifyVoiceDictationStateChanged(boolean listening, String error) {
        WebView wv = webViewHost != null ? webViewHost.getWebView() : null;
        if (wv == null) {
            return;
        }
        String errArg = error != null ? JSONObject.quote(error) : "null";
        String js = "window.__agVoiceDictationStateChanged && window.__agVoiceDictationStateChanged({listening:"
                + (listening ? "true" : "false") + ",error:" + errArg + "});";
        wv.evaluateJavascript(js, null);
    }

    public void notifyVoiceServiceStateChanged(final boolean active, final boolean muted) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                WebView wv = webViewHost != null ? webViewHost.getWebView() : null;
                if (wv == null) {
                    return;
                }
                String js = "window.__agVoiceServiceStateChanged && window.__agVoiceServiceStateChanged({active:"
                        + (active ? "true" : "false") + ",muted:" + (muted ? "true" : "false") + "});";
                wv.evaluateJavascript(js, null);
            }
        });
    }

    @Override
    public void requestRecordAudioPermission() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            if (checkSelfPermission(android.Manifest.permission.RECORD_AUDIO)
                    == PackageManager.PERMISSION_GRANTED) {
                if (webViewHost != null) {
                    webViewHost.onRecordAudioPermissionResult(true);
                }
                return;
            }
            requestPermissions(new String[]{android.Manifest.permission.RECORD_AUDIO}, REQUEST_RECORD_AUDIO);
        } else if (webViewHost != null) {
            webViewHost.onRecordAudioPermissionResult(true);
        }
    }

    public boolean isDesktopMode() {
        return webViewHost != null ? webViewHost.isDesktopMode() : DesktopModePrefs.isDesktopMode(this);
    }

    public void setDesktopMode(boolean enabled) {
        if (webViewHost != null) {
            webViewHost.setDesktopMode(enabled);
        } else {
            DesktopModePrefs.setDesktopMode(this, enabled);
        }
    }

    @Override
    protected void onDestroy() {
        activityResumed = false;
        uiReady = false;
        dismissLocalPreview();
        if (voiceDictation != null) {
            voiceDictation.destroy();
            voiceDictation = null;
        }
        if (activeActivity == this) {
            VoiceForegroundService.setStateListener(null);
            activeActivity = null;
            com.agy.ui.download.FileDownloader.clearPendingTask();
        }
        voiceServiceStateListener = null;
        AppLifecycle.destroy(handler);
        if (androidBridge != null) {
            androidBridge.setActivity(null);
        }
        if (rootLayout != null) {
            rootLayout.removeAllViews();
        }
        if (webViewHost != null) {
            webViewHost.cancelPendingPermissions();
            WebView wv = webViewHost.getWebView();
            if (wv != null) {
                try {
                    wv.stopLoading();
                    wv.setWebChromeClient(null);
                    wv.setWebViewClient(null);
                    wv.setDownloadListener(null);
                    wv.destroy();
                } catch (Exception e) {
                    Log.w(TAG, "error destroying webView", e);
                }
            }
        }
        super.onDestroy();
    }

    @Override
    public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        AppLifecycle.trimMemory(level, handler, webViewHost);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleShortcutIntent(intent);
        handleSharedIntent(intent);
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        refreshTheme();
    }

    @Override
    protected void onPause() {
        activityResumed = false;
        handler.removeCallbacks(pollServer);
        if (webViewHost != null) {
            AppLifecycle.pause(webViewHost.getWebView());
        }
        super.onPause();
    }

    @Override
    protected void onStop() {
        super.onStop();
    }

    @Override
    protected void onResume() {
        super.onResume();
        activityResumed = true;
        activeActivity = this;
        if (webViewHost != null) {
            AppLifecycle.resume(webViewHost.getWebView());
        }
        refreshTheme();
        handler.removeCallbacks(pollServer);
        handler.post(pollServer);
    }

    private void refreshTheme() {
        ThemeRefresher.refresh(this, themeManager, rootLayout, splash, webViewHost);
        if (extraKeysBar != null && themeManager != null) {
            extraKeysBar.applyTheme(themeManager.isDark());
        }
        if (webViewHost != null && webViewHost.getWebView() != null) {
            String resolved = themeManager != null ? themeManager.getTheme() : "light";
            webViewHost.getWebView().evaluateJavascript(
                    "window.__AG_RESOLVED_THEME__='" + resolved + "'; window.__agOnSystemThemeChanged && window.__agOnSystemThemeChanged();", null);
        }
    }

    @Override
    public void onBackPressed() {
        final WebView wv = webViewHost != null ? webViewHost.getWebView() : null;
        if (wv == null) {
            handleExitBackPress();
            return;
        }
        wv.evaluateJavascript(
                "(function(){return window.__t3HandleBack ? window.__t3HandleBack() : false;})()",
                value -> {
                    if (isFinishing() || isDestroyed()) {
                        return;
                    }
                    if ("true".equals(value)) {
                        lastBackPressMs = 0L;
                        return;
                    }
                    if (BackNavigator.handle(wv)) {
                        lastBackPressMs = 0L;
                        return;
                    }
                    handleExitBackPress();
                });
    }

    private void handleExitBackPress() {
        long now = System.currentTimeMillis();
        if (now - lastBackPressMs < BACK_EXIT_WINDOW_MS) {
            lastBackPressMs = 0L;
            if (!moveTaskToBack(true)) {
                super.onBackPressed();
            }
            return;
        }
        lastBackPressMs = now;
        Toast.makeText(this, "Press back again to exit", Toast.LENGTH_SHORT).show();
    }


    @Override
    public boolean onShowFileChooser(WebView webView, ValueCallback<Uri[]> callback,
                                      WebChromeClient.FileChooserParams fileChooserParams) {
        if (filePathCallback != null) {
            filePathCallback.onReceiveValue(null);
            filePathCallback = null;
        }
        this.filePathCallback = callback;

        Intent chooserIntent = null;

        // 1. Try standard intent built by Chromium WebChromeClient
        if (fileChooserParams != null) {
            try {
                Intent defaultIntent = fileChooserParams.createIntent();
                if (defaultIntent != null) {
                    chooserIntent = Intent.createChooser(defaultIntent, "Select Media / Files");
                }
            } catch (Throwable t) {
                Log.w(TAG, "fileChooserParams.createIntent failed: " + t.getMessage());
            }
        }

        // 2. Fallback to universal ACTION_GET_CONTENT chooser (supports Gallery, Photos, Files)
        if (chooserIntent == null) {
            Intent contentIntent = new Intent(Intent.ACTION_GET_CONTENT);
            contentIntent.addCategory(Intent.CATEGORY_OPENABLE);
            contentIntent.setType("*/*");
            if (fileChooserParams != null) {
                String[] acceptTypes = fileChooserParams.getAcceptTypes();
                if (acceptTypes != null && acceptTypes.length > 0) {
                    List<String> validMimes = new ArrayList<>();
                    for (String type : acceptTypes) {
                        if (type != null && type.contains("/")) {
                            validMimes.add(type.trim());
                        }
                    }
                    if (!validMimes.isEmpty()) {
                        contentIntent.putExtra(Intent.EXTRA_MIME_TYPES, validMimes.toArray(new String[0]));
                    }
                }
                if (fileChooserParams.getMode() == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE) {
                    contentIntent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                }
            }
            chooserIntent = Intent.createChooser(contentIntent, "Select Media / Files");
        }

        try {
            startActivityForResult(chooserIntent, REQUEST_FILE_CHOOSER);
            return true;
        } catch (Throwable e) {
            Log.w(TAG, "Chooser failed, fallback to plain GET_CONTENT: " + e.getMessage());
            try {
                Intent fallback = new Intent(Intent.ACTION_GET_CONTENT);
                fallback.addCategory(Intent.CATEGORY_OPENABLE);
                fallback.setType("*/*");
                if (fileChooserParams != null
                        && fileChooserParams.getMode() == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE) {
                    fallback.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                }
                startActivityForResult(fallback, REQUEST_FILE_CHOOSER);
                return true;
            } catch (Throwable ex) {
                Log.e(TAG, "Cannot launch file chooser: " + ex.getMessage());
                if (filePathCallback != null) {
                    filePathCallback.onReceiveValue(null);
                    filePathCallback = null;
                }
                return false;
            }
        }
    }

    public static final int REQUEST_DIR_CHOOSER = 2002;

    public void launchDirectoryPicker() {
        try {
            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION
                    | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
            startActivityForResult(intent, REQUEST_DIR_CHOOSER);
        } catch (Throwable t) {
            Log.w(TAG, "Cannot launch directory picker: " + t.getMessage());
            if (webViewHost != null && webViewHost.getWebView() != null) {
                webViewHost.getWebView().evaluateJavascript("window.__onDirectoryPicked && window.__onDirectoryPicked(null);", null);
            }
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (voiceDictation != null && voiceDictation.handleActivityResult(requestCode, resultCode, data)) {
            return;
        }
        if (requestCode == REQUEST_DIR_CHOOSER) {
            String realPath = null;
            if (resultCode == RESULT_OK && data != null && data.getData() != null) {
                Uri treeUri = data.getData();
                try {
                    grantUriPermission(getPackageName(), treeUri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
                } catch (Throwable ignored) {}
                try {
                    getContentResolver().takePersistableUriPermission(treeUri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
                } catch (Throwable ignored) {}
                realPath = com.agy.util.DocumentsContractHelper.resolveTreeUriToPath(this, treeUri);
            }
            if (webViewHost != null && webViewHost.getWebView() != null) {
                final String path = realPath;
                webViewHost.getWebView().post(new Runnable() {
                    @Override
                    public void run() {
                        String jsArg = path != null ? org.json.JSONObject.quote(path) : "null";
                        webViewHost.getWebView().evaluateJavascript(
                                "window.__onDirectoryPicked && window.__onDirectoryPicked(" + jsArg + ");", null);
                    }
                });
            }
            return;
        }
        if (requestCode == REQUEST_FILE_CHOOSER) {
            if (filePathCallback != null) {
                Uri[] results = null;
                try {
                    results = WebChromeClient.FileChooserParams.parseResult(resultCode, data);
                } catch (Throwable t) {
                    Log.w(TAG, "parseResult error: " + t.getMessage());
                }
                if (results == null && resultCode == RESULT_OK && data != null) {
                    ClipData clipData = data.getClipData();
                    if (clipData != null && clipData.getItemCount() > 0) {
                        results = new Uri[clipData.getItemCount()];
                        for (int i = 0; i < clipData.getItemCount(); i++) {
                            results[i] = clipData.getItemAt(i).getUri();
                        }
                    } else if (data.getData() != null) {
                        results = new Uri[]{data.getData()};
                    } else if (data.getDataString() != null) {
                        results = new Uri[]{Uri.parse(data.getDataString())};
                    }
                }
                if (results != null) {
                    for (Uri uri : results) {
                        if (uri != null) {
                            try {
                                grantUriPermission(getPackageName(), uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
                            } catch (Throwable ignored) {}
                            try {
                                getContentResolver().takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
                            } catch (Throwable ignored) {}
                        }
                    }
                }
                filePathCallback.onReceiveValue(results);
                filePathCallback = null;
            }
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQUEST_RECORD_AUDIO) {
            boolean granted = grantResults != null && grantResults.length > 0
                    && grantResults[0] == PackageManager.PERMISSION_GRANTED;
            if (webViewHost != null) {
                webViewHost.onRecordAudioPermissionResult(granted);
            }
            return;
        }
        if (requestCode == VoiceDictationController.REQUEST_RECORD_AUDIO_DICTATION) {
            boolean granted = grantResults != null && grantResults.length > 0
                    && grantResults[0] == PackageManager.PERMISSION_GRANTED;
            if (voiceDictation != null) {
                voiceDictation.onRecordAudioPermissionResult(granted);
            }
            return;
        }
        if (requestCode == com.agy.ui.download.FileDownloader.REQUEST_STORAGE_DOWNLOAD) {
            WebView wv = (webViewHost != null) ? webViewHost.getWebView() : null;
            com.agy.ui.download.FileDownloader.onPermissionResult(this, wv, requestCode, grantResults);
        }
    }
}
