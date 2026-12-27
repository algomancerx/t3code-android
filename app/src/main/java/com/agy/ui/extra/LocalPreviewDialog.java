package com.agy.ui.extra;

import android.app.Activity;
import android.app.Dialog;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.DialogInterface;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.ClipDrawable;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.LayerDrawable;
import android.graphics.drawable.StateListDrawable;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Build;
import android.text.TextUtils;
import android.util.Log;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.SslErrorHandler;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import com.agy.util.SensitiveDataRedactor;

/**
 * Isolated native Android dialog hosting a bridge-free WebView for loopback
 * localhost/127.0.0.1 live previews. Never exposes AndroidBridge or file:// access.
 */
public final class LocalPreviewDialog extends Dialog {

    private static final String TAG = "LocalPreviewDialog";

    private final WebView previewWebView;
    private final TextView urlView;
    private final ProgressBar progressBar;
    private boolean destroyed = false;

    public LocalPreviewDialog(Activity activity, String initialUrl, boolean darkTheme) {
        super(activity, android.R.style.Theme_DeviceDefault_NoActionBar);
        requestWindowFeature(Window.FEATURE_NO_TITLE);

        int bgColor = darkTheme ? 0xFF101010 : 0xFFFFFFFF;
        int barBg = darkTheme ? 0xFF16161A : 0xFFF4F4F5;
        int pillBg = darkTheme ? 0xFF222228 : 0xFFE4E4E7;
        int pillPressedBg = darkTheme ? 0xFF2E2E36 : 0xFFD4D4D8;
        int dividerColor = darkTheme ? 0xFF26262C : 0xFFE4E4E7;
        int textColor = darkTheme ? 0xFFF4F4F5 : 0xFF18181B;
        int subTextColor = darkTheme ? 0xFFA1A1AA : 0xFF52525B;
        int btnBg = Color.TRANSPARENT;
        int btnPressedBg = darkTheme ? 0xFF2A2A32 : 0xFFE4E4E7;
        int dotColor = darkTheme ? 0xFF34D399 : 0xFF059669;

        LinearLayout root = new LinearLayout(activity);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(bgColor);

        // Toolbar (pill URL browser bar)
        LinearLayout toolbar = new LinearLayout(activity);
        toolbar.setOrientation(LinearLayout.HORIZONTAL);
        toolbar.setGravity(Gravity.CENTER_VERTICAL);
        toolbar.setBackgroundColor(barBg);
        toolbar.setPadding(dp(activity, 8), dp(activity, 4), dp(activity, 8), dp(activity, 4));
        root.addView(toolbar, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        TextView backBtn = makeToolbarButton(activity, "\u2190", btnBg, btnPressedBg, textColor);
        backBtn.setContentDescription("Back");
        toolbar.addView(backBtn, toolbarBtnParams(activity, 0, 4));

        // Rounded URL pill container
        LinearLayout urlPill = new LinearLayout(activity);
        urlPill.setOrientation(LinearLayout.HORIZONTAL);
        urlPill.setGravity(Gravity.CENTER_VERTICAL);
        urlPill.setPadding(dp(activity, 12), 0, dp(activity, 12), 0);
        urlPill.setMinimumHeight(dp(activity, 40));
        urlPill.setClickable(true);
        urlPill.setBackground(makeRoundedSelector(pillBg, pillPressedBg, dp(activity, 12)));
        urlPill.setContentDescription("Tap to copy URL");

        View statusDot = new View(activity);
        GradientDrawable dotShape = new GradientDrawable();
        dotShape.setShape(GradientDrawable.OVAL);
        dotShape.setColor(dotColor);
        statusDot.setBackground(dotShape);
        LinearLayout.LayoutParams dotParams = new LinearLayout.LayoutParams(dp(activity, 8), dp(activity, 8));
        dotParams.rightMargin = dp(activity, 8);
        urlPill.addView(statusDot, dotParams);

        urlView = new TextView(activity);
        urlView.setText(initialUrl);
        urlView.setSingleLine(true);
        urlView.setEllipsize(TextUtils.TruncateAt.END);
        urlView.setTextColor(subTextColor);
        urlView.setTypeface(Typeface.MONOSPACE);
        urlView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        urlView.setGravity(Gravity.CENTER_VERTICAL);
        urlPill.addView(urlView, new LinearLayout.LayoutParams(
                0, ViewGroup.LayoutParams.WRAP_CONTENT, 1.0f));

        View.OnClickListener copyUrlListener = new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                CharSequence current = urlView.getText();
                if (current == null || current.length() == 0) {
                    return;
                }
                ClipboardManager cm = (ClipboardManager) activity.getSystemService(Context.CLIPBOARD_SERVICE);
                if (cm != null) {
                    cm.setPrimaryClip(ClipData.newPlainText("Preview URL", current));
                    Toast.makeText(activity, "URL copied", Toast.LENGTH_SHORT).show();
                }
            }
        };
        urlPill.setOnClickListener(copyUrlListener);
        urlView.setOnClickListener(copyUrlListener);

        LinearLayout.LayoutParams pillParams = new LinearLayout.LayoutParams(
                0, dp(activity, 40), 1.0f);
        pillParams.leftMargin = dp(activity, 4);
        pillParams.rightMargin = dp(activity, 4);
        toolbar.addView(urlPill, pillParams);

        TextView reloadBtn = makeToolbarButton(activity, "\u21BB", btnBg, btnPressedBg, textColor);
        reloadBtn.setContentDescription("Reload");
        toolbar.addView(reloadBtn, toolbarBtnParams(activity, 0, 0));

        TextView openBtn = makeToolbarButton(activity, "\u2197", btnBg, btnPressedBg, textColor);
        openBtn.setContentDescription("Open in browser");
        toolbar.addView(openBtn, toolbarBtnParams(activity, 0, 0));

        TextView closeBtn = makeToolbarButton(activity, "\u2715", btnBg, btnPressedBg, textColor);
        closeBtn.setContentDescription("Close preview");
        toolbar.addView(closeBtn, toolbarBtnParams(activity, 0, 0));

        // Slim 2dp accent progress bar
        progressBar = new ProgressBar(activity, null, android.R.attr.progressBarStyleHorizontal);
        progressBar.setMax(100);
        progressBar.setIndeterminate(false);
        LayerDrawable progressLayers = new LayerDrawable(new android.graphics.drawable.Drawable[]{
                new ColorDrawable(Color.TRANSPARENT),
                new ClipDrawable(new ColorDrawable(0xFF2563EB), Gravity.LEFT, ClipDrawable.HORIZONTAL)
        });
        progressLayers.setId(0, android.R.id.background);
        progressLayers.setId(1, android.R.id.progress);
        progressBar.setProgressDrawable(progressLayers);
        progressBar.setVisibility(View.GONE);
        root.addView(progressBar, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(activity, 2)));

        View divider = new View(activity);
        divider.setBackgroundColor(dividerColor);
        root.addView(divider, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(activity, 1)));

        // Isolated WebView (strictly NO addJavascriptInterface)
        previewWebView = new WebView(activity);
        previewWebView.setBackgroundColor(bgColor);
        configureIsolatedSettings(previewWebView);
        previewWebView.setWebViewClient(new LoopbackOnlyWebViewClient());
        previewWebView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView view, int newProgress) {
                if (newProgress >= 100) {
                    progressBar.setVisibility(View.GONE);
                } else {
                    progressBar.setVisibility(View.VISIBLE);
                    progressBar.setProgress(newProgress);
                }
            }
        });
        root.addView(previewWebView, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0, 1.0f));

        backBtn.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                if (previewWebView.canGoBack()) {
                    previewWebView.goBack();
                } else {
                    dismiss();
                }
            }
        });
        reloadBtn.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                previewWebView.reload();
            }
        });
        openBtn.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                CharSequence current = urlView.getText();
                if (current == null || current.length() == 0) {
                    return;
                }
                try {
                    Intent viewIntent = new Intent(Intent.ACTION_VIEW, Uri.parse(current.toString()));
                    activity.startActivity(viewIntent);
                } catch (Exception e) {
                    Toast.makeText(activity, "No browser available", Toast.LENGTH_SHORT).show();
                }
            }
        });
        closeBtn.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                dismiss();
            }
        });

        setContentView(root, new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        Window window = getWindow();
        if (window != null) {
            window.setLayout(WindowManager.LayoutParams.MATCH_PARENT,
                    WindowManager.LayoutParams.MATCH_PARENT);
            window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
            window.setStatusBarColor(barBg);
            window.setNavigationBarColor(bgColor);
        }

        setOnKeyListener(new OnKeyListener() {
            @Override
            public boolean onKey(DialogInterface dialog, int keyCode, KeyEvent event) {
                if (keyCode == KeyEvent.KEYCODE_BACK && event.getAction() == KeyEvent.ACTION_UP) {
                    if (previewWebView.canGoBack()) {
                        previewWebView.goBack();
                        return true;
                    }
                }
                return false;
            }
        });

        setOnDismissListener(new OnDismissListener() {
            @Override
            public void onDismiss(DialogInterface dialog) {
                destroyWebView();
            }
        });

        if (isAllowedLoopbackUrl(initialUrl)) {
            previewWebView.loadUrl(initialUrl.trim());
        }
    }

    private static void configureIsolatedSettings(WebView webView) {
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setSupportZoom(true);
        settings.setBuiltInZoomControls(true);
        settings.setDisplayZoomControls(false);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setSupportMultipleWindows(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            settings.setSafeBrowsingEnabled(true);
        }
    }

    public static boolean isAllowedLoopbackUrl(String rawUrl) {
        if (rawUrl == null) {
            return false;
        }
        String trimmed = rawUrl.trim();
        if (trimmed.isEmpty()) {
            return false;
        }
        try {
            Uri uri = Uri.parse(trimmed);
            return isAllowedLoopbackUri(uri);
        } catch (Exception ignored) {
            return false;
        }
    }

    public static boolean isAllowedLoopbackUri(Uri uri) {
        if (uri == null || uri.getUserInfo() != null) {
            return false;
        }
        String scheme = uri.getScheme();
        if (!"http".equalsIgnoreCase(scheme) && !"https".equalsIgnoreCase(scheme)) {
            return false;
        }
        String host = uri.getHost();
        return "127.0.0.1".equals(host) || "localhost".equalsIgnoreCase(host);
    }

    private void destroyWebView() {
        if (destroyed) {
            return;
        }
        destroyed = true;
        try {
            previewWebView.stopLoading();
            previewWebView.setWebChromeClient(null);
            previewWebView.setWebViewClient(null);
            ViewGroup parent = (ViewGroup) previewWebView.getParent();
            if (parent != null) {
                parent.removeView(previewWebView);
            }
            previewWebView.destroy();
        } catch (Exception e) {
            Log.w(TAG, "error destroying preview WebView", e);
        }
    }

    private final class LoopbackOnlyWebViewClient extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            if (request == null || request.getUrl() == null) {
                return true;
            }
            Uri uri = request.getUrl();
            if ("about".equalsIgnoreCase(uri.getScheme())) {
                return false;
            }
            if (!isAllowedLoopbackUri(uri)) {
                Log.w(TAG, "blocked non-loopback navigation in LocalPreviewDialog: "
                        + SensitiveDataRedactor.safeUrl(uri.toString()));
                return true;
            }
            return false;
        }

        @Override
        @SuppressWarnings("deprecation")
        public boolean shouldOverrideUrlLoading(WebView view, String url) {
            if (url == null || "about:blank".equals(url)) {
                return false;
            }
            if (!isAllowedLoopbackUrl(url)) {
                Log.w(TAG, "blocked non-loopback navigation in LocalPreviewDialog: "
                        + SensitiveDataRedactor.safeUrl(url));
                return true;
            }
            return false;
        }

        @Override
        public void onPageStarted(WebView view, String url, Bitmap favicon) {
            if (url != null && !"about:blank".equals(url) && !isAllowedLoopbackUrl(url)) {
                view.stopLoading();
                return;
            }
            if (url != null) {
                urlView.setText(url);
            }
        }

        @Override
        public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
            handler.cancel();
        }
    }

    private static StateListDrawable makeRoundedSelector(int normalColor, int pressedColor, float radius) {
        GradientDrawable normal = new GradientDrawable();
        normal.setShape(GradientDrawable.RECTANGLE);
        normal.setCornerRadius(radius);
        normal.setColor(normalColor);
        GradientDrawable pressed = new GradientDrawable();
        pressed.setShape(GradientDrawable.RECTANGLE);
        pressed.setCornerRadius(radius);
        pressed.setColor(pressedColor);
        StateListDrawable states = new StateListDrawable();
        states.addState(new int[]{android.R.attr.state_pressed}, pressed);
        states.addState(new int[]{}, normal);
        return states;
    }

    private static TextView makeToolbarButton(Activity activity, String label,
                                              int bgColor, int pressedBgColor, int textColor) {
        TextView tv = new TextView(activity);
        tv.setText(label);
        tv.setTextColor(textColor);
        tv.setGravity(Gravity.CENTER);
        tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        tv.setTypeface(Typeface.DEFAULT_BOLD);
        tv.setClickable(true);
        tv.setBackground(makeRoundedSelector(bgColor, pressedBgColor, dp(activity, 8)));
        return tv;
    }

    private static LinearLayout.LayoutParams toolbarBtnParams(Activity activity, int leftDp, int rightDp) {
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                dp(activity, 44), dp(activity, 44));
        lp.leftMargin = dp(activity, leftDp);
        lp.rightMargin = dp(activity, rightDp);
        return lp;
    }

    private static int dp(Activity activity, int value) {
        return Math.round(TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, value, activity.getResources().getDisplayMetrics()));
    }
}
