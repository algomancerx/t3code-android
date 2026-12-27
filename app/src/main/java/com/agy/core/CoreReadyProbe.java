package com.agy.core;

import android.content.Context;

import com.agy.util.CoreUrl;
import com.agy.util.ProcessUtils;

import java.net.HttpURLConnection;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.URL;

/** One-shot HTTP probe of the embedded T3 Code loopback origin. */
public final class CoreReadyProbe {

    public static final long READY_TIMEOUT_MS = 120000;
    /** Re-probe gap while the core boots. */
    private static final long RETRY_SLEEP_MS = 60;

    private CoreReadyProbe() {
    }

    public static boolean probeOnce(Context context, int port) {
        HttpURLConnection connection = null;
        try {
            if (context == null) {
                return false;
            }
            try (Socket socket = new Socket()) {
                socket.connect(new InetSocketAddress("127.0.0.1", port), 100);
            } catch (Exception notListening) {
                ProcessUtils.sleep(RETRY_SLEEP_MS);
                return false;
            }
            URL url = new URL(CoreUrl.startUrl(port));
            connection = (HttpURLConnection) url.openConnection();
            connection.setConnectTimeout(800);
            connection.setReadTimeout(800);
            connection.setUseCaches(false);
            connection.setInstanceFollowRedirects(false);
            connection.setRequestMethod("GET");
            connection.connect();

            int responseCode = connection.getResponseCode();
            if (responseCode >= 200 && responseCode < 400) {
                return true;
            }
            ProcessUtils.sleep(RETRY_SLEEP_MS);
            return false;
        } catch (Exception notReady) {
            ProcessUtils.sleep(RETRY_SLEEP_MS);
            return false;
        } finally {
            if (connection != null) {
                connection.disconnect();
            }
        }
    }
}
