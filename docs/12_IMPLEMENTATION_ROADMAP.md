# 12 – Implementierungsreihenfolge

Diese Roadmap beschreibt die Reihenfolge. Ziel bleibt der gesamte definierte Umfang von Version 1.0.

## Phase 0 – Geräte- und Toolprüfung

- Smartphone-Modell/Android-Version erfassen.
- Linux-Distribution erfassen.
- Node.js, Android Studio und Android SDK prüfen.
- Ollama und lokales Coding-Modell testen.
- Git initialisieren.
- Projektordner und Dokumentation ins Repo aufnehmen.

**Ergebnis:** reproduzierbare Entwicklungsumgebung.

## Phase 1 – Technik-Prototyp

- Capacitor-Projekt mit Vue/TypeScript aufsetzen.
- Android-App im Emulator und auf echtem Gerät starten.
- SQLite-Plugin-Kandidaten testen.
- Daten speichern, App schließen, neu starten, Daten wieder lesen.
- App-Manifest prüfen: keine unerwarteten Berechtigungen (nur lokale Offline-/WLAN-Ziele gemäß Freigabe).
- Dateispeicherung und Fotoauswahl testen.
- SQLCipher- und Keystore-Prototyp evaluieren.

**Ergebnis:** Entscheidung für Framework-/Pluginversionen und Security-Design.

## Phase 2 – Grundgerüst und Designsystem

- Navigation und Seitenrahmen.
- warme Farbpalette, Typografie, Tokens.
- responsive Komponenten.
- Darstellungseinstellungen.
- Basis für Tests und Fehlerbehandlung.

**Ergebnis:** navigierbare App mit finaler Designgrundlage.

## Phase 3 – Datenbank und Rezepte

- Migrationen und Repositories.
- Rezept-CRUD.
- Zutaten, Einheiten, Schritte und Fotos.
- Suche, Filter, Favoriten.
- Portionsskalierung mit ausdrücklich bestätigbarer Übernahme als neuer Rezeptstandard (Unit-Tests vorhanden; Android-Gerätetest offen).
- PDF-Export.

**Ergebnis:** vollständige Rezeptverwaltung.

## Phase 4 – Familie und Wochenplanung

- Familienmitglieder.
- Vorlieben.
- Wochenplan mit drei Slots je Tag.
- Drei-Tage-Fenster mit Gesten und Pfeilen.
- Portionen je Plan-Eintrag.

**Ergebnis:** manuelle Essensplanung.

## Phase 5 – Shuffle und Kochhistorie

- Zufallslogik.
- A/B/C-Vorschläge.
- Kategorie separat neu mischen.
- Annahme/Sperren bestätigter Vorschläge.
- Wochen-Shuffle mit Einzelbestätigung.
- Gekocht-Markierung, Historie und Rückgängigmachen.

**Ergebnis:** Planung und Kochhistorie verbunden.

## Phase 6 – Vorrat

- Lagerort-Hierarchie.
- Vorratseinträge und Mengen.
- Produkt- und Lagerortfotos.
- Suche und Filter.

**Ergebnis:** digitale Vorratsübersicht.

## Phase 7 – Sicherheit, Import/Export und Backup

- finaler Verschlüsselungspfad.
- passwortgeschütztes Exportformat.
- selektiver Rezeptexport.
- Importvorschau und Konfliktregeln.
- vollständiges manuelles Backup/Restore.
- PDF- und Medienprüfung.

**Ergebnis:** Datenaustausch und Wiederherstellung.

## Phase 8 – Update- und Qualitätssicherung

- Migrationstest über Versionen.
- Update der installierten APK.
- Offline-first-, Manifest- und Backup-Test.
- UI-Tests bei verschiedenen Schrift- und Displaygrößen.
- Fehlerbehebung und Release-Checkliste.

**Ergebnis:** freigabefähige Version 1.0 APK.

## Phase 9 – Dezentrale WLAN-Synchronisierung und gemeinsame Essens-Timer *(im Quellcode umgesetzt, Zwei-Geräte-Android-Tests offen)*

- Schema-Migration (v12/v13) für UUIDs, Tombstones, Hybrid Logical Clocks, Geräteregister, Outbox/Conflicts und `shared_timers`.
- Natives Android-Plugin (`LanSyncPlugin`, `LanIdentityKeyStore`) für `NsdManager` (mDNS) und WLAN-gebundenen TLS-mTLS-Peer-Transport.
- Bidirektionaler QR-Beitritt (Variante A & B über `qrcode`/`jsqr`) und Gerätewiderruf inkl. Schlüsselrotation & Epochen-Abgleich.
- Mesh-Delta- und Chunk-basierte Mediensynchronisierung.
- Gemeinsame Essens-Timer mit `SharedTimerPlugin`, `TimerForegroundService`, `SharedTimerAlarmReceiver` und lokalen Benachrichtigungen je Gerät.

**Ergebnis:** Implementiert in TypeScript/Vue + nativem Android-Java; durch automatisierte Vitest-/Sicherheitstests geprüft, reale Zwei-Geräte-Hardwareprüfung steht noch aus.

## Phase 10 – Gemeinsame Einkaufsliste *(im Quellcode umgesetzt, Android-Gerätetests offen)*

- Schema-Migration (`v14`) für `shopping_items` und `shopping_category_orders` inkl. Erhalt bestehender Nutzerdaten.
- Eigener Navigationspunkt **Einkaufsliste** mit Zähler für offene Artikel, Schnelleingabe, 9 konfigurierbaren Supermarkt-Kategorien, Abhaken/Rückgängig/Archivierung und Mengen-Steppern (`ShoppingListView.vue`).
- Rezept- und Wochenplan-Vorschau (`ShoppingPreviewModal.vue`, `shopping-planner-service.ts`) mit Portionsskalierung, optionalem Vorratsabgleich, strikter Einheitenprüfung und Duplikatzusammenführung.
- Vollständige WLAN-P2P-Synchronisierung, `.kochbuch`-Backup-/Restore-Integration sowie lokale Share-Vorbereitung (formatierter Text + JSON-Export mit IDs/Versionen + Vorschau-Import-Merge ohne externe APIs).

**Ergebnis:** Implementiert und durch automatisierte Vitest-/Typ-/Build-Prüfungen getestet; Android-Geräte- und Zwei-Geräte-WLAN-Tests stehen noch aus.

## Vorgemerkter Plattform-Ausbau *(optional nach Gerätetest)*

- **Natives Android-Teilen-Menü (`ACTION_SEND`):** Direkte Übergabe der bereits lokal erzeugten formatierten Einkaufsliste an WhatsApp oder E-Mail über das Android-Share-Sheet (Text- & JSON-Export sowie Import-Merge mit Vorschau sind bereits in `ShoppingListView.vue` / `ShoppingRepository` umgesetzt).
- **Grenzen:** Keine direkte WhatsApp-/E-Mail-API, keine automatische Nachrichtenüberwachung, kein eigener Server, keine Cloud-Synchronisierung, nur manueller Versand nach Nutzerbestätigung, vollständig entkoppelt vom lokalen WLAN-Sync.

## Regel für jede Phase

Kein Übergang zur nächsten Phase, solange die Akzeptanztests der aktuellen Phase nicht bestanden sind. Jede Phase endet mit aktualisierter Dokumentation und einem getesteten Git-Stand.
