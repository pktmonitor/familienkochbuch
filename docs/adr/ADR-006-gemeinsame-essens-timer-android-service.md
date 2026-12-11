# ADR-006: Gemeinsame Essens-Timer über Restzeit-Synchronisierung und nativen Android-Service

- **Status:** Vorgeschlagen (Phase 3 Architekturplanung)
- **Datum:** 2026-12-10
- **Bezug:** `docs/14_SYNC_TIMER_ARCHITECTURE.md` (Abschnitt 5.3 & 6.3)

## Kontext
Essens-Timer (z. B. Nudelwasser, Backofen, Ruhezeit) sollen zwischen Familiengeräten im selben WLAN geteilt werden, sodass mehrere Personen denselben Timer starten, pausieren, zurücksetzen oder stoppen können und auf ihren eigenen Geräten lokal benachrichtigt werden. Gleichzeitig können Smartphone-Systemuhren leicht voneinander abweichen, das WLAN während des Kochens kurz abreißen und Android-Stromsparmechanismen (Doze / Hintergrundbeschränkungen) ungeschützte JS-Intervalle anhalten.

## Entscheidung
1. **Sync der verbleibenden Restzeit (`remainingMs`) statt absoluter Wanduhr-Zielzeit:**
   - Ein `shared_timers`-Delta überträgt bei Start, Pause, Fortsetzen oder Anpassung `state`, `duration_ms`, `remaining_ms`, `hlc_ts` und `updated_by_device_id` (optional ergänzt um einfache lokale LAN-RTT-Halbierung beim direkten Peer-Austausch).
   - Jedes empfangende Gerät berechnet lokal anhand seiner eigenen monotonen Hardware-Uhr (`SystemClock.elapsedRealtime() + remainingMs`) den Ziel-Monotonwert. Dadurch verfälschen verstellte Systemuhren zwischen zwei Handys den Timer nicht.
2. **Unabhängiger lokaler Weiterlauf bei WLAN-Verlust:**
   - Sobald ein Timer synchronisiert wurde, laufen Countdown, verbleibende Anzeige und Fertig-Auslösung vollständig autark auf jedem teilnehmenden Gerät weiter – auch wenn das WLAN getrennt wird, ein Gerät den Raum verlässt oder das Ursprungsgerät ausgeschaltet wird.
3. **Nativer Android-`TimerForegroundService` + exakte Wecker:**
   - Die Countdown-Überwachung und lokale Fertig-Benachrichtigung laufen nicht über fragiles WebView-`setInterval`, sondern über ein natives Android-Plugin mit:
     - `ForegroundService` (laufende lokale Status-Benachrichtigung mit Restzeit und Stop/Pause-Aktion, verhindert Beenden im Hintergrund),
     - `AlarmManager` (`setExactAndAllowWhileIdle` bzw. Prüfung von `setAlarmClock` / `SCHEDULE_EXACT_ALARM` auf API 31+), damit der Fertig-Ton/-Vibration auch im tiefen Doze-Modus pünktlich auslöst,
     - Wiederherstellung laufender Timer nach Geräte-Neustart (`RECEIVE_BOOT_COMPLETED`, analog bestehendem `MealReminderBootReceiver`).
4. **Konfliktlösung bei paralleler Timer-Steuerung:**
   - Pause, Fortsetzen, Verlängern und Stoppen tragen `(hlc_ts, updated_by_device_id)`. Kommt bei getrenntem WLAN später ein verspätetes Update herein, gewinnt deterministisch das neuere logische Event; ist der Timer bereits abgelaufen, bleibt `completed` stabil.

## Betrachtete Alternativen
- **Absoluten UTC-Endzeitstempel (`targetEpochMs`) direkt übernehmen:** Verworfen, da wenige Sekunden bis Minuten Uhrzeitdrift zwischen Familiengeräten die Restzeit sichtbar verfälschen.
- **Reines JavaScript-Timing in der WebView:** Verworfen, weil Android die WebView bei ausgeschaltetem Bildschirm oder App-Wechsel pausiert bzw. beendet.

## Konsequenzen
- **Positiv:** Zuverlässige, vom WLAN-Abbruch unabhängige Countdowns und pünktliche Fertig-Benachrichtigungen auch bei gesperrtem Gerät.
- **Negativ / Risiko:** Erfordert zusätzliche Android-Manifest-Berechtigungen (`FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_*`, ggf. `SCHEDULE_EXACT_ALARM` / Nutzerfreigabe ab Android 14 bzw. `setAlarmClock`-Abwägung) und reale Gerätetests unter Doze-Bedingungen.
