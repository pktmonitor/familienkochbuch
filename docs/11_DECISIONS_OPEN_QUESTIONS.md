# 11 – Entscheidungen und offene Punkte

## 1. Bereits durch Nutzer festgelegt

- Android-App für ein Smartphone (Mutter).
- Vollständig offline, keine Cloud und kein eigener Server.
- Lokale Datenhaltung.
- Familienmitglieder können Daten manuell teilen/importieren/exportieren.
- Warmes Design als erste Version.
- Responsive Anpassung an unterschiedliche Displaygrößen.
- Icon-, Schrift- und Rezeptbildgrößen sollen später einstellbar sein.
- Wochenplan mit drei sichtbaren Tagen; links/rechts zum Weiterblättern.
- Hauptmodule: Rezepte, Familie/Vorlieben, Wochenplan, Shuffle, Kochhistorie, Vorrat, Import/Export, Backup und Einstellungen.
- Kein Kochmodus, keine Allergie-/Unverträglichkeitsverwaltung, keine Bewertungen/Notizen, keine Resteplanung, keine Einkaufsliste.

## 2. Technische Vorschläge (noch zu bestätigen)

| Entscheidung | Vorschlag | Warum / was prüfen? |
|---|---|---|
| UI | Vue 3 + TypeScript + Vite | übersichtlich, modular, gut mit Capacitor kombinierbar |
| Routing | Vue Router | klare Seitenstruktur |
| State | Pinia oder schlanke Stores | nicht unnötig komplex machen |
| App-Hülle | aktuelle stabile Capacitor-Version | Version zum Build-Zeitpunkt festlegen |
| Datenbank | SQLite | relational und offline |
| DB-Plugin | community SQLite oder Capawesome SQLite | Kompatibilität, Wartung, SQLCipher, Lizenz prüfen |
| DB-Verschlüsselung | SQLCipher | Prototyp, Plugin und Lizenzpflichten prüfen |
| Mediendateien | private lokale Dateien plus separate Verschlüsselung | DB-Verschlüsselung schützt Fotos nicht automatisch |
| Key Management | Android Keystore | Schlüssel nicht im Code/DB-Klartext speichern |
| PDF | lokal erzeugtes PDF | kein Online-Dienst |

## 3. Vor Projektstart zu klären

1. Exaktes Smartphone-Modell und Android-Version der Mutter.
2. Linux-Distribution und Version auf dem Entwicklungs-PC.
3. Ob das Gerät ausreichend freien Speicher für Fotos und Backups hat.
4. Ob Kamera-Fotos direkt aus der App aufgenommen werden sollen oder nur Bildauswahl genügt (Vorschlag: beides, wenn zuverlässig).
5. Standard-Portionszahl für neu angelegte Rezepte (Vorschlag: 4, aber änderbar).
6. Standard für Shuffle: Zeitraum kürzlich gekochter Gerichte (konfigurierbar; Standardwert erst nach Nutzungstest festlegen).
7. Familienvorlieben: Standardmäßig alle angelegten Familienmitglieder berücksichtigen oder aktive Auswahl einzelner Personen? Vorschlag: alle Familienmitglieder.
8. Import von Familienmitgliedern/Vorlieben: standardmäßig optional und vorab nicht automatisch auswählen.
9. Exakte Regeln zur Löschung eines Rezeptes, wenn Kochhistorie vorhanden ist; historische Einträge sollen erhalten bleiben.
10. SQLite-Plugin und Verschlüsselungstechnik nach technischem Prototyp auswählen.

## 4. Risiken und technische Prüfung

- Capacitor-Version und Android-Unterstützung zum Projektstart verifizieren.
- SQLCipher-Plugin: aktuelle Wartung, Lizenztext und etwaige Export-/Importpflichten prüfen.
- Foto-Verschlüsselung separat vom Datenbankverschlüsselungspfad planen.
- Android Auto Backup und Geräte-zu-Geräte-Übertragung separat konfigurieren und auf dem konkreten Gerät testen.
- Keine Garantie gegen kompromittiertes Betriebssystem/Root/privilegierte Firmware behaupten.
- 14B-Coding-Modell könnte auf 16 GB VRAM + 16 GB RAM eingeschränkt sein; zunächst 7B quantisiert testen.

## 5. Noch nicht festlegen

- Konkrete npm-Versionen.
- Exakte Android `compileSdk`/`targetSdk`-Werte.
- Konkrete SQLCipher-Version.
- Kryptografische KDF-Parameter.
- APK-Signaturverfahren/Keystore-Ablageort.

Diese Werte werden beim tatsächlichen Bootstrap gegen aktuelle offizielle Dokumentation und Geräterealität festgelegt.
