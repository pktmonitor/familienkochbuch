package de.familienkochbuch.app;

import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "SharedTimer")
public class SharedTimerPlugin extends Plugin {

    @PluginMethod
    public void startOrUpdateLocalTimer(PluginCall call) {
        String timerId = call.getString("timerId");
        String title = call.getString("title", "Essens-Timer");
        long remainingMs = call.getLong("remainingMs", 0L);
        long targetFinishedAtMs = call.getLong("targetFinishedAtMs", 0L);

        if (timerId == null || timerId.trim().isEmpty()) {
            call.reject("Timer-ID fehlt.", "INVALID_INPUT");
            return;
        }

        String cleanId = timerId.trim();
        SharedTimerScheduler.upsertTimer(
            getContext(),
            cleanId,
            title,
            remainingMs,
            targetFinishedAtMs
        );

        long effectiveTargetMs = targetFinishedAtMs > 0L
            ? targetFinishedAtMs
            : (remainingMs > 0L ? System.currentTimeMillis() + remainingMs : 0L);

        Intent intent = new Intent(getContext(), TimerForegroundService.class);
        if (effectiveTargetMs > System.currentTimeMillis()) {
            intent.setAction(TimerForegroundService.ACTION_UPSERT_TIMER);
            intent.putExtra(TimerForegroundService.EXTRA_TIMER_ID, cleanId);
            intent.putExtra(TimerForegroundService.EXTRA_TIMER_TITLE, title);
            intent.putExtra(TimerForegroundService.EXTRA_REMAINING_MS, remainingMs);
            intent.putExtra(TimerForegroundService.EXTRA_TARGET_FINISHED_AT_MS, effectiveTargetMs);
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    getContext().startForegroundService(intent);
                } else {
                    getContext().startService(intent);
                }
            } catch (Exception ignored) {}
        } else if (TimerForegroundService.isServiceRunning()) {
            intent.setAction(TimerForegroundService.ACTION_CANCEL_TIMER);
            intent.putExtra(TimerForegroundService.EXTRA_TIMER_ID, cleanId);
            try {
                getContext().startService(intent);
            } catch (Exception ignored) {}
        }
        call.resolve();
    }

    @PluginMethod
    public void cancelLocalTimer(PluginCall call) {
        String timerId = call.getString("timerId");
        if (timerId == null || timerId.trim().isEmpty()) {
            call.resolve();
            return;
        }
        String cleanId = timerId.trim();
        SharedTimerScheduler.cancelTimer(getContext(), cleanId);

        if (TimerForegroundService.isServiceRunning()) {
            Intent intent = new Intent(getContext(), TimerForegroundService.class);
            intent.setAction(TimerForegroundService.ACTION_CANCEL_TIMER);
            intent.putExtra(TimerForegroundService.EXTRA_TIMER_ID, cleanId);
            try {
                getContext().startService(intent);
            } catch (Exception ignored) {}
        }
        call.resolve();
    }

    @PluginMethod
    public void syncAllLocalTimers(PluginCall call) {
        JSArray timers = call.getArray("timers", new JSArray());
        SharedTimerScheduler.syncAllTimers(getContext(), timers);

        if (timers.length() > 0 || TimerForegroundService.isServiceRunning()) {
            Intent intent = new Intent(getContext(), TimerForegroundService.class);
            intent.setAction(TimerForegroundService.ACTION_SYNC_TIMERS);
            intent.putExtra(TimerForegroundService.EXTRA_TIMERS_JSON, timers.toString());
            try {
                if (timers.length() > 0 && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    getContext().startForegroundService(intent);
                } else {
                    getContext().startService(intent);
                }
            } catch (Exception ignored) {}
        }
        call.resolve();
    }

    @PluginMethod
    public void checkExactAlarmPermission(PluginCall call) {
        JSObject res = new JSObject();
        res.put("granted", SharedTimerScheduler.canScheduleExactAlarms(getContext()));
        call.resolve(res);
    }

    @PluginMethod
    public void requestExactAlarmPermission(PluginCall call) {
        if (
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
                && !SharedTimerScheduler.canScheduleExactAlarms(getContext())
                && getActivity() != null
        ) {
            try {
                Intent settingsIntent = new Intent(
                    Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM,
                    Uri.parse("package:" + getContext().getPackageName())
                );
                getActivity().startActivity(settingsIntent);
            } catch (Exception ignored) {}
        }
        JSObject res = new JSObject();
        res.put("granted", SharedTimerScheduler.canScheduleExactAlarms(getContext()));
        call.resolve(res);
    }
}
