package com.renge.agentlab;

import android.app.AlertDialog;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
import android.webkit.WebView;
import android.widget.Toast;

import org.json.JSONException;
import org.json.JSONObject;

import static com.renge.agentlab.PhoneUseService.json;

/** Main-thread, top-frame-only channel. There is no HTTP or JavascriptInterface control endpoint. */
final class PhoneUseBridge {
    private final MainActivity activity;
    private final BackgroundRuntimeService runtime;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable timeout = () -> stop("手机操控已超时");
    private WebMessagePort port;
    private AlertDialog prompt;
    private PhoneUseService service;
    private String run;
    private String pendingId;
    private boolean requestedNotifications;

    PhoneUseBridge(MainActivity activity, BackgroundRuntimeService runtime) {
        this.activity = activity;
        this.runtime = runtime;
    }

    void attach(WebView view, String url) {
        close();
        String base;
        try {
            base = runtime.getServerUrl();
        } catch (java.io.IOException ignored) {
            return;
        }
        if (url == null || !url.equals(view.getUrl()) || !(url.equals(base) || url.equals(base + "?rengePlatform=android"))) return;
        WebMessagePort[] channel = view.createWebMessageChannel();
        port = channel[0];
        port.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
            @Override public void onMessage(WebMessagePort source, WebMessage message) {
                if (source != port) return;
                try {
                    receive(new JSONObject(message.getData()));
                } catch (JSONException | RuntimeException error) {
                    stop("手机操控请求失败");
                }
            }
        });
        view.postWebMessage(new WebMessage("renge-phone-use", new WebMessagePort[]{channel[1]}), Uri.parse(base));
    }

    private void send(JSONObject message) {
        if (port != null) port.postMessage(new WebMessage(message.toString()));
    }

    void status() {
        if (port == null) return;
        send(json("type", "status", "accessibility", PhoneUseService.connected != null,
                "notifications", runtime.canShowPhoneUseNotification(), "screenshot", Build.VERSION.SDK_INT >= 30));
    }

    void refreshAfterResume() {
        status();
        // On returning from Settings, Android may still be binding the service.
        if (port != null && PhoneUseService.connected == null) handler.postDelayed(this::status, 1000);
    }

    private void setup() {
        if (!activity.hasWindowFocus() || run != null) return;
        try {
            if (!runtime.canShowPhoneUseNotification()) {
                if (Build.VERSION.SDK_INT >= 33 && !requestedNotifications
                        && activity.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)
                        != android.content.pm.PackageManager.PERMISSION_GRANTED) {
                    requestedNotifications = true;
                    activity.requestNotificationPermission();
                } else if (Build.VERSION.SDK_INT >= 26) {
                    activity.startActivity(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                            .putExtra(Settings.EXTRA_APP_PACKAGE, activity.getPackageName()));
                } else {
                    activity.startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                            Uri.parse("package:" + activity.getPackageName())));
                }
            } else {
                activity.startActivity(new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS));
            }
        } catch (RuntimeException error) {
            Toast.makeText(activity, "请在系统设置中开启 Renge 通知和无障碍服务", Toast.LENGTH_LONG).show();
        }
    }

    private void receive(JSONObject message) throws JSONException {
        String type = message.getString("type");
        if ("status".equals(type)) { status(); return; }
        if ("setup".equals(type)) { setup(); return; }
        String owner = message.getString("run");
        if (owner.isEmpty()) return;
        if ("finish".equals(type)) {
            if (owner.equals(run)) stop(null);
            return;
        }
        if (!"execute".equals(type)) return;
        String id = message.getString("id");
        if (pendingId != null || (run != null && !owner.equals(run))) {
            send(json("id", id, "error", "已有手机操作正在执行"));
            return;
        }
        if (run == null) {
            run = owner;
            if (!activity.hasWindowFocus() || activity.isFinishing()) {
                stop("请回到 Renge 前台发起手机操控");
                return;
            }
        }
        pendingId = id;
        if (!ready()) return;
        handler.removeCallbacks(timeout);
        handler.postDelayed(timeout, 120_000);
        if (service != null) {
            execute(message);
            return;
        }
        prompt = new AlertDialog.Builder(activity)
                .setTitle("允许 AI 操控手机至本轮结束？")
                .setMessage("Renge 将退到后台。AI 可打开其他应用、读取界面、点击、滑动和输入。屏幕文字和截图可能包含隐私，会发送给当前模型，截图会保存在会话中。\n\n请保持手机解锁。可在通知栏点「停止操控」。")
                .setPositiveButton("允许本轮", (dialog, which) -> {
                    prompt = null;
                    if (!ready()) return;
                    try {
                        PhoneUseService active = PhoneUseService.connected;
                        active.begin(() -> {
                            stop("手机操控已停止");
                            status();
                        });
                        service = active;
                        runtime.setPhoneUseStop(() -> stop("用户已停止手机操控"));
                        if (!activity.moveTaskToBack(true)) {
                            stop("无法将 Renge 切到后台");
                            return;
                        }
                        handler.postDelayed(() -> execute(message), 600);
                    } catch (RuntimeException error) {
                        stop("无法启动手机操控");
                    }
                })
                .setNegativeButton("拒绝", (dialog, which) -> stop("用户已拒绝手机操控"))
                .setOnCancelListener(dialog -> stop("用户已取消手机操控"))
                .show();
    }

    private boolean ready() {
        if (run == null) return false;
        if (PhoneUseService.connected == null || (service != null && PhoneUseService.connected != service)
                || !runtime.canShowPhoneUseNotification()) {
            stop("请先在会话工具中开启无障碍服务与通知");
            status();
            return false;
        }
        return true;
    }

    private void execute(JSONObject message) {
        if (!ready() || service == null) return;
        handler.removeCallbacks(timeout);
        handler.postDelayed(timeout, 15_000);
        try {
            service.execute(message.getString("tool"), message.getJSONObject("args"), (result, error) -> {
                if (!ready()) return;
                handler.removeCallbacks(timeout);
                handler.postDelayed(timeout, 120_000);
                send(json("id", pendingId, "result", result, "error", error));
                pendingId = null;
            });
        } catch (JSONException | RuntimeException error) {
            stop("无法执行手机操作");
        }
    }

    private void stop(String reason) {
        handler.removeCallbacksAndMessages(null);
        if (prompt != null) prompt.dismiss();
        prompt = null;
        if (service != null) {
            service.end();
            service = null;
            runtime.setPhoneUseStop(null);
        }
        if (run != null && reason != null) send(json("type", "stopped", "run", run, "error", reason));
        pendingId = null;
        run = null;
    }

    void close() {
        stop(null);
        if (port != null) port.close();
        port = null;
    }
}
