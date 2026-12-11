# ADR-002: Lokaler WLAN-Transport über NsdManager, Wi-Fi-Socket-Binding und TLS 1.3 (mTLS)

- **Status:** Vorgeschlagen (Phase 3 Architekturplanung)
- **Datum:** 2026-12-10
- **Bezug:** `docs/14_SYNC_TIMER_ARCHITECTURE.md` (Abschnitt 3, 7 & 8)

## Kontext
Familiengeräte müssen sich im selben lokalen WLAN ohne zentrale Infrastruktur finden und direkt miteinander kommunizieren, während Datenübertragungen über Mobilfunk, Cloud oder öffentliche Internetserver strikt verboten sind. Die App nutzt aktuell `minSdkVersion = 24` und `targetSdkVersion = 36` (`app/android/variables.gradle`).

## Entscheidung
1. **Lokale Dienstsuche:** Nutzung der systemeigenen Android-API `android.net.nsd.NsdManager` (mDNS, Typ `_famkochbuch._tcp.`) mit serialisierter Resolve-Warteschlange (für API < 34) bzw. `registerServiceInfoCallback` (API 34+), ergänzt um einen optionalen manuellen LAN-IP-Einstieg.
2. **Strikte WLAN-Bindung:** Jeder Socket wird über `ConnectivityManager` explizit an das aktive `Network` mit `NetworkCapabilities.TRANSPORT_WIFI` (`network.bindSocket(...)`) gebunden. Ziel-IPs werden vor Verbindungsaufbau auf private/lokale Adressbereiche (RFC1918 / Link-Local / ULA) geprüft.
3. **Transportverschlüsselung:** Direkte TCP-Verbindung mit **TLS 1.3** und gegenseitiger Zertifikatsauthentifizierung (**mTLS**).
4. **Umgang mit TLS 1.3 auf `minSdkVersion 24`:** Da Androids Plattform-JSSE TLS 1.3 erst ab **API 29 (Android 10)** nativ bereitstellt, werden vor Implementierung zwei Optionen gegeneinander abgewogen:
   - *Option 1 (bevorzugt, falls Android 7–9 weiterhin unterstützt werden soll):* Einbindung von `org.conscrypt:conscrypt-android` als geprüfter TLS-1.3-Security-Provider (nach Lizenz-, APK-Größen- und Manifestprüfung).
   - *Option 2:* Anheben von `minSdkVersion` auf `29` (Android 10+), sofern alle Familiengeräte mindestens Android 10 nutzen.

## Betrachtete Alternativen
- **Wi-Fi Direct / Nearby Connections:** Verworfen als Primärtransport, da Wi-Fi Direct oft das bestehende Heim-WLAN trennt und Android-Berechtigungen (`NEARBY_WIFI_DEVICES` / Standort) sowie starke Herstellerabweichungen erfordert.
- **Unverschlüsseltes HTTP oder WebSockets im LAN:** Verworfen wegen fehlender Vertraulichkeit und fehlender gegenseitiger Geräteauthentifizierung im gemeinsamen Heim-/Gäste-WLAN.

## Konsequenzen
- **Positiv:** Keine Internet- oder Cloud-Verbindung nötig; Mobilfunk-Leakage durch Kernel-Socket-Bindung technisch ausgeschlossen; kein Standortrecht für mDNS erforderlich.
- **Negativ / Risiko:** Einige Heim-Router mit aktiver *AP-/Client-Isolation* unterbinden direkten Gerät-zu-Gerät-Verkehr im WLAN; eine klare Diagnosemeldung in der App muss darauf hinweisen.
