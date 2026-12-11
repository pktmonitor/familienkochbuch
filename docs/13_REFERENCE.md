# 13 – Technische Referenzen zur späteren Prüfung

Diese Links sind Ausgangspunkte für die technische Umsetzung. Vor Installation oder Festlegung von Paketversionen erneut prüfen, da sich Dokumentation und Versionen ändern können.

## Capacitor / Android

- Capacitor Android Dokumentation: https://next.capacitorjs.com/docs/next/android
  - In der eingesehenen Dokumentation wird Capacitor v9 beschrieben und Android API 26+ genannt. Vor Projektstart aktuelle stabile Version und Anforderungen prüfen.
- Capacitor Umgebungs-/Setup-Dokumentation: https://capacitorjs.com/docs/getting-started/environment-setup

## SQLite / Verschlüsselung

- `@capacitor-community/sqlite`: https://github.com/capacitor-community/sqlite
- Dokumentation zur SQLCipher-Verschlüsselung: https://github.com/capacitor-community/sqlite/blob/master/docs/DatabaseEncryption.md
- Alternative `@capawesome-team/capacitor-sqlite`: https://github.com/capawesome-team/capacitor-plugins/tree/main/packages/sqlite

Vor Entscheidung Wartung, Capacitor-Kompatibilität, SQLCipher-Einbindung, Lizenztext und anwendbare Export-/Importanforderungen prüfen.

## Android Auto Backup und Geräteübertragung

- Android Developers – Auto Backup: https://developer.android.com/identity/data/autobackup

Wichtig: `allowBackup=false` kann je nach Android-Version und Hersteller Cloud-Backups ausschließen, aber Geräte-zu-Geräte-Übertragungen nicht zwingend. `dataExtractionRules` und Legacy-Regeln passend konfigurieren und auf dem Zielgerät testen.

## Responsive Android-Layouts

- Android Developers – Responsive/adaptive design: https://developer.android.com/develop/ui/views/layout/responsive-adaptive-design-with-views
- Android Developers – Ressourcen und Display-Konfigurationen: https://developer.android.com/guide/topics/resources/runtime-changes

## Lokale KI-Entwicklung

- Ollama: https://ollama.com/
- Aider: https://aider.chat/
- Aider Dokumentation zu Sprachen, Linting und Repository Map: https://aider.chat/docs/languages.html

## Quellcodeverwaltung

- Git: https://git-scm.com/doc
- GitHub – private Repositories: https://docs.github.com/en/repositories/creating-and-managing-repositories/about-repositories

## Hinweis

Die App muss im endgültigen Build selbst geprüft werden. Ein Dokumentationslink oder eine Bibliotheksfunktion allein beweist noch nicht, dass die konkrete APK ausschließlich die freigegebenen lokalen WLAN-Berechtigungen ohne Cloud-/Tracker-SDKs enthält, automatische Sicherungen ausgeschlossen sind oder Fotos korrekt verschlüsselt werden.
