package de.familienkochbuch.app;

import android.Manifest;
import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.HashMap;
import java.util.Iterator;
import java.util.Map;

/**
 * Persistente lokale Timer-Alarme via SharedPreferences + AlarmManager (RTC_WAKEUP).
 * Funktioniert ohne WLAN, bei geschlossener App, im Standby und nach einem Neustart.
 */
final class SharedTimerScheduler {

    static final String CHANNEL_TIMER_DONE = "shared_meal_timer_done";
    static final String EXTRA_OPEN_TIMERS = "open_timers";

    private static final String PREFS_NAME = "de.familienkochbuch.app.shared_timers";
    private static final String KEY_ACTIVE_TIMERS = "active_timers_v1";

    private SharedTimerScheduler() {}

    static boolean canScheduleExactAlarms(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            return true;
        }
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null) {
            return false;
        }
        return am.canScheduleExactAlarms();
    }

    static void ensureDoneNotificationChannel(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            return;
        }
        NotificationManager nm = context.getSystemService(NotificationManager.class);
        if (nm == null) {
            return;
        }
        NotificationChannel existing = nm.getNotificationChannel(CHANNEL_TIMER_DONE);
        if (existing != null) {
            return;
        }

        NotificationChannel channel = new NotificationChannel(
            CHANNEL_TIMER_DONE,
            "Abgelaufene Essens-Timer",
            NotificationManager.IMPORTANCE_HIGH
        );
        channel.setDescription("Benachrichtigungen, sobald ein Koch- oder Essens-Timer abgelaufen ist.");
        channel.enableVibration(true);
        Uri soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
        if (soundUri == null) {
            soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
        }
        if (soundUri != null) {
            AudioAttributes attrs = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ALARM)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build();
            channel.setSound(soundUri, attrs);
        }
        nm.createNotificationChannel(channel);
    }

    static int computeDoneNotificationId(String timerId) {
        return 0x20000000 | (timerId.hashCode() & 0x0FFFFFFF);
    }

    static int computeAlarmRequestCode(String timerId) {
        return 0x30000000 | (timerId.hashCode() & 0x0FFFFFFF);
    }

    static void upsertTimer(
        Context context,
        String timerId,
        String title,
        long remainingMs,
        long targetFinishedAtMs
    ) {
        if (context == null || timerId == null || timerId.trim().isEmpty()) {
            return;
        }
        String cleanId = timerId.trim();
        String cleanTitle = (title != null && !title.trim().isEmpty()) ? title.trim() : "Essens-Timer";
        long nowMs = System.currentTimeMillis();
        long effectiveTargetMs = targetFinishedAtMs > 0L
            ? targetFinishedAtMs
            : (remainingMs > 0L ? nowMs + remainingMs : 0L);

        if (effectiveTargetMs <= 0L) {
            cancelTimer(context, cleanId);
            return;
        }

        if (effectiveTargetMs <= nowMs) {
            removeFromPrefs(context, cleanId);
            cancelAlarmOnly(context, cleanId);
            postExpiredNotification(context, cleanId, cleanTitle);
            return;
        }

        // Frühere Benachrichtigung (z. B. vor Pausieren/Fortsetzen) entfernen
        dismissDoneNotification(context, cleanId);

        JSONObject map = loadTimerMap(context);
        try {
            JSONObject entry = new JSONObject();
            entry.put("timerId", cleanId);
            entry.put("title", cleanTitle);
            entry.put("targetFinishedAtMs", effectiveTargetMs);
            map.put(cleanId, entry);
            saveTimerMap(context, map);
        } catch (Exception ignored) {
            return;
        }

        scheduleAlarm(context, cleanId, cleanTitle, effectiveTargetMs);
    }

    static void cancelTimer(Context context, String timerId) {
        if (context == null || timerId == null || timerId.trim().isEmpty()) {
            return;
        }
        String cleanId = timerId.trim();
        removeFromPrefs(context, cleanId);
        cancelAlarmOnly(context, cleanId);
        dismissDoneNotification(context, cleanId);
    }

    static void markFiredAndRemove(Context context, String timerId) {
        if (context == null || timerId == null || timerId.trim().isEmpty()) {
            return;
        }
        String cleanId = timerId.trim();
        removeFromPrefs(context, cleanId);
        cancelAlarmOnly(context, cleanId);
    }

    static void syncAllTimers(Context context, JSONArray timersArray) {
        if (context == null) {
            return;
        }
        JSONObject previous = loadTimerMap(context);
        Map<String, Boolean> incomingIds = new HashMap<>();

        if (timersArray != null) {
            for (int i = 0; i < timersArray.length(); i++) {
                JSONObject item = timersArray.optJSONObject(i);
                if (item == null) continue;
                String id = item.optString("timerId", "").trim();
                if (!id.isEmpty()) {
                    incomingIds.put(id, Boolean.TRUE);
                }
            }
        }

        Iterator<String> keys = previous.keys();
        while (keys.hasNext()) {
            String oldId = keys.next();
            if (!incomingIds.containsKey(oldId)) {
                cancelAlarmOnly(context, oldId);
                dismissDoneNotification(context, oldId);
            }
        }

        JSONObject nextMap = new JSONObject();
        long nowMs = System.currentTimeMillis();

        if (timersArray != null) {
            for (int i = 0; i < timersArray.length(); i++) {
                JSONObject item = timersArray.optJSONObject(i);
                if (item == null) continue;
                String id = item.optString("timerId", "").trim();
                if (id.isEmpty()) continue;

                String title = item.optString("title", "Essens-Timer").trim();
                if (title.isEmpty()) title = "Essens-Timer";
                long remainingMs = item.optLong("remainingMs", 0L);
                long targetMs = item.optLong("targetFinishedAtMs", 0L);
                long effectiveTargetMs = targetMs > 0L
                    ? targetMs
                    : (remainingMs > 0L ? nowMs + remainingMs : 0L);

                if (effectiveTargetMs <= nowMs) {
                    cancelAlarmOnly(context, id);
                    continue;
                }

                try {
                    JSONObject entry = new JSONObject();
                    entry.put("timerId", id);
                    entry.put("title", title);
                    entry.put("targetFinishedAtMs", effectiveTargetMs);
                    nextMap.put(id, entry);
                    scheduleAlarm(context, id, title, effectiveTargetMs);
                } catch (Exception ignored) {
                    // Überspringen
                }
            }
        }

        saveTimerMap(context, nextMap);
    }

    static void reschedulePersisted(Context context) {
        if (context == null) {
            return;
        }
        JSONObject map = loadTimerMap(context);
        if (map.length() == 0) {
            return;
        }

        JSONObject nextMap = new JSONObject();
        long nowMs = System.currentTimeMillis();
        Iterator<String> keys = map.keys();

        while (keys.hasNext()) {
            String timerId = keys.next();
            JSONObject item = map.optJSONObject(timerId);
            if (item == null) continue;

            String title = item.optString("title", "Essens-Timer").trim();
            if (title.isEmpty()) title = "Essens-Timer";
            long targetMs = item.optLong("targetFinishedAtMs", 0L);

            if (targetMs <= 0L) {
                cancelAlarmOnly(context, timerId);
                continue;
            }

            if (targetMs <= nowMs) {
                cancelAlarmOnly(context, timerId);
                postExpiredNotification(context, timerId, title);
                continue;
            }

            try {
                nextMap.put(timerId, item);
                scheduleAlarm(context, timerId, title, targetMs);
            } catch (Exception ignored) {
                // Überspringen
            }
        }

        saveTimerMap(context, nextMap);
    }

    static void postExpiredNotification(Context context, String timerId, String title) {
        if (context == null) {
            return;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (
                ContextCompat.checkSelfPermission(
                    context,
                    Manifest.permission.POST_NOTIFICATIONS
                ) != PackageManager.PERMISSION_GRANTED
            ) {
                return;
            }
        }

        NotificationManagerCompat nm = NotificationManagerCompat.from(context);
        if (!nm.areNotificationsEnabled()) {
            return;
        }

        ensureDoneNotificationChannel(context);

        String safeTitle = (title != null && !title.trim().isEmpty()) ? title.trim() : "Essens-Timer";
        String safeId = (timerId != null && !timerId.trim().isEmpty())
            ? timerId.trim()
            : String.valueOf(System.currentTimeMillis());

        int notifId = computeDoneNotificationId(safeId);

        Intent launchIntent = new Intent(context, MainActivity.class);
        launchIntent.setFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK
                | Intent.FLAG_ACTIVITY_CLEAR_TOP
                | Intent.FLAG_ACTIVITY_SINGLE_TOP
        );
        launchIntent.putExtra(EXTRA_OPEN_TIMERS, true);

        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        PendingIntent contentIntent = PendingIntent.getActivity(context, notifId, launchIntent, piFlags);

        int smallIcon = context.getApplicationInfo().icon;
        if (smallIcon == 0) {
            smallIcon = android.R.drawable.ic_lock_idle_alarm;
        }

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_TIMER_DONE)
            .setSmallIcon(smallIcon)
            .setContentTitle(safeTitle + " ist fertig!")
            .setContentText("Essen ist fertig – tippe hier zum Öffnen.")
            .setStyle(new NotificationCompat.BigTextStyle().bigText(safeTitle + " ist fertig! Essen ist fertig."))
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(contentIntent);

        nm.notify(notifId, builder.build());
    }

    static void dismissDoneNotification(Context context, String timerId) {
        if (context == null || timerId == null || timerId.trim().isEmpty()) {
            return;
        }
        NotificationManagerCompat.from(context).cancel(computeDoneNotificationId(timerId.trim()));
    }

    private static void scheduleAlarm(
        Context context,
        String timerId,
        String title,
        long targetFinishedAtMs
    ) {
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null) {
            return;
        }

        PendingIntent pi = buildAlarmPendingIntent(
            context,
            timerId,
            title,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        if (pi == null) {
            return;
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            if (canScheduleExactAlarms(context)) {
                try {
                    am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, targetFinishedAtMs, pi);
                    return;
                } catch (SecurityException ignored) {
                    // Fallback auf ungenauere erlaubte Planung
                }
            }
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, targetFinishedAtMs, pi);
        } else {
            am.setExact(AlarmManager.RTC_WAKEUP, targetFinishedAtMs, pi);
        }
    }

    private static void cancelAlarmOnly(Context context, String timerId) {
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null) {
            return;
        }
        PendingIntent pi = buildAlarmPendingIntent(
            context,
            timerId,
            "",
            PendingIntent.FLAG_NO_CREATE | PendingIntent.FLAG_IMMUTABLE
        );
        if (pi != null) {
            am.cancel(pi);
            pi.cancel();
        }
    }

    private static PendingIntent buildAlarmPendingIntent(
        Context context,
        String timerId,
        String title,
        int flags
    ) {
        Intent i = new Intent(context, SharedTimerAlarmReceiver.class);
        i.setAction("de.familienkochbuch.app.ACTION_SHARED_TIMER_ALARM");
        i.putExtra(SharedTimerAlarmReceiver.EXTRA_TIMER_ID, timerId);
        i.putExtra(SharedTimerAlarmReceiver.EXTRA_TIMER_TITLE, title);
        return PendingIntent.getBroadcast(context, computeAlarmRequestCode(timerId), i, flags);
    }

    private static JSONObject loadTimerMap(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String raw = prefs.getString(KEY_ACTIVE_TIMERS, null);
        if (raw == null || raw.trim().isEmpty()) {
            return new JSONObject();
        }
        try {
            return new JSONObject(raw);
        } catch (Exception ignored) {
            return new JSONObject();
        }
    }

    private static void saveTimerMap(Context context, JSONObject map) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().putString(KEY_ACTIVE_TIMERS, map.toString()).apply();
    }

    private static void removeFromPrefs(Context context, String timerId) {
        JSONObject map = loadTimerMap(context);
        if (map.has(timerId)) {
            map.remove(timerId);
            saveTimerMap(context, map);
        }
    }
}
