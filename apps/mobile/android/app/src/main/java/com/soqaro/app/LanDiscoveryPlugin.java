package com.soqaro.app;

import android.content.Context;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import android.net.wifi.WifiManager;
import android.os.Handler;
import android.os.Looper;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicBoolean;

@CapacitorPlugin(name = "LanDiscovery")
public class LanDiscoveryPlugin extends Plugin {
    private static final String SERVICE_TYPE = "_soqaro-sync._tcp.";

    @PluginMethod
    public void discover(PluginCall call) {
        int timeoutMs = Math.max(800, Math.min(6000, call.getInt("timeoutMs", 2200)));
        Context context = getContext();
        NsdManager nsdManager = (NsdManager) context.getSystemService(Context.NSD_SERVICE);
        if (nsdManager == null) {
            JSObject empty = new JSObject();
            empty.put("hosts", new JSArray());
            call.resolve(empty);
            return;
        }

        WifiManager wifiManager = (WifiManager) context.getApplicationContext().getSystemService(Context.WIFI_SERVICE);
        WifiManager.MulticastLock multicastLock = null;
        if (wifiManager != null) {
            try {
                multicastLock = wifiManager.createMulticastLock("soqaro-mdns-lock");
                multicastLock.setReferenceCounted(true);
                multicastLock.acquire();
            } catch (Exception ignored) {
                multicastLock = null;
            }
        }

        final WifiManager.MulticastLock activeLock = multicastLock;
        final Map<String, JSObject> found = new ConcurrentHashMap<>();
        final AtomicBoolean finished = new AtomicBoolean(false);

        NsdManager.DiscoveryListener listener = new NsdManager.DiscoveryListener() {
            @Override
            public void onDiscoveryStarted(String regType) {}

            @Override
            @SuppressWarnings("deprecation")
            public void onServiceFound(NsdServiceInfo serviceInfo) {
                if (finished.get() || serviceInfo == null) return;
                try {
                    nsdManager.resolveService(serviceInfo, new NsdManager.ResolveListener() {
                        @Override
                        public void onResolveFailed(NsdServiceInfo info, int errorCode) {}

                        @Override
                        public void onServiceResolved(NsdServiceInfo resolved) {
                            InetAddress hostAddr = resolved.getHost();
                            if (!(hostAddr instanceof Inet4Address)) return;
                            String ip = hostAddr.getHostAddress();
                            int port = resolved.getPort();
                            if (ip == null || ip.isEmpty() || port <= 0) return;

                            Map<String, byte[]> attrs = resolved.getAttributes();
                            String roomName = readTxt(attrs, "room", resolved.getServiceName());
                            String joinCode = readTxt(attrs, "code", "");
                            String roomId = readTxt(attrs, "id", ip + ":" + port);
                            int members = 1;
                            try {
                                members = Integer.parseInt(readTxt(attrs, "members", "1"));
                            } catch (NumberFormatException ignored) {}

                            JSObject item = new JSObject();
                            item.put("id", roomId);
                            item.put("roomName", roomName);
                            item.put("joinCode", joinCode);
                            item.put("host", ip);
                            item.put("port", port);
                            item.put("url", "http://" + ip + ":" + port);
                            item.put("memberCount", members);
                            found.put(ip + ":" + port, item);
                        }
                    });
                } catch (Exception ignored) {}
            }

            @Override
            public void onServiceLost(NsdServiceInfo serviceInfo) {}

            @Override
            public void onDiscoveryStopped(String serviceType) {}

            @Override
            public void onStartDiscoveryFailed(String serviceType, int errorCode) {}

            @Override
            public void onStopDiscoveryFailed(String serviceType, int errorCode) {}
        };

        try {
            nsdManager.discoverServices(SERVICE_TYPE, NsdManager.PROTOCOL_DNS_SD, listener);
        } catch (Exception e) {
            releaseLock(activeLock);
            JSObject empty = new JSObject();
            empty.put("hosts", new JSArray());
            call.resolve(empty);
            return;
        }

        new Handler(Looper.getMainLooper()).postDelayed(() -> {
            if (!finished.compareAndSet(false, true)) return;
            try {
                nsdManager.stopServiceDiscovery(listener);
            } catch (Exception ignored) {}
            releaseLock(activeLock);

            JSArray hosts = new JSArray();
            for (JSObject item : found.values()) {
                hosts.put(item);
            }
            JSObject result = new JSObject();
            result.put("hosts", hosts);
            call.resolve(result);
        }, timeoutMs);
    }

    private static String readTxt(Map<String, byte[]> attrs, String key, String fallback) {
        if (attrs == null) return fallback;
        byte[] raw = attrs.get(key);
        if (raw == null || raw.length == 0) return fallback;
        String val = new String(raw, StandardCharsets.UTF_8).trim();
        return val.isEmpty() ? fallback : val;
    }

    private static void releaseLock(WifiManager.MulticastLock lock) {
        if (lock != null) {
            try {
                if (lock.isHeld()) lock.release();
            } catch (Exception ignored) {}
        }
    }
}
