package de.familienkochbuch.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

public class SharedTimerAlarmReceiver extends BroadcastReceiver {

    public static final String CHANNEL_TIMER_DONE = SharedTimerScheduler.CHANNEL_TIMER_DONE;
    public static final String EXTRA_TIMER_ID = "timer_id";
    public static final String EXTRA_TIMER_TITLE = "timer_title";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) {
            return;
        }

        String timerId = intent.getStringExtra(EXTRA_TIMER_ID);
        String title = intent.getStringExtra(EXTRA_TIMER_TITLE);
        if (title == null || title.trim().isEmpty()) {
            title = "Essens-Timer";
        }

        if (timerId != null && !timerId.trim().isEmpty()) {
            SharedTimerScheduler.markFiredAndRemove(context, timerId.trim());
        }

        SharedTimerScheduler.postExpiredNotification(context, timerId, title);

        if (TimerForegroundService.isServiceRunning()) {
            Intent stopIntent = new Intent(context, TimerForegroundService.class);
            stopIntent.setAction(TimerForegroundService.ACTION_TIMER_EXPIRED);
            stopIntent.putExtra(EXTRA_TIMER_ID, timerId);
            try {
                context.startService(stopIntent);
            } catch (Exception ignored) {}
        }
    }
}
