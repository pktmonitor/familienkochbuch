# Release-Hinweise: Familienkochbuch v1.3.0-beta.1

- **Version:** `1.3.0-beta.1`
- **Vorgesehener Git-Tag:** `v1.3.0-beta.1`
- **Branch:** `master`
- **Release-Typ:** Beta / Pre-release (Update auf `1.2.0-beta.1`)
- **Release-Datum:** `2026-12-16`
- **Android-Konfiguration (`app/android/app/build.gradle`):**
  - `applicationId`: `de.familienkochbuch.app`
  - `versionCode`: `4` (erhöht von `3`)
  - `versionName`: `1.3.0-beta.1`
- **Eigenständige technische Formate:**
  - Datenbankschema-Version: `20` (`app/src/services/database-service.ts`, nicht-destruktive Migrationen `v17`–`v20`)
  - Backup-Dateiformat: `familienkochbuch-archive`, Formatversion `1` (`app/src/services/backup-service.ts`)

> **Wichtiger Beta-Hinweis:** Diese Vorabversion (Pre-release) wurde auf TypeScript-, Produktionsbuild- und automatisierter SQLite-/Vitest-Ebene vollständig geprüft. Der native Android-Gradle-Build sowie reale Hardwaretests auf physischen Android-Smartphones (CameraX, gebündeltes ML Kit, Live-Open-Food-Facts-Einzelabruf und Zwei-Geräte-WLAN-Sync) stehen in dieser Container-Umgebung noch aus; beim Push auf `master` baut GitHub Actions (`.github/workflows/ci.yml` und `.github/workflows/android-apk.yml`) automatisch die Web-Tests sowie die Debug-APK.

---

## 1. Neue Funktionen gegenüber `v1.2.0-beta.1`

### Individuelle Rezeptkategorien & Gerichtstypen (`Schema v17`)
- Frei verwaltbare Rezeptkategorien unter **„Kategorien verwalten“** (`RecipeCategoryManageModal.vue`) mit Anlegen, Umbenennen, 10 Farbtokens, lokalem SVG-Icon-Set (`CategoryIcon.vue`), Sortierung, Archivieren/Reaktivieren, atomarem Zusammenführen (`recipe_category_merges`) und geschützten Systemkategorien (`Hauptgericht`, `Suppe / Vorspeise`, `Beilage`).
- Durchgängig eingebunden in Rezeptanlage/-bearbeitung, Details, Suche/Filter/Sortierung, Shuffle, Wochenplan-Picker, Mahlzeitenfeld-Konfiguration, Kochhistorie, Statistiken, A4-PDF-Export, `.kochbuch`-Backup und WLAN-Synchronisierung.

### Automatischer Vorratsverbrauch beim Kochen (`Schema v18`)
- Optionale, bei Upgrades bestätigungspflichtige Abbuchung von Vorräten ausschließlich beim tatsächlichen Markieren oder Erfassen als „Gekocht“ (`CookConfirmationModal.vue`, `CookingConsumptionService`), niemals beim Planen, Ansehen oder automatischen Archivieren.
- Skalierung auf die tatsächlich gekochte Portionszahl, verlustfreie Einheitenumrechnung (`mg`/`g`/`kg`, `ml`/`cl`/`dl`/`l`, `Stück`/einheitslos), strikte Ablehnung inkompatibler Einheiten (`g` ↔ `ml`), feste oder einmalige Zutat-Vorrats-Verknüpfung, konfigurierbarer Fehlbestands-Schutz und nachvollziehbares Rückgängigmachen inkl. LAN-Sync und Backup.

### Interaktiver Schritt-für-Schritt-Kochmodus (`Schema v19`)
- Start direkt aus den Rezeptdetails über **„Jetzt kochen“** (`CookingModeView.vue`) mit Einzelschritt-Fokus (`Schritt X von N`), zugehörigen skalierten Zutaten, erkannten Zeitangaben samt direktem Start paralleler gemeinsamer Essens-Timer (`SharedTimerService`), Übersicht „Alle Schritte“, Pause/Fortsetzen über App-Neustarts (`active_cooking_mode_session`) sowie aktivem Bildschirmschutz während des Kochmodus (`ScreenWakePlugin`).
- Abschlussansicht mit anpassbarer Portionszahl, optionaler kochender Person, Kochfoto, optionaler Bemerkung (`cooking_events.note`) und einmaliger Vorratsabbuchung.

### Barcode-, QR- und Produkterkennung (`Schema v20`)
- Separater Offline-Produktscanner (`ProductScannerPlugin` + `ProductBarcodeScannerActivity` mit gebündeltem ML Kit Barcode-Scanning `17.3.0`, ML Kit Text-Recognition `16.0.1` und CameraX `1.4.2`, plus Web-Fallback) für `EAN-13`, `EAN-8`, `UPC-A`, `UPC-E` und Produkt-/GS1-QR-Codes – strikt getrennt vom Geräte-Pairing-QR (`fkpair://v1/`).
- Offline-Verpackungs-OCR (`parsePackagingOcrText`) für Produktname, Marke/Hersteller, Nettofüllmenge inkl. Multipacks, Mindesthaltbarkeitsdatum und Zutaten mit Qualitäts-/Unsicherheitswarnungen und editierbarer Übernahme.
- Streng freiwilliger Online-Einzelabruf über Open Food Facts API v3 (`GET https://world.openfoodfacts.org/api/v3/product/{barcode}`, ausschließlich auf bewussten Button-Klick, niemals automatisch bei App-Start oder Scan, kein Nutzerfoto-Upload) mit lokal verschlüsselter Fotospeicherung (`MediaVault`) sowie sichtbarer ODbL-/DbCL-1.0-/CC-BY-SA-Quellenangabe.
- Lokaler Produktkatalog (`product_catalog`), Dubletten- und Aufstockungserkennung, 1-Klick-Wiederholungsbuchung bekannter Produkte, Einkaufslisten-Kaufintegration, LAN-Sync und `.kochbuch`-Backup.

---

## 2. Versionierung & Update-Hinweise

- **Versionierungsanpassungen für dieses Update:**
  - `app/package.json` & `app/package-lock.json`: `1.3.0-beta.1`
  - `app/android/app/build.gradle`: `versionCode 4`, `versionName "1.3.0-beta.1"`
  - `app/android/app/src/main/java/de/familienkochbuch/app/ProductScannerPlugin.java`: Open-Food-Facts-User-Agent `Familienkochbuch/1.3.0-beta.1 (Android; offline-first)`
  - `app/src/services/backup-service.ts`: Standard-`appVersion` im Backup-Manifest `1.3.0-beta.1`
- **Update von `v1.2.0-beta.1` (`versionCode 3`) / `v1.1.0-beta.1` (`versionCode 2`):**
  - Vor dem Update ein verschlüsseltes `.kochbuch`-Komplettbackup anlegen (*Mehr → Backup, Export & Import*).
  - Für ein direktes Android-App-Update ohne Datenverlust muss die neue APK mit demselben Signaturschlüssel signiert sein wie die bereits installierte Version.
  - Bestehende Datenbanken werden beim ersten Start zerstörungsfrei und transaktional bis `Schema v20` migriert; alle Rezepte, Familienvorlieben, Wochenpläne, Vorräte, Einkaufslisten, Kochhistorien und Timer bleiben erhalten.

---

## 3. Testergebnisse

### Erfolgreich ausgeführte automatisierte Prüfungen
- `npm --prefix app run lint` (`vue-tsc -b --noEmit`): **bestanden** (0 Fehler).
- `npm --prefix app run build` (`vite build`): **bestanden** (Produktions-Web-Bundle unter `app/dist/` erzeugt).
- `npm --prefix app run test` (`vitest run`): **32 von 32 Testdateien / 276 von 276 Tests bestanden**, inkl.:
  - nicht-destruktiven Migrationstests bis Schema v20 (`database-service.spec.ts`, `product-recognition.spec.ts`, `cooking-mode.spec.ts`, `cooking-consumption.spec.ts`, `recipe-category-management.spec.ts`, `shopping-purchase-pantry.spec.ts`, `meal-config.spec.ts`, `shopping-list.spec.ts`, `sync-phase4.spec.ts`);
  - vollständiger Sicherheits-, Sync-, Timer-, Backup- und Produktkatalog-Testabdeckung (`phase12-qa-security.spec.ts`, `product-recognition.spec.ts`).

### Nicht in dieser Umgebung ausführbare Prüfungen
- **Nativer Android-Gradle-Build (`./gradlew assembleDebug`)** sowie **physische Android-Gerätetests** (CameraX + ML Kit Barcode-/OCR-Scan, Open-Food-Facts-Liveabruf, Zwei-Geräte-LAN-Sync, Doze-/Timer-Tests und APK-Update-Installation) wurden im Container ohne Android SDK/Hardware nicht ausgeführt. Der automatisierte Android-Debug-APK-Build läuft nach dem Push über `.github/workflows/android-apk.yml` auf GitHub Actions.
