package de.familienkochbuch.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;

import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.HashSet;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Optionaler lokaler Foreground-Service für eine laufende Live-Anzeige in der Statusleiste.
 * Die eigentliche Weckfunktion übernimmt unabhängig davon SharedTimerScheduler per RTC_WAKEUP.
 */
public class TimerForegroundService extends Service {

    public static final String CHANNEL_TIMER_ACTIVE = "shared_meal_timer_running";
    public static final String ACTION_UPSERT_TIMER = "de.familienkochbuch.app.TIMER_UPSERT";
    public static final String ACTION_CANCEL_TIMER = "de.familienkochbuch.app.TIMER_CANCEL";
    public static final String ACTION_TIMER_EXPIRED = "de.familienkochbuch.app.TIMER_EXPIRED";
    public static final String ACTION_SYNC_TIMERS = "de.familienkochbuch.app.TIMER_SYNC_ALL";

    public static final String EXTRA_TIMER_ID = "timer_id";
    public static final String EXTRA_TIMER_TITLE = "timer_title";
    public static final String EXTRA_REMAINING_MS = "remaining_ms";
    public static final String EXTRA_TARGET_FINISHED_AT_MS = "target_finished_at_ms";
    public static final String EXTRA_TIMERS_JSON = "timers_json";

    private static final int NOTIFICATION_ID = 41801;
    private static volatile boolean serviceRunning = false;

    static boolean isServiceRunning() {
        return serviceRunning;
    }

    private static final class ActiveCountdown {
        final String id;
        final String title;
        final long targetFinishedAtMs;

        ActiveCountdown(String id, String title, long targetFinishedAtMs) {
            this.id = id;
            this.title = title;
            this.targetFinishedAtMs = targetFinishedAtMs;
        }
    }

    private final Map<String, ActiveCountdown> activeTimers = new ConcurrentHashMap<>();
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable ticker = new Runnable() {
        @Override
        public void run() {
            updateForegroundNotification();
            if (!activeTimers.isEmpty()) {
                handler.postDelayed(this, 1000L);
            } else {
                stopServiceCleanly();
            }
        }
    };

    @Override
    public void onCreate() {
        super.onCreate();
        serviceRunning = true;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        serviceRunning = true;
        if (intent == null) {
            if (activeTimers.isEmpty()) {
                stopServiceCleanly();
            }
            return START_NOT_STICKY;
        }

        String action = intent.getAction();

        if (ACTION_UPSERT_TIMER.equals(action)) {
            String timerId = intent.getStringExtra(EXTRA_TIMER_ID);
            String title = intent.getStringExtra(EXTRA_TIMER_TITLE);
            long remainingMs = intent.getLongExtra(EXTRA_REMAINING_MS, 0L);
            long targetMs = intent.getLongExtra(EXTRA_TARGET_FINISHED_AT_MS, 0L);
            long effectiveTargetMs = targetMs > 0L
                ? targetMs
                : (remainingMs > 0L ? System.currentTimeMillis() + remainingMs : 0L);

            if (timerId != null && effectiveTargetMs > System.currentTimeMillis()) {
                activeTimers.put(
                    timerId,
                    new ActiveCountdown(timerId, title != null ? title : "Essens-Timer", effectiveTargetMs)
                );
                startForeground(NOTIFICATION_ID, buildNotification());
                handler.removeCallbacks(ticker);
                handler.post(ticker);
            }
        } else if (ACTION_CANCEL_TIMER.equals(action) || ACTION_TIMER_EXPIRED.equals(action)) {
            String timerId = intent.getStringExtra(EXTRA_TIMER_ID);
            if (timerId != null) {
                activeTimers.remove(timerId);
            }
            if (activeTimers.isEmpty()) {
                stopServiceCleanly();
            } else {
                updateForegroundNotification();
            }
        } else if (ACTION_SYNC_TIMERS.equals(action)) {
            String rawJson = intent.getStringExtra(EXTRA_TIMERS_JSON);
            applySyncedTimersJson(rawJson);
            if (activeTimers.isEmpty()) {
                stopServiceCleanly();
            } else {
                startForeground(NOTIFICATION_ID, buildNotification());
                handler.removeCallbacks(ticker);
                handler.post(ticker);
            }
        }

        return START_NOT_STICKY;
    }

    private void applySyncedTimersJson(@Nullable String rawJson) {
        if (rawJson == null || rawJson.trim().isEmpty()) {
            activeTimers.clear();
            return;
        }
        try {
            JSONArray array = new JSONArray(rawJson);
            Set<String> keepIds = new HashSet<>();
            long now = System.currentTimeMillis();
            for (int i = 0; i < array.length(); i++) {
                JSONObject item = array.optJSONObject(i);
                if (item == null) continue;
                String id = item.optString("timerId", "").trim();
                String title = item.optString("title", "Essens-Timer").trim();
                long remainingMs = item.optLong("remainingMs", 0L);
                long targetMs = item.optLong("targetFinishedAtMs", 0L);
                long effectiveTargetMs = targetMs > 0L
                    ? targetMs
                    : (remainingMs > 0L ? now + remainingMs : 0L);
                if (!id.isEmpty() && effectiveTargetMs > now) {
                    keepIds.add(id);
                    activeTimers.put(
                        id,
                        new ActiveCountdown(id, title.isEmpty() ? "Essens-Timer" : title, effectiveTargetMs)
                    );
                }
            }
            for (String existingId : new HashSet<>(activeTimers.keySet())) {
                if (!keepIds.contains(existingId)) {
                    activeTimers.remove(existingId);
                }
            }
        } catch (Exception ignored) {
            // Unverändert lassen bei ungültigem JSON
        }
    }

    private void updateForegroundNotification() {
        long now = System.currentTimeMillis();
        for (ActiveCountdown t : activeTimers.values()) {
            if (t.targetFinishedAtMs <= now) {
                activeTimers.remove(t.id);
            }
        }
        if (activeTimers.isEmpty()) {
            return;
        }
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            nm.notify(NOTIFICATION_ID, buildNotification());
        }
    }

    private Notification buildNotification() {
        ensureChannel();
        long now = System.currentTimeMillis();
        ActiveCountdown next = null;
        for (ActiveCountdown c : activeTimers.values()) {
            if (next == null || c.targetFinishedAtMs < next.targetFinishedAtMs) {
                next = c;
            }
        }
        String text = "Timer läuft";
        if (next != null) {
            long remSec = Math.max(0L, (next.targetFinishedAtMs - now + 999L) / 1000L);
            long min = remSec / 60L;
            long sec = remSec % 60L;
            String extra = activeTimers.size() > 1 ? " (+ " + (activeTimers.size() - 1) + " weitere)" : "";
            text = String.format(Locale.GERMANY, "%s: %02d:%02d%s", next.title, min, sec, extra);
        }

        Intent launchIntent = new Intent(this, MainActivity.class);
        launchIntent.setFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK
                | Intent.FLAG_ACTIVITY_CLEAR_TOP
                | Intent.FLAG_ACTIVITY_SINGLE_TOP
        );
        launchIntent.putExtra(SharedTimerScheduler.EXTRA_OPEN_TIMERS, true);
        PendingIntent contentIntent = PendingIntent.getActivity(
            this,
            NOTIFICATION_ID,
            launchIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        int smallIcon = getApplicationInfo().icon;
        if (smallIcon == 0) {
            smallIcon = android.R.drawable.ic_lock_idle_alarm;
        }

        return new NotificationCompat.Builder(this, CHANNEL_TIMER_ACTIVE)
            .setSmallIcon(smallIcon)
            .setContentTitle("Familienkochbuch Essens-Timer")
            .setContentText(text)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setContentIntent(contentIntent)
            .build();
    }

    private void ensureChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null && nm.getNotificationChannel(CHANNEL_TIMER_ACTIVE) == null) {
                NotificationChannel ch = new NotificationChannel(
                    CHANNEL_TIMER_ACTIVE,
                    "Laufende Essens-Timer",
                    NotificationManager.IMPORTANCE_LOW
                );
                nm.createNotificationChannel(ch);
            }
        }
    }

    private void stopServiceCleanly() {
        handler.removeCallbacks(ticker);
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    @Override
    public void onDestroy() {
        serviceRunning = false;
        handler.removeCallbacks(ticker);
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
