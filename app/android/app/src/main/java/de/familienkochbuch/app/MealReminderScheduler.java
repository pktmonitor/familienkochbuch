package de.familienkochbuch.app;

import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

final class MealReminderScheduler {

    static final String CHANNEL_ID = "familienkochbuch_meal_reminders";
    private static final String PREFS_NAME = "de.familienkochbuch.app.meal_reminders";
    private static final String KEY_REMINDERS_JSON = "scheduled_reminders_v1";
    private static final String KEY_ACTIVE_IDS_JSON = "scheduled_reminder_ids_v1";
    private static final String KEY_PANTRY_ALERTS_JSON = "scheduled_pantry_alerts_v1";
    private static final String KEY_PANTRY_ACTIVE_IDS_JSON = "scheduled_pantry_alert_ids_v1";
    private static final int PANTRY_NOTIFICATION_ID_OFFSET = 100000000;

    private MealReminderScheduler() {}

    static void ensureNotificationChannel(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            return;
        }

        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null) {
            return;
        }

        NotificationChannel existing = manager.getNotificationChannel(CHANNEL_ID);
        if (existing != null) {
            return;
        }

        NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID,
            "Essensplanung",
            NotificationManager.IMPORTANCE_DEFAULT
        );
        channel.setDescription("Lokale Erinnerungen an geplante Gerichte im Wochenplan.");
        manager.createNotificationChannel(channel);
    }

    static int syncReminders(Context context, boolean enabled, JSONArray remindersArray) {
        cancelAll(context);

        if (!enabled || remindersArray == null || remindersArray.length() == 0) {
            return 0;
        }

        AlarmManager alarmManager =
            (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarmManager == null) {
            return 0;
        }

        ensureNotificationChannel(context);

        long nowMs = System.currentTimeMillis();
        JSONArray storedReminders = new JSONArray();
        JSONArray storedIds = new JSONArray();
        int scheduledCount = 0;

        for (int i = 0; i < remindersArray.length(); i++) {
            JSONObject item = remindersArray.optJSONObject(i);
            if (item == null) continue;

            String date = item.optString("date", "").trim();
            String title = item.optString("title", "Familienkochbuch").trim();
            String body = item.optString("body", "").trim();
            long triggerAtMs = item.optLong("triggerAtMs", -1L);

            if (date.isEmpty() || body.isEmpty() || triggerAtMs <= nowMs) {
                continue;
            }

            if (title.isEmpty()) {
                title = "Familienkochbuch";
            }

            int notificationId = computeNotificationId(date);
            scheduleSingleAlarm(
                context,
                alarmManager,
                notificationId,
                date,
                title,
                body,
                triggerAtMs
            );

            JSONObject persisted = new JSONObject();
            try {
                persisted.put("date", date);
                persisted.put("title", title);
                persisted.put("body", body);
                persisted.put("triggerAtMs", triggerAtMs);
                storedReminders.put(persisted);
                storedIds.put(notificationId);
                scheduledCount++;
            } catch (Exception ignored) {
                // Ungültige Einträge überspringen
            }
        }

        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit()
            .putString(KEY_REMINDERS_JSON, storedReminders.toString())
            .putString(KEY_ACTIVE_IDS_JSON, storedIds.toString())
            .apply();

        return scheduledCount;
    }

    static int syncPantryAlerts(Context context, boolean enabled, JSONArray alertsArray) {
        cancelPantryAlerts(context);

        if (!enabled || alertsArray == null || alertsArray.length() == 0) {
            return 0;
        }

        AlarmManager alarmManager =
            (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarmManager == null) {
            return 0;
        }

        ensureNotificationChannel(context);

        long nowMs = System.currentTimeMillis();
        JSONArray storedAlerts = new JSONArray();
        JSONArray storedIds = new JSONArray();
        int scheduledCount = 0;

        for (int i = 0; i < alertsArray.length(); i++) {
            JSONObject item = alertsArray.optJSONObject(i);
            if (item == null) continue;

            String date = item.optString("date", "").trim();
            String title = item.optString("title", "Vorratsprüfung").trim();
            String body = item.optString("body", "").trim();
            long triggerAtMs = item.optLong("triggerAtMs", -1L);

            if (date.isEmpty() || body.isEmpty() || triggerAtMs <= nowMs) {
                continue;
            }

            if (title.isEmpty()) {
                title = "Vorratsprüfung";
            }

            int notificationId = PANTRY_NOTIFICATION_ID_OFFSET + computeNotificationId(date);
            scheduleSingleAlarm(
                context,
                alarmManager,
                notificationId,
                date,
                title,
                body,
                triggerAtMs
            );

            JSONObject persisted = new JSONObject();
            try {
                persisted.put("date", date);
                persisted.put("title", title);
                persisted.put("body", body);
                persisted.put("triggerAtMs", triggerAtMs);
                storedAlerts.put(persisted);
                storedIds.put(notificationId);
                scheduledCount++;
            } catch (Exception ignored) {
                // Ungültige Einträge überspringen
            }
        }

        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit()
            .putString(KEY_PANTRY_ALERTS_JSON, storedAlerts.toString())
            .putString(KEY_PANTRY_ACTIVE_IDS_JSON, storedIds.toString())
            .apply();

        return scheduledCount;
    }

    static void cancelPantryAlerts(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        AlarmManager alarmManager =
            (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);

        List<Integer> ids = new ArrayList<>();
        String rawIds = prefs.getString(KEY_PANTRY_ACTIVE_IDS_JSON, null);
        if (rawIds != null && !rawIds.isEmpty()) {
            try {
                JSONArray array = new JSONArray(rawIds);
                for (int i = 0; i < array.length(); i++) {
                    ids.add(array.optInt(i, 0));
                }
            } catch (Exception ignored) {
                // Ignorieren
            }
        }

        if (alarmManager != null) {
            for (Integer id : ids) {
                if (id == null || id == 0) continue;
                PendingIntent pi = buildBroadcastPendingIntent(
                    context,
                    id,
                    "",
                    "",
                    "",
                    PendingIntent.FLAG_NO_CREATE | PendingIntent.FLAG_IMMUTABLE
                );
                if (pi != null) {
                    alarmManager.cancel(pi);
                    pi.cancel();
                }
            }
        }

        prefs.edit()
            .remove(KEY_PANTRY_ALERTS_JSON)
            .remove(KEY_PANTRY_ACTIVE_IDS_JSON)
            .apply();
    }

    static void reschedulePersisted(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String raw = prefs.getString(KEY_REMINDERS_JSON, null);
        if (raw != null && !raw.trim().isEmpty()) {
            try {
                JSONArray array = new JSONArray(raw);
                syncReminders(context, true, array);
            } catch (Exception ignored) {
                // Beschädigte Alarmeinträge nicht abstürzen lassen
            }
        }

        String rawPantry = prefs.getString(KEY_PANTRY_ALERTS_JSON, null);
        if (rawPantry != null && !rawPantry.trim().isEmpty()) {
            try {
                JSONArray array = new JSONArray(rawPantry);
                syncPantryAlerts(context, true, array);
            } catch (Exception ignored) {
                // Beschädigte Vorratshinweise nicht abstürzen lassen
            }
        }
    }

    static void cancelAll(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        AlarmManager alarmManager =
            (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);

        List<Integer> ids = new ArrayList<>();
        String rawIds = prefs.getString(KEY_ACTIVE_IDS_JSON, null);
        if (rawIds != null && !rawIds.isEmpty()) {
            try {
                JSONArray array = new JSONArray(rawIds);
                for (int i = 0; i < array.length(); i++) {
                    ids.add(array.optInt(i, 0));
                }
            } catch (Exception ignored) {
                // Ignorieren
            }
        }

        if (alarmManager != null) {
            for (Integer id : ids) {
                if (id == null || id == 0) continue;
                PendingIntent pi = buildBroadcastPendingIntent(
                    context,
                    id,
                    "",
                    "",
                    "",
                    PendingIntent.FLAG_NO_CREATE | PendingIntent.FLAG_IMMUTABLE
                );
                if (pi != null) {
                    alarmManager.cancel(pi);
                    pi.cancel();
                }
            }
        }

        prefs.edit()
            .remove(KEY_REMINDERS_JSON)
            .remove(KEY_ACTIVE_IDS_JSON)
            .apply();
    }

    private static void scheduleSingleAlarm(
        Context context,
        AlarmManager alarmManager,
        int notificationId,
        String date,
        String title,
        String body,
        long triggerAtMs
    ) {
        PendingIntent pendingIntent = buildBroadcastPendingIntent(
            context,
            notificationId,
            date,
            title,
            body,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        if (pendingIntent == null) return;

        alarmManager.setAndAllowWhileIdle(
            AlarmManager.RTC_WAKEUP,
            triggerAtMs,
            pendingIntent
        );
    }

    private static PendingIntent buildBroadcastPendingIntent(
        Context context,
        int notificationId,
        String date,
        String title,
        String body,
        int flags
    ) {
        Intent intent = new Intent(context, MealReminderReceiver.class);
        intent.setAction("de.familienkochbuch.app.ACTION_MEAL_REMINDER");
        intent.putExtra("notificationId", notificationId);
        intent.putExtra("date", date);
        intent.putExtra("title", title);
        intent.putExtra("body", body);

        return PendingIntent.getBroadcast(context, notificationId, intent, flags);
    }

    static int computeNotificationId(String date) {
        String digits = date.replace("-", "");
        try {
            int parsed = Integer.parseInt(digits);
            if (parsed > 0) {
                return parsed;
            }
        } catch (NumberFormatException ignored) {
            // Fallback
        }
        return Math.max(1000, Math.abs(date.hashCode()));
    }
}
