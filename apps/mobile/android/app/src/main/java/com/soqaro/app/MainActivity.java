package com.soqaro.app;

import android.Manifest;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;
import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

public class MainActivity extends BridgeActivity {
    private static final int REQUEST_NOTIFICATION_PERMISSION = 1001;
    private static final String BILIBILI_REFERER = "https://www.bilibili.com/";
    private static final String DESKTOP_UA =
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

    private float lastTopDp = 0f;
    private float lastBottomDp = 0f;
    private float lastImeDp = 0f;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        boolean cacheCleared = WebViewCacheCleaner.clearIfInstallChanged(this);
        registerPlugin(DesktopLyricsPlugin.class);
        registerPlugin(SystemNotificationPlugin.class);
        registerPlugin(SystemMediaControlsPlugin.class);
        registerPlugin(AppUpdaterPlugin.class);
        registerPlugin(LanDiscoveryPlugin.class);
        super.onCreate(savedInstanceState);

        // Edge-to-edge support for modern Android (API 30-35+)
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);

        // Proactively request notification permission on Android 13+ (API 33+)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                ActivityCompat.requestPermissions(
                    this,
                    new String[]{Manifest.permission.POST_NOTIFICATIONS},
                    REQUEST_NOTIFICATION_PERMISSION
                );
            }
        }

        // Configure WebView for background media, keepalive, font scaling, and
        // direct upstream Bilibili CDN playback (adds Referer over phone's own 5G/Wi-Fi).
        if (bridge != null && bridge.getWebView() != null) {
            if (cacheCleared) {
                bridge.getWebView().clearCache(true);
            }
            WebSettings settings = bridge.getWebView().getSettings();
            settings.setMediaPlaybackRequiresUserGesture(false);
            settings.setTextZoom(100);
            String currentUa = settings.getUserAgentString();
            if (currentUa != null && !currentUa.contains("SoqaroLiteNative/")) {
                settings.setUserAgentString(currentUa + " SoqaroLiteNative/3.0");
            }
            bridge.setWebViewClient(new BridgeWebViewClient(bridge) {
                @Override
                public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                    Uri uri = request != null ? request.getUrl() : null;
                    if (uri != null && isBilibiliMediaHost(uri.getHost())) {
                        WebResourceResponse proxied = fetchUpstreamMediaDirect(request);
                        if (proxied != null) {
                            return proxied;
                        }
                    }
                    return super.shouldInterceptRequest(view, request);
                }
            });
        }

        setupWindowInsets();
    }

    private static boolean isBilibiliMediaHost(String host) {
        if (host == null) return false;
        String lower = host.toLowerCase(Locale.ROOT);
        return lower.endsWith(".bilivideo.com")
            || lower.endsWith(".bilivideo.cn")
            || lower.endsWith(".biliapi.net")
            || lower.equals("upos-hz-mirrorakam.akamaized.net")
            || lower.endsWith(".akamaized.net")
            || lower.contains("bilivideo");
    }

    private static WebResourceResponse fetchUpstreamMediaDirect(WebResourceRequest request) {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(request.getUrl().toString());
            String method = request.getMethod() != null ? request.getMethod() : "GET";
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod(method);
            conn.setConnectTimeout(10_000);
            conn.setReadTimeout(20_000);
            conn.setInstanceFollowRedirects(true);
            conn.setRequestProperty("Referer", BILIBILI_REFERER);
            conn.setRequestProperty("Origin", "https://www.bilibili.com");
            conn.setRequestProperty("User-Agent", DESKTOP_UA);
            conn.setRequestProperty("Accept-Encoding", "identity");

            Map<String, String> reqHeaders = request.getRequestHeaders();
            if (reqHeaders != null) {
                for (Map.Entry<String, String> entry : reqHeaders.entrySet()) {
                    String key = entry.getKey();
                    if (
                        key != null && (
                            key.equalsIgnoreCase("Range") ||
                            key.equalsIgnoreCase("If-Range") ||
                            key.equalsIgnoreCase("Accept")
                        )
                    ) {
                        conn.setRequestProperty(key, entry.getValue());
                    }
                }
            }

            int status = conn.getResponseCode();
            String reason = conn.getResponseMessage();
            if (reason == null || reason.isEmpty()) {
                reason = status == 206 ? "Partial Content" : "OK";
            }
            InputStream stream;
            if ("HEAD".equalsIgnoreCase(method)) {
                stream = new ByteArrayInputStream(new byte[0]);
            } else {
                stream = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
                if (stream == null) {
                    return null;
                }
            }

            String rawContentType = conn.getContentType();
            String mimeType = "audio/mp4";
            if (rawContentType != null && !rawContentType.isEmpty()) {
                String candidate = rawContentType.split(";")[0].trim();
                if (!candidate.isEmpty() && !"application/octet-stream".equalsIgnoreCase(candidate)) {
                    mimeType = candidate;
                }
            }

            Map<String, String> responseHeaders = new HashMap<>();
            Map<String, List<String>> rawHeaders = conn.getHeaderFields();
            if (rawHeaders != null) {
                for (Map.Entry<String, List<String>> entry : rawHeaders.entrySet()) {
                    String key = entry.getKey();
                    List<String> values = entry.getValue();
                    if (key == null || values == null || values.isEmpty()) continue;
                    if (
                        key.equalsIgnoreCase("Content-Range") ||
                        key.equalsIgnoreCase("Content-Length") ||
                        key.equalsIgnoreCase("Accept-Ranges") ||
                        key.equalsIgnoreCase("ETag") ||
                        key.equalsIgnoreCase("Last-Modified") ||
                        key.equalsIgnoreCase("Cache-Control")
                    ) {
                        responseHeaders.put(key, values.get(0));
                    }
                }
            }
            if (!responseHeaders.containsKey("Accept-Ranges")) {
                responseHeaders.put("Accept-Ranges", "bytes");
            }
            responseHeaders.put("Access-Control-Allow-Origin", "*");
            responseHeaders.put(
                "Access-Control-Expose-Headers",
                "Content-Range, Content-Length, Accept-Ranges, ETag, Last-Modified"
            );

            return new WebResourceResponse(mimeType, null, status, reason, responseHeaders, stream);
        } catch (Exception ignored) {
            if (conn != null) {
                conn.disconnect();
            }
            return null;
        }
    }

    private void setupWindowInsets() {
        View decorView = getWindow().getDecorView();
        ViewCompat.setOnApplyWindowInsetsListener(decorView, (v, windowInsets) -> {
            Insets barInsets = windowInsets.getInsets(
                WindowInsetsCompat.Type.statusBars() | WindowInsetsCompat.Type.displayCutout()
            );
            Insets navInsets = windowInsets.getInsets(WindowInsetsCompat.Type.navigationBars());
            Insets imeInsets = windowInsets.getInsets(WindowInsetsCompat.Type.ime());

            float density = getResources().getDisplayMetrics().density;
            if (density > 0) {
                lastTopDp = barInsets.top / density;
                lastBottomDp = navInsets.bottom / density;
                lastImeDp = imeInsets.bottom / density;
                injectNativeInsets(lastTopDp, lastBottomDp, lastImeDp);
            }
            return windowInsets;
        });
    }

    private void injectNativeInsets(float topDp, float bottomDp, float imeDp) {
        if (bridge == null || bridge.getWebView() == null) return;
        String js = String.format(
            Locale.US,
            "document.documentElement.style.setProperty('--native-safe-top', '%.2fpx');" +
            "document.documentElement.style.setProperty('--native-safe-bottom', '%.2fpx');" +
            "document.documentElement.style.setProperty('--native-ime-bottom', '%.2fpx');" +
            "try { window.dispatchEvent(new CustomEvent('nativeinsetschange', { detail: { top: %.2f, bottom: %.2f, ime: %.2f } })); } catch (e) {}",
            topDp, bottomDp, imeDp, topDp, bottomDp, imeDp
        );
        bridge.getWebView().post(() -> {
            if (bridge != null && bridge.getWebView() != null) {
                bridge.getWebView().evaluateJavascript(js, null);
            }
        });
    }

    @Override
    public void onResume() {
        super.onResume();
        if (bridge != null && bridge.getWebView() != null) {
            bridge.getWebView().getSettings().setTextZoom(100);
            injectNativeInsets(lastTopDp, lastBottomDp, lastImeDp);
        }
    }

    @Override
    public void onPause() {
        super.onPause();
        // Prevent WebView from freezing JavaScript timers when app is backgrounded
        if (bridge != null && bridge.getWebView() != null) {
            bridge.getWebView().resumeTimers();
        }
    }
}
