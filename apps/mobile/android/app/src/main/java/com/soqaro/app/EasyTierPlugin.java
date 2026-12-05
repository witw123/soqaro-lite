package com.soqaro.app;

import android.os.Build;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedReader;
import java.io.File;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

@CapacitorPlugin(name = "EasyTier")
public class EasyTierPlugin extends Plugin {
    private static final String PREFIX = "soqaro-mesh://v1/";
    private static final int LOCAL_PORT = 13000;
    private static final String DEFAULT_RELAY = "tcp://public.easytier.cn:11010";
    private static final String DEFAULT_HOST_IP = "10.144.145.1";

    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private volatile Process coreProcess = null;
    private volatile String lastError = null;

    private File resolveCoreBinary() {
        String nativeDir = getContext().getApplicationInfo().nativeLibraryDir;
        if (nativeDir == null) return null;
        File bin = new File(nativeDir, "libeasytier_core.so");
        return bin.exists() ? bin : null;
    }

    private synchronized void stopCoreProcess() {
        Process p = coreProcess;
        coreProcess = null;
        if (p != null) {
            try {
                p.destroy();
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && p.isAlive()) {
                    p.destroyForcibly();
                }
            } catch (Exception ignored) {
            }
        }
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        File bin = resolveCoreBinary();
        Process p = coreProcess;
        boolean running = false;
        if (p != null) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                running = p.isAlive();
            } else {
                try {
                    p.exitValue();
                    running = false;
                } catch (IllegalThreadStateException alive) {
                    running = true;
                }
            }
        }
        JSObject res = new JSObject();
        res.put("available", bin != null);
        res.put("running", running);
        res.put("localOrigin", "http://127.0.0.1:" + LOCAL_PORT);
        res.put("lastError", lastError);
        call.resolve(res);
    }

    @PluginMethod
    public void disconnect(PluginCall call) {
        executor.execute(() -> {
            stopCoreProcess();
            lastError = null;
            JSObject res = new JSObject();
            res.put("ok", true);
            call.resolve(res);
        });
    }

    @PluginMethod
    public void connect(PluginCall call) {
        String rawCode = call.getString("code", "");
        if (rawCode == null) rawCode = "";
        final String trimmed = rawCode.trim();
        if (!trimmed.startsWith(PREFIX)) {
            call.reject("联机码格式无效，需以 soqaro-mesh://v1/ 开头");
            return;
        }

        final String networkName;
        final String networkSecret;
        final String relayUrl;
        final String hostIp;
        final int hostPort;
        try {
            String encoded = trimmed.substring(PREFIX.length()).trim();
            byte[] decodedBytes = Base64.decode(encoded, Base64.URL_SAFE | Base64.NO_PADDING | Base64.NO_WRAP);
            JSONObject obj = new JSONObject(new String(decodedBytes, StandardCharsets.UTF_8));
            networkName = obj.optString("n", "").trim();
            networkSecret = obj.optString("s", "").trim();
            relayUrl = obj.optString("r", DEFAULT_RELAY).trim();
            hostIp = obj.optString("h", DEFAULT_HOST_IP).trim();
            hostPort = obj.optInt("p", 3000);
            if (networkName.isEmpty() || networkSecret.isEmpty() || hostPort < 1 || hostPort > 65535) {
                call.reject("联机码缺少必要参数");
                return;
            }
        } catch (Exception e) {
            call.reject("联机码解码失败");
            return;
        }

        final File bin = resolveCoreBinary();
        if (bin == null) {
            call.reject("当前安装包未包含原生虚拟局域网组件");
            return;
        }

        executor.execute(() -> {
            stopCoreProcess();
            lastError = null;
            try {
                String safeModel = (Build.MODEL != null ? Build.MODEL : "android")
                    .replaceAll("[^a-zA-Z0-9-]", "");
                if (safeModel.isEmpty()) safeModel = "android";
                if (safeModel.length() > 14) safeModel = safeModel.substring(0, 14);
                String hostname = "soqaro-and-" + safeModel;

                String forwardSpec = "tcp://127.0.0.1:" + LOCAL_PORT + "/" + hostIp + ":" + hostPort;
                ProcessBuilder pb = new ProcessBuilder(
                    bin.getAbsolutePath(),
                    "--no-tun",
                    "--use-smoltcp", "true",
                    "--dhcp",
                    "--hostname", hostname,
                    "--network-name", networkName,
                    "--network-secret", networkSecret,
                    "-p", relayUrl.isEmpty() ? DEFAULT_RELAY : relayUrl,
                    "--port-forward", forwardSpec
                );
                pb.redirectErrorStream(true);
                Process proc = pb.start();
                coreProcess = proc;

                // Drain stdout/stderr in a daemon thread so the process never blocks on pipe buffers.
                Thread drainer = new Thread(() -> {
                    try (BufferedReader reader = new BufferedReader(new InputStreamReader(proc.getInputStream()))) {
                        while (reader.readLine() != null) {
                            // discard
                        }
                    } catch (Exception ignored) {
                    }
                }, "easytier-drain");
                drainer.setDaemon(true);
                drainer.start();

                boolean ready = waitForHealth(proc, 25_000);
                if (!ready) {
                    boolean exited = !isProcessAlive(proc);
                    stopCoreProcess();
                    String msg = exited
                        ? "虚拟局域网组件启动失败，请检查联机码"
                        : "连接超时，请确认房主已开启虚拟局域网联机";
                    lastError = msg;
                    call.reject(msg);
                    return;
                }

                JSObject res = new JSObject();
                res.put("ok", true);
                res.put("localOrigin", "http://127.0.0.1:" + LOCAL_PORT);
                call.resolve(res);
            } catch (Exception e) {
                stopCoreProcess();
                String msg = "启动虚拟局域网失败: " + e.getMessage();
                lastError = msg;
                call.reject(msg);
            }
        });
    }

    private static boolean isProcessAlive(Process p) {
        if (p == null) return false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            return p.isAlive();
        }
        try {
            p.exitValue();
            return false;
        } catch (IllegalThreadStateException alive) {
            return true;
        }
    }

    private static boolean waitForHealth(Process proc, long timeoutMs) {
        long deadline = System.currentTimeMillis() + timeoutMs;
        while (System.currentTimeMillis() < deadline) {
            if (!isProcessAlive(proc)) {
                return false;
            }
            HttpURLConnection conn = null;
            try {
                URL url = new URL("http://127.0.0.1:" + LOCAL_PORT + "/health");
                conn = (HttpURLConnection) url.openConnection();
                conn.setConnectTimeout(1500);
                conn.setReadTimeout(1500);
                conn.setRequestMethod("GET");
                int code = conn.getResponseCode();
                if (code >= 200 && code < 500) {
                    return true;
                }
            } catch (Exception ignored) {
            } finally {
                if (conn != null) conn.disconnect();
            }
            try {
                Thread.sleep(500);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                return false;
            }
        }
        return false;
    }

    @Override
    protected void handleOnDestroy() {
        stopCoreProcess();
        executor.shutdownNow();
        super.handleOnDestroy();
    }
}
