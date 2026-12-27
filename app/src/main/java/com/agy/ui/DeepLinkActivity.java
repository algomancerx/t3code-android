package com.agy.ui;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Dedicated exported trampoline for `t3code://open?prompt=<text>` deep links.
 * Scoped strictly to host="open" so OAuth browser callbacks are never intercepted.
 */
public final class DeepLinkActivity extends Activity {

    private static final String TAG = "DeepLinkActivity";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        handleDeepLink(getIntent());
        finish();
    }

    private void handleDeepLink(Intent intent) {
        if (intent == null || !Intent.ACTION_VIEW.equals(intent.getAction())) {
            return;
        }
        Uri data = intent.getData();
        if (data == null || !"open".equalsIgnoreCase(data.getHost())) {
            return;
        }

        String prompt = data.getQueryParameter("prompt");
        if (prompt == null || prompt.trim().isEmpty()) {
            prompt = data.getQueryParameter("text");
        }
        if (prompt == null || prompt.trim().isEmpty()) {
            forwardToHost(null);
            return;
        }

        String payloadJson = null;
        try {
            JSONObject payload = new JSONObject();
            payload.put("text", prompt.trim());
            payload.put("subject", "");
            payload.put("files", new JSONArray());
            payloadJson = payload.toString();
        } catch (Exception e) {
            Log.w(TAG, "failed to encode deep-link prompt payload", e);
        }
        forwardToHost(payloadJson);
    }

    private void forwardToHost(String payloadJson) {
        Class<?> targetClass = resolveHostActivityClass();
        Intent launch = new Intent(this, targetClass);
        launch.setAction(Intent.ACTION_MAIN);
        if (payloadJson != null && !payloadJson.isEmpty()) {
            launch.putExtra(MainActivity.EXTRA_SHARED_PAYLOAD_JSON, payloadJson);
        }
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK
                | Intent.FLAG_ACTIVITY_SINGLE_TOP
                | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        try {
            startActivity(launch);
        } catch (Exception e) {
            Log.w(TAG, "failed launching " + targetClass.getName() + ", falling back to MainActivity", e);
            try {
                Intent fallback = new Intent(this, MainActivity.class);
                if (payloadJson != null && !payloadJson.isEmpty()) {
                    fallback.putExtra(MainActivity.EXTRA_SHARED_PAYLOAD_JSON, payloadJson);
                }
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK
                        | Intent.FLAG_ACTIVITY_SINGLE_TOP
                        | Intent.FLAG_ACTIVITY_CLEAR_TOP);
                startActivity(fallback);
            } catch (Exception ex) {
                Log.e(TAG, "failed launching MainActivity fallback", ex);
            }
        }
    }

    private Class<?> resolveHostActivityClass() {
        return MainActivity.class;
    }
}
