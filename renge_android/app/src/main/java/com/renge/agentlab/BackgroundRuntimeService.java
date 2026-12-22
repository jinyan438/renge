package com.renge.agentlab;

import android.annotation.SuppressLint;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.net.wifi.WifiManager;
import android.os.Binder;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.util.Log;

import java.io.IOException;
import java.util.concurrent.atomic.AtomicInteger;

public class BackgroundRuntimeService extends Service {
    private static final String TAG = "RengeBackground";
    private static final String NOTIFICATION_CHANNEL_ID = "conversation_generation";
    private static final int NOTIFICATION_ID = 5191;
    private static final String STOP_PHONE_USE = "com.renge.agentlab.STOP_PHONE_USE";
    private Runnable phoneUseStop;
    private static final long FOREGROUND_RELEASE_DELAY_MS = 15000L;

    public final class LocalBinder extends Binder {
        BackgroundRuntimeService getService() {
            return BackgroundRuntimeService.this;
        }
    }

    private final IBinder binder = new LocalBinder();
    private final AtomicInteger activeGenerationRequests = new AtomicInteger();
    private final AtomicInteger activeFrontendGenerations = new AtomicInteger();
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final Runnable leaveForegroundRunnable = this::leaveForegroundGenerationMode;

    private LocalWebServer localWebServer;
    private String serverUrl;
    private IOException startupError;
    private PowerManager.WakeLock wakeLock;
    private WifiManager.WifiLock wifiLock;
    private int boundClients;
    private boolean foreground;
    private boolean appInBackground;

    @Override
    public void onCreate() {
        super.onCreate();
        createNotificationChannel();
        createPowerLocks();
        try {
            localWebServer = new LocalWebServer(this, new LocalWebServer.RequestLifecycleListener() {
                @Override
                public void onGenerationRequestStarted() {
                    handleGenerationRequestStarted();
                }

                @Override
                public void onGenerationRequestFinished() {
                    handleGenerationRequestFinished();
                }
            });
            serverUrl = localWebServer.start();
        } catch (IOException error) {
            startupError = error;
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && STOP_PHONE_USE.equals(intent.getAction()) && phoneUseStop != null) {
            phoneUseStop.run();
        }
        return START_NOT_STICKY;
    }

    boolean canShowPhoneUseNotification() {
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager == null || !manager.areNotificationsEnabled()) return false;
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return true;
        NotificationChannel channel = manager.getNotificationChannel(NOTIFICATION_CHANNEL_ID);
        return channel != null && channel.getImportance() != NotificationManager.IMPORTANCE_NONE;
    }

    void setPhoneUseStop(Runnable stop) {
        phoneUseStop = stop;
        if (foreground) {
            getSystemService(NotificationManager.class).notify(NOTIFICATION_ID, buildNotification());
        } else if (stop != null) {
            enterForegroundExecutionMode();
        }
        if (stop == null) leaveForegroundGenerationMode();
    }

    @Override
    public IBinder onBind(Intent intent) {
        boundClients += 1;
        return binder;
    }

    @Override
    public boolean onUnbind(Intent intent) {
        boundClients = Math.max(0, boundClients - 1);
        stopWhenIdle();
        return false;
    }

    String getServerUrl() throws IOException {
        if (startupError != null) throw startupError;
        if (serverUrl == null) throw new IOException("Android 本地服务尚未准备好");
        return serverUrl;
    }

    private boolean hasActiveWork() {
        return activeGenerationRequests.get() > 0
                || activeFrontendGenerations.get() > 0
                || appInBackground
                || phoneUseStop != null;
    }

    void setActiveFrontendGenerations(int count) {
        if (Looper.myLooper() != Looper.getMainLooper()) {
            mainHandler.post(() -> setActiveFrontendGenerations(count));
            return;
        }
        int normalized = Math.max(0, count);
        activeFrontendGenerations.set(normalized);
        mainHandler.removeCallbacks(leaveForegroundRunnable);
        if (normalized > 0) {
            enterForegroundExecutionMode();
        } else if (!hasActiveWork()) {
            mainHandler.postDelayed(leaveForegroundRunnable, FOREGROUND_RELEASE_DELAY_MS);
        }
    }

    void setAppInBackground(boolean inBackground) {
        if (Looper.myLooper() != Looper.getMainLooper()) {
            mainHandler.post(() -> setAppInBackground(inBackground));
            return;
        }
        appInBackground = inBackground;
        mainHandler.removeCallbacks(leaveForegroundRunnable);
        if (inBackground) {
            enterForegroundExecutionMode();
        } else if (!hasActiveWork()) {
            mainHandler.postDelayed(leaveForegroundRunnable, FOREGROUND_RELEASE_DELAY_MS);
        }
    }

    private void handleGenerationRequestStarted() {
        int activeRequests = activeGenerationRequests.incrementAndGet();
        mainHandler.removeCallbacks(leaveForegroundRunnable);
        if (activeRequests == 1) {
            mainHandler.post(this::enterForegroundExecutionMode);
        }
    }

    private void handleGenerationRequestFinished() {
        int remaining = activeGenerationRequests.updateAndGet(value -> Math.max(0, value - 1));
        if (remaining == 0 && !hasActiveWork()) {
            mainHandler.removeCallbacks(leaveForegroundRunnable);
            mainHandler.postDelayed(leaveForegroundRunnable, FOREGROUND_RELEASE_DELAY_MS);
        }
    }

    private void enterForegroundExecutionMode() {
        if (!hasActiveWork()) return;
        acquirePowerLocks();
        if (foreground) return;
        Notification notification = buildNotification();
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                startForeground(
                        NOTIFICATION_ID,
                        notification,
                        ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
                );
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
            foreground = true;
        } catch (RuntimeException error) {
            Log.w(TAG, "Unable to enter foreground execution mode", error);
        }
    }

    private void leaveForegroundGenerationMode() {
        if (hasActiveWork()) return;
        releasePowerLocks();
        if (foreground) {
            stopForeground(STOP_FOREGROUND_REMOVE);
            foreground = false;
        }
        stopWhenIdle();
    }

    private void stopWhenIdle() {
        if (boundClients == 0 && !hasActiveWork()) {
            stopSelf();
        }
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationChannel channel = new NotificationChannel(
                NOTIFICATION_CHANNEL_ID,
                getString(R.string.background_generation_channel),
                NotificationManager.IMPORTANCE_LOW
        );
        channel.setDescription(getString(R.string.background_generation_channel_description));
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager != null) manager.createNotificationChannel(channel);
    }

    private Notification buildNotification() {
        Intent openAppIntent = new Intent(this, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        int pendingIntentFlags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        PendingIntent contentIntent = PendingIntent.getActivity(
                this,
                0,
                openAppIntent,
                pendingIntentFlags
        );
        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(this, NOTIFICATION_CHANNEL_ID)
                : new Notification.Builder(this);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            builder.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
        }
        if (phoneUseStop != null) {
            PendingIntent stop = PendingIntent.getService(this, 1,
                    new Intent(this, BackgroundRuntimeService.class).setAction(STOP_PHONE_USE),
                    pendingIntentFlags);
            builder.setDeleteIntent(stop);
            builder.addAction(new Notification.Action.Builder(null, getString(R.string.phone_use_stop), stop).build());
        }
        return builder
                .setSmallIcon(R.drawable.ic_stat_renge)
                .setContentTitle(getString(phoneUseStop != null ? R.string.phone_use_active : R.string.background_generation_title))
                .setContentText(phoneUseStop != null ? null : getString(R.string.background_generation_message))
                .setContentIntent(contentIntent)
                .setCategory(Notification.CATEGORY_SERVICE)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .build();
    }

    @SuppressWarnings("deprecation")
    private void createPowerLocks() {
        PowerManager powerManager = (PowerManager) getSystemService(Context.POWER_SERVICE);
        if (powerManager != null) {
            wakeLock = powerManager.newWakeLock(
                    PowerManager.PARTIAL_WAKE_LOCK,
                    getPackageName() + ":conversation-generation"
            );
            wakeLock.setReferenceCounted(false);
        }

        WifiManager wifiManager = (WifiManager) getApplicationContext()
                .getSystemService(Context.WIFI_SERVICE);
        if (wifiManager != null) {
            int wifiMode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                    ? WifiManager.WIFI_MODE_FULL_LOW_LATENCY
                    : WifiManager.WIFI_MODE_FULL_HIGH_PERF;
            wifiLock = wifiManager.createWifiLock(
                    wifiMode,
                    getPackageName() + ":conversation-generation"
            );
            wifiLock.setReferenceCounted(false);
        }
    }

    @SuppressLint("WakelockTimeout")
    private void acquirePowerLocks() {
        try {
            if (wakeLock != null && !wakeLock.isHeld()) wakeLock.acquire();
            if (wifiLock != null && !wifiLock.isHeld()) wifiLock.acquire();
        } catch (RuntimeException error) {
            Log.w(TAG, "Unable to acquire a background generation lock", error);
        }
    }

    private void releasePowerLocks() {
        try {
            if (wifiLock != null && wifiLock.isHeld()) wifiLock.release();
            if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        } catch (RuntimeException error) {
            Log.w(TAG, "Unable to release a background generation lock", error);
        }
    }

    @Override
    public void onDestroy() {
        if (phoneUseStop != null) phoneUseStop.run();
        mainHandler.removeCallbacksAndMessages(null);
        releasePowerLocks();
        if (localWebServer != null) {
            localWebServer.stop();
            localWebServer = null;
        }
        super.onDestroy();
    }
}
