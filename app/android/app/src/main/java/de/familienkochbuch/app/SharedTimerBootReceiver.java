package de.familienkochbuch.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * Stellt aktive Essens-Timer nach einem Smartphone-Neustart, App-Update oder
 * einer Änderung der Systemzeit/Zeitzone wieder her.
 */
public class SharedTimerBootReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) {
            return;
        }

        String action = intent.getAction();
        if (
            Intent.ACTION_BOOT_COMPLETED.equals(action)
                || Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)
                || Intent.ACTION_TIME_CHANGED.equals(action)
                || Intent.ACTION_TIMEZONE_CHANGED.equals(action)
        ) {
            SharedTimerScheduler.reschedulePersisted(context);
        }
    }
}
