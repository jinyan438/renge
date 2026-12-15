package com.renge.agentlab;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.GestureDescription;
import android.app.KeyguardManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Bitmap;
import android.graphics.Path;
import android.graphics.Point;
import android.graphics.Rect;
import android.hardware.HardwareBuffer;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.util.Base64;
import android.view.Display;
import android.view.WindowManager;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.BiConsumer;

/** No event logging. Reads are performed only for an approved request from the app. */
public final class PhoneUseService extends AccessibilityService {
    static PhoneUseService connected;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private PhoneScreen observation;
    private Runnable onStop;
    private BiConsumer<JSONObject, String> pending;
    private final BroadcastReceiver screenOff = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent intent) {
            if (Intent.ACTION_SCREEN_OFF.equals(intent.getAction())) onInterrupt();
        }
    };

    @Override protected void onServiceConnected() {
        connected = this;
    }

    @Override public void onAccessibilityEvent(AccessibilityEvent event) {}

    @Override public void onInterrupt() {
        if (onStop != null) onStop.run();
    }

    @Override public boolean onUnbind(Intent intent) {
        if (connected == this) connected = null;
        onInterrupt();
        return super.onUnbind(intent);
    }

    @Override public void onDestroy() {
        if (connected == this) connected = null;
        onInterrupt();
        worker.shutdown();
        super.onDestroy();
    }

    void begin(Runnable stop) {
        if (onStop != null) throw new IllegalStateException("另一个会话正在操控手机");
        IntentFilter filter = new IntentFilter(Intent.ACTION_SCREEN_OFF);
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(screenOff, filter, RECEIVER_NOT_EXPORTED);
        else registerReceiver(screenOff, filter);
        onStop = stop;
    }

    void end() {
        if (onStop != null) unregisterReceiver(screenOff);
        onStop = null;
        pending = null;
        observation = null;
        main.removeCallbacksAndMessages(null);
    }

    static JSONObject json(Object... pairs) {
        JSONObject value = new JSONObject();
        try {
            for (int i = 0; i < pairs.length; i += 2) value.put((String) pairs[i], pairs[i + 1]);
        } catch (JSONException invalid) {
            throw new IllegalArgumentException(invalid);
        }
        return value;
    }

    private boolean unlocked() {
        return getSystemService(PowerManager.class).isInteractive()
                && !getSystemService(KeyguardManager.class).isKeyguardLocked();
    }

    @SuppressWarnings("deprecation")
    private PhoneScreen screen(AccessibilityNodeInfo root) {
        if (root == null || root.getPackageName() == null) {
            throw new IllegalStateException("暂时无法读取前台窗口，请稍候再观察");
        }
        String app = root.getPackageName().toString();
        if (app.equals(getPackageName()) || app.equals("com.android.systemui")
                || app.endsWith(".permissioncontroller") || app.endsWith(".packageinstaller")) {
            throw new IllegalStateException("不能操控 Renge、系统通知或授权窗口，请交给用户处理");
        }
        AccessibilityNodeInfo input = root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT);
        if (root.isPassword() || (input != null && input.isPassword())) throw new IllegalStateException("请由用户处理密码输入");
        Display display = getSystemService(WindowManager.class).getDefaultDisplay();
        Point size = new Point();
        display.getRealSize(size);
        return new PhoneScreen(app, root.getWindowId(), display.getRotation(), size.x, size.y, SystemClock.elapsedRealtime());
    }

    void execute(String tool, JSONObject args, BiConsumer<JSONObject, String> reply) {
        if (onStop == null || pending != null) throw new IllegalStateException("当前无法操控手机");
        pending = reply;
        if (!unlocked()) {
            onStop.run();
            return;
        }
        PhoneScreen previous = observation;
        observation = null;
        try {
            switch (tool) {
                case "phone_open_app":
                    String app = launch(args.optString("app", "").trim());
                    main.postDelayed(() -> finish(reply, json("summary", "已请求打开 " + app), null), 500);
                    return;
                case "phone_key":
                    String key = args.optString("key");
                    int action;
                    switch (key) {
                        case "home": action = GLOBAL_ACTION_HOME; break;
                        case "back": action = GLOBAL_ACTION_BACK; break;
                        case "recents": action = GLOBAL_ACTION_RECENTS; break;
                        default: throw new IllegalArgumentException("不支持此系统按键");
                    }
                    if (!performGlobalAction(action)) throw new IllegalStateException("系统未接受按键");
                    main.postDelayed(() -> finish(reply, json("summary", "已发送 " + key), null), 350);
                    return;
                case "phone_wait":
                    int ms = PhoneScreen.integer(args.opt("ms"), 100, 5000, "ms");
                    main.postDelayed(() -> finish(reply, json("summary", "已等待 " + ms + " ms"), null), ms);
                    return;
            }
            AccessibilityNodeInfo root = getRootInActiveWindow();
            PhoneScreen screen = screen(root);
            if ("phone_snapshot".equals(tool)) {
                worker.execute(() -> {
                    try {
                        JSONArray nodes = new JSONArray();
                        collect(root, screen, nodes, new int[]{300}, 0);
                        JSONObject result = describe(screen, "已读取 " + nodes.length() + " 个控件", "nodes", nodes);
                        main.post(() -> observed(reply, screen, result));
                    } catch (RuntimeException error) {
                        main.post(() -> finish(reply, null, "读取界面失败"));
                    }
                });
                return;
            }
            if ("phone_screenshot".equals(tool)) {
                if (Build.VERSION.SDK_INT < 30) throw new IllegalStateException("Android 11 以下请用 phone_snapshot");
                screenshot(screen, reply);
                return;
            }
            if (previous == null || !previous.matches(screen)) {
                throw new IllegalStateException("操作前请重新调用 phone_snapshot 或 phone_screenshot 定位");
            }
            switch (tool) {
                case "phone_tap":
                case "phone_long_press":
                case "phone_swipe":
                    gesture(tool, args, screen, reply);
                    break;
                case "phone_type":
                    AccessibilityNodeInfo field = root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT);
                    if (field == null || !field.isEditable() || !field.isEnabled() || field.isPassword()
                            || !field.isVisibleToUser() || field.getWindowId() != screen.window) {
                        throw new IllegalStateException("请先点选一个可编辑的非密码输入框");
                    }
                    Object text = args.opt("text");
                    if (!(text instanceof String) || ((String) text).length() > 4000) {
                        throw new IllegalArgumentException("text 必须是最多 4000 字符的文本");
                    }
                    Bundle bundle = new Bundle();
                    bundle.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, (String) text);
                    if (!field.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, bundle)) {
                        throw new IllegalStateException("当前输入框不支持设置文本");
                    }
                    finish(reply, json("summary", "已填写 " + ((String) text).length() + " 个字符"), null);
                    break;
                default: throw new IllegalArgumentException("未知手机操作");
            }
        } catch (RuntimeException error) {
            finish(reply, null, error.getMessage() == null ? "手机操作失败" : error.getMessage());
        }
    }

    private void finish(BiConsumer<JSONObject, String> reply, JSONObject result, String error) {
        if (reply != pending) return;
        pending = null;
        reply.accept(result, error);
    }

    private void observed(BiConsumer<JSONObject, String> reply, PhoneScreen screen, JSONObject result) {
        if (reply != pending) return;
        try {
            if (unlocked() && screen.matches(screen(getRootInActiveWindow()))) {
                observation = screen;
                finish(reply, result, null);
                return;
            }
        } catch (RuntimeException ignored) {}
        finish(reply, null, "前台窗口已变化，请重新观察");
    }

    private JSONObject describe(PhoneScreen screen, String summary, String key, JSONArray value) {
        return json("summary", summary, "package", screen.app, "width", screen.width, "height", screen.height, key, value);
    }

    @SuppressWarnings("deprecation")
    private void collect(AccessibilityNodeInfo node, PhoneScreen screen, JSONArray nodes, int[] budget, int depth) {
        if (depth > 32 || budget[0]-- <= 0 || nodes.length() >= 80 || node.isPassword()) return;
        Rect bounds = new Rect();
        node.getBoundsInScreen(bounds);
        if (node.isVisibleToUser() && bounds.intersect(0, 0, screen.deviceWidth, screen.deviceHeight)) {
            CharSequence label = node.getText();
            if (label == null || label.length() == 0) label = node.getContentDescription();
            if (label != null || node.isClickable() || node.isEditable() || node.isScrollable() || node.isLongClickable()) {
                nodes.put(json("label", label == null ? "" : label.subSequence(0, Math.min(120, label.length())).toString(),
                        "x", screen.x(bounds.centerX()), "y", screen.y(bounds.centerY()),
                        "actions", ((node.isClickable() ? "tap " : "") + (node.isLongClickable() ? "long_press " : "")
                                + (node.isScrollable() ? "swipe " : "") + (node.isEditable() ? "edit " : "")
                                + (node.isFocused() ? "focused " : "") + (node.isChecked() ? "checked " : "")
                                + (!node.isEnabled() ? "disabled" : "")).trim()));
            }
        }
        for (int i = 0; i < node.getChildCount() && budget[0] > 0 && nodes.length() < 80; i++) {
            AccessibilityNodeInfo child = node.getChild(i);
            if (child == null) continue;
            try { collect(child, screen, nodes, budget, depth + 1); }
            finally { child.recycle(); }
        }
    }

    private void gesture(String tool, JSONObject args, PhoneScreen screen, BiConsumer<JSONObject, String> reply) {
        Path path = new Path();
        path.moveTo(screen.deviceX(args.opt("x")), screen.deviceY(args.opt("y")));
        boolean swipe = tool.equals("phone_swipe");
        boolean hold = tool.equals("phone_long_press");
        if (swipe) path.lineTo(screen.deviceX(args.opt("endX")), screen.deviceY(args.opt("endY")));
        int duration = swipe && args.has("durationMs")
                ? PhoneScreen.integer(args.opt("durationMs"), 100, 2000, "durationMs")
                : swipe ? 400 : hold ? 800 : 70;
        GestureDescription gesture = new GestureDescription.Builder()
                .addStroke(new GestureDescription.StrokeDescription(path, 0, duration)).build();
        boolean accepted = dispatchGesture(gesture, new GestureResultCallback() {
            @Override public void onCompleted(GestureDescription gesture) {
                finish(reply, json("summary", swipe ? "已滑动" : hold ? "已长按" : "已点击"), null);
            }
            @Override public void onCancelled(GestureDescription gesture) {
                finish(reply, null, "手势已取消，请重新观察");
            }
        }, main);
        if (!accepted) throw new IllegalStateException("系统未接受手势");
    }

    @SuppressWarnings("deprecation")
    private String launch(String name) {
        if (name.isEmpty()) throw new IllegalArgumentException("请提供应用名或包名");
        PackageManager pm = getPackageManager();
        Intent launcher = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
        String target = null;
        for (ResolveInfo info : pm.queryIntentActivities(launcher, 0)) {
            String pkg = info.activityInfo.packageName;
            if (pkg.equals(name)) { target = pkg; break; }
            if (name.equalsIgnoreCase(info.loadLabel(pm).toString())) {
                if (target != null && !target.equals(pkg)) throw new IllegalArgumentException("应用重名，请指定包名");
                target = pkg;
            }
        }
        Intent intent = target == null ? null : pm.getLaunchIntentForPackage(target);
        if (intent == null || getPackageName().equals(target)) throw new IllegalArgumentException("未找到可启动的其他应用，请核对名称或包名");
        startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        return target;
    }

    @android.annotation.TargetApi(30)
    private void screenshot(PhoneScreen screen, BiConsumer<JSONObject, String> reply) {
        takeScreenshot(Display.DEFAULT_DISPLAY, worker, new TakeScreenshotCallback() {
            @Override public void onSuccess(ScreenshotResult result) {
                try (HardwareBuffer buffer = result.getHardwareBuffer()) {
                    Bitmap source = Bitmap.wrapHardwareBuffer(buffer, result.getColorSpace());
                    if (source == null) throw new IllegalStateException();
                    Bitmap software = source.copy(Bitmap.Config.ARGB_8888, false);
                    source.recycle();
                    Bitmap scaled = Bitmap.createScaledBitmap(software, screen.width, screen.height, true);
                    if (scaled != software) software.recycle();
                    ByteArrayOutputStream bytes = new ByteArrayOutputStream();
                    boolean ok = scaled.compress(Bitmap.CompressFormat.JPEG, 80, bytes);
                    scaled.recycle();
                    if (!ok) throw new IllegalStateException();
                    JSONArray content = new JSONArray().put(json("type", "image", "mimeType", "image/jpeg",
                            "data", Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP)));
                    JSONObject output = describe(screen, "已截图 " + screen.width + "×" + screen.height, "content", content);
                    main.post(() -> observed(reply, screen, output));
                } catch (RuntimeException error) {
                    main.post(() -> finish(reply, null, "截图处理失败"));
                }
            }
            @Override public void onFailure(int code) {
                main.post(() -> finish(reply, null, "系统拒绝截图（" + code + "），请勿尝试绕过受保护页面"));
            }
        });
    }
}
