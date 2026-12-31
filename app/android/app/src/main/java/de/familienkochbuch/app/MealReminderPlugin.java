package de.familienkochbuch.app;

import android.Manifest;
import android.os.Build;

import androidx.core.app.NotificationManagerCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.util.Locale;

@CapacitorPlugin(
    name = "MealReminder",
    permissions = {
        @Permission(
            strings = { Manifest.permission.POST_NOTIFICATIONS },
            alias = "notifications"
        )
    }
)
public class MealReminderPlugin extends Plugin {

    @PluginMethod
    public void checkNotificationPermission(PluginCall call) {
        call.resolve(buildPermissionStatus());
    }

    @PluginMethod
    public void requestNotificationPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            call.resolve(buildPermissionStatus());
            return;
        }

        if (getPermissionState("notifications") == PermissionState.GRANTED) {
            call.resolve(buildPermissionStatus());
            return;
        }

        requestPermissionForAlias("notifications", call, "notificationPermissionCallback");
    }

    @PermissionCallback
    private void notificationPermissionCallback(PluginCall call) {
        call.resolve(buildPermissionStatus());
    }

    @PluginMethod
    public void syncScheduledReminders(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        JSArray reminders = call.getArray("reminders", new JSArray());

        int scheduledCount = MealReminderScheduler.syncReminders(
            getContext(),
            enabled,
            reminders
        );

        JSObject result = new JSObject();
        result.put("scheduledCount", scheduledCount);
        call.resolve(result);
    }

    @PluginMethod
    public void cancelAllReminders(PluginCall call) {
        MealReminderScheduler.cancelAll(getContext());
        JSObject result = new JSObject();
        result.put("scheduledCount", 0);
        call.resolve(result);
    }

    @PluginMethod
    public void syncPantryAlerts(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        JSArray alerts = call.getArray("reminders", new JSArray());

        int scheduledCount = MealReminderScheduler.syncPantryAlerts(
            getContext(),
            enabled,
            alerts
        );

        JSObject result = new JSObject();
        result.put("scheduledCount", scheduledCount);
        call.resolve(result);
    }

    @PluginMethod
    public void cancelPantryAlerts(PluginCall call) {
        MealReminderScheduler.cancelPantryAlerts(getContext());
        JSObject result = new JSObject();
        result.put("scheduledCount", 0);
        call.resolve(result);
    }

    private JSObject buildPermissionStatus() {
        String state;
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            boolean enabled = NotificationManagerCompat.from(getContext())
                .areNotificationsEnabled();
            state = enabled ? "granted" : "denied";
        } else {
            PermissionState permissionState = getPermissionState("notifications");
            state = permissionState.toString().toLowerCase(Locale.ROOT);
        }

        JSObject result = new JSObject();
        result.put("state", state);
        result.put("sdkInt", Build.VERSION.SDK_INT);
        return result;
    }
}
