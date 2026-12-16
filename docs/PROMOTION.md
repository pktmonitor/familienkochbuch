# Kostenlose Verbreitung & Community-Vorstellung (`docs/PROMOTION.md`)

Diese Datei bündelt **ausschließlich kostenlose**, datenschutzkonforme Wege, um das Open-Source-Projekt **Familienkochbuch** bekannt zu machen und echte Rückmeldungen von Beta-Testern zu gewinnen.

Grundsatz: Keine bezahlte Werbung, keine Tracking-Links, keine künstlichen Bewertungen, kein Cross-Posting-Spam. Alle Texte nennen ausschließlich Funktionen, die im Quellcode unter `app/` nachweislich umgesetzt sind, und kennzeichnen den aktuellen Beta-Status (`v1.3.0-beta.1`) transparent.

---

## 1. Empfohlene GitHub-Repository-Metadaten (Einstieg)

- **GitHub About (Kurzbeschreibung, max. 350 Zeichen):**
  `Offline-first Android-Familienkochbuch (GPL-3.0): Rezepte, Familienvorlieben, Wochenplan-Shuffle, Kochmodus, Vorrat mit Barcode-Scan & verschlüsselter lokaler WLAN-P2P-Sync ohne Cloud, Konto oder Tracking.`
- **GitHub Website-URL:**
  `https://pktmonitor.github.io/familienkochbuch/`
- **Empfohlene GitHub Topics:**
  `android` · `offline-first` · `recipe-manager` · `meal-planner` · `family-cookbook` · `p2p-sync` · `privacy` · `open-source` · `capacitor` · `vuejs` · `typescript` · `sqlite` · `sqlcipher` · `gplv3`
- **Social Preview Bild (Repository Settings → General → Social preview):**
  `site/assets/social-preview.png` (`1200 × 630` px)

---

## 2. Open-Source- & Android-App-Verzeichnisse

### A. F-Droid (offizielles FOSS-Repository) – technische Aufnahmebedingung vorab prüfen
- **Was es ist:** Das wichtigste kuratierte Open-Source-Verzeichnis für Android-Apps.
- **Wichtige technische Prüfung vor Einreichung:**
  - Lizenz `GPL-3.0-only` ist vollständig kompatibel.
  - F-Droid baut Apps deterministisch aus dem Quellcode und erlaubt **keine proprietären/geschlossenen Binärartefakte** im Standard-Build.
  - **Aktuelle technische Hürde im Projekt:** `app/android/app/build.gradle` nutzt derzeit `com.google.mlkit:barcode-scanning:17.3.0` und `com.google.mlkit:text-recognition:16.0.1` über Google Maven. Diese Bibliotheken enthalten geschlossene Google-ML-Kit-Artefakte und werden von F-Droid in der Regel abgelehnt, solange kein reiner FOSS-Flavor (z. B. mit ZXing / Open-Source-OCR oder optional deaktiviertem Scanner-Flavor über Gradle `productFlavors`) bereitgestellt wird.
  - Zusätzlich verlangt F-Droid reale Screenshots (`fastlane/metadata/android/...`) und reproduzierbare Gradle-Builds.
- **Vorstellungstext (nach Bereinigung der Build-Flavors für RFP/Merge Request):**
  > *Familienkochbuch (GPL-3.0-only) is an offline-first recipe manager, family meal planner, pantry tracker, and local Wi-Fi P2P sync app for Android (`minSdk 24`). No cloud, no user accounts, no ads, and no telemetry; optional Open Food Facts barcode lookups happen strictly on explicit user click.*

### B. IzzyOnDroid (F-Droid-kompatibles Dritt-Repository)
- **Was es ist:** Bekanntes, kostenloses Android-FOSS-Repository, das GitHub Releases direkt spiegeln kann (mit sauberem `APK`-Release-Tag und `fastlane`-Metadaten).
- **Voraussetzung:** Reproduzierbar signierte Release-APKs unter GitHub Releases, vollständiger Quellcode, keine Tracker (`Exodus Privacy` prüft APKs automatisiert).
- **Kurztext:**
  > *Offline-first digital family cookbook for Android (GPL-3.0) featuring SQLCipher local storage, mDNS/mTLS Wi-Fi P2P family sync, meal planning with preference shuffle, step-by-step cooking mode, pantry & shopping lists.*

### C. Obtainium
- **Was es ist:** Open-Source-App, mit der Android-Nutzer APK-Updates direkt aus GitHub Releases verfolgen können.
- **Was nötig ist:** Konsistente GitHub Releases (`v1.3.0-beta.1`, `v1.4.0` usw.) mit direkt angehängter signierter `.apk` + `.sha256` im Release-Asset-Bereich.
- **Kurztext für README / Nutzerhinweis:**
  > *Updates über Obtainium verfolgen: Repository-URL `https://github.com/pktmonitor/familienkochbuch` in Obtainium eintragen, sobald signierte Release-APKs unter GitHub Releases bereitstehen.*

### D. AlternativeTo / OpenAlternative / Awesome-Listen
- **Plattformen:** [AlternativeTo](https://alternativeto.net/), [OpenAlternative](https://openalternative.co/), kuratierte `awesome-android` / `awesome-selfhosted`-Listen (jeweils Guidelines prüfen!).
- **Sachlicher Beschreibungstext (EN):**
  > *Familienkochbuch is a free GPL-3.0 offline-first Android app for families to manage recipes, weekly meal plans (with per-member preference filtering), pantry stock, and shared shopping lists. Devices sync directly over local Wi-Fi using mDNS and mutual TLS + AES-256-GCM without any cloud server or account.*

---

## 3. Communities & sachliche Vorstellungstexte

### A. Reddit (`r/fossdroid`, `r/androidapps`, `r/Privacy`, `r/de_EDV`, `r/Kochen`)
Wichtig: Subreddit-Regeln zu Self-Promotion beachten (z. B. *Developer Saturday*, ehrliche Angabe zum Beta-Status und keine reinen Werbeposts).

- **Entwurf für `r/de_EDV` oder `r/Kochen` (Deutsch):**
  > **Titel:** Familienkochbuch (Open Source / Android Beta) – Rezepte, Wochenplan & Vorrat komplett offline + direkter WLAN-Sync ohne Cloud
  >
  > Hallo zusammen, ich arbeite an einer kostenlosen Open-Source-Android-App (GPL-3.0), weil mir die üblichen Koch-Apps mit Kontozwang, Cloud-Speicherung und Werbung nicht gefallen haben.
  >
  > **Was schon drin steckt:**
  > - Lokale SQLCipher-Datenbank auf jedem Gerät, kein Account, kein Tracking
  > - Direkte P2P-Synchronisierung im selben Heim-WLAN (mDNS + mTLS + AES-256-GCM) und Einmal-QR-Kopplung
  > - Familienmitglieder & Vorlieben („Mag ich“ / „Mag ich nicht“) für den Wochenplan-Shuffle
  > - Schritt-für-Schritt-Kochmodus mit gemeinsamen Essens-Timern, Einkaufsliste & Vorratsverwaltung (inkl. Offline-Barcode-/Verpackungstext-Scan; Open-Food-Facts-Abruf nur nach explizitem Klick)
  > - Passwortverschlüsselte `.kochbuch`-Backups und A4-PDF-Export
  >
  > Die App ist aktuell im Beta-Stadium (`v1.3.0-beta.1`, aktuell deutsche Oberfläche) und auf GitHub samt Projektseite dokumentiert. Ich freue mich besonders über Feedback zur Bedienbarkeit und zu Tests auf echten Android-Geräten:
  > - Webseite: https://pktmonitor.github.io/familienkochbuch/
  > - Code & Releases: https://github.com/pktmonitor/familienkochbuch

- **Entwurf für `r/fossdroid` (Englisch):**
  > **Title:** [Beta / GPL-3.0] Familienkochbuch – Offline-first family recipe manager & meal planner with direct Wi-Fi P2P sync (no cloud, no accounts)
  >
  > I’m building an open-source Android app (`minSdk 24`, Capacitor + Vue 3 + SQLCipher + native Android Java plugins) for families who want their recipes, weekly meal plans, pantry items, and shopping lists kept offline on their own devices.
  >
  > Instead of a cloud backend, paired family phones sync directly inside the same local Wi-Fi using mDNS (`NsdManager`), mutual TLS (`AndroidKeyStore`), and per-epoch AES-256-GCM. It currently has a German UI, ships encrypted `.kochbuch` backups, A4 PDF recipe exports, shared meal timers, and a step-by-step cooking mode.
  >
  > Honest note: this is still a beta (`v1.3.0-beta.1`)—unit/SQLite suites pass, while broader multi-device physical hardware tests and a FOSS-pure ML-Kit-free build flavor for F-Droid are still ahead. Feedback and PRs are very welcome:
  > - Project page: https://pktmonitor.github.io/familienkochbuch/en/
  > - Source: https://github.com/pktmonitor/familienkochbuch

### B. Hacker News (`Show HN`)
Wichtig: Nur posten, wenn eine direkt testbare Demo/APK oder klar dokumentierter Source-Build bereitsteht und man mehrere Stunden für Rückfragen aktiv bleiben kann. Keine Marketing-Superlative im Titel.

- **Titel-Vorschlag:**
  `Show HN: Familienkochbuch – Offline-first Android recipe and meal planner with local Wi-Fi P2P sync`
- **Kommentar zum Start:**
  > Hi HN, we built an open-source (GPL-3.0) offline-first recipe manager and meal planner for Android families without any cloud server or user account. Each phone keeps a local SQLCipher database and AndroidKeyStore-encrypted photos, and paired devices sync directly over home Wi-Fi (Android NSD + mutual TLS + AES-256-GCM) via ephemeral one-time QR codes and a 6-digit SAS verification code.
  >
  > The UI is currently in German (`v1.3.0-beta.1`), and barcode lookup via Open Food Facts is strictly opt-in on button click. Happy to hear feedback on the sync/conflict design (`docs/14_SYNC_TIMER_ARCHITECTURE.md`) or UX.

### C. Product Hunt
- **Tagline (max. 60 Zeichen):**
  `Offline family cookbook & meal planner without cloud sync`
- **Kurzbeschreibung:**
  `Keep family recipes, weekly meal plans, pantry inventory, and shared shopping lists offline on Android. Sync directly over local Wi-Fi via mTLS + AES-256-GCM—free, GPL-3.0 open source, zero tracking.`
- **Empfehlung:** Erst einreichen, sobald echte Smartphone-Screenshots (`docs/screenshots/`) vorliegen, da Product Hunt stark visuell arbeitet.

### D. Mastodon / Fediverse
- **Deutscher Tröt (max. 500 Zeichen):**
  > Rezeptverwaltung, Wochenplan und Vorräte ohne Cloud und Tracking: #Familienkochbuch (GPL-3.0, #Android Beta) speichert alles lokal per SQLCipher und gleicht Familiengeräte direkt im Heim-WLAN per mTLS ab. Mit Kochmodus, Einkaufsliste & verschlüsselten .kochbuch-Backups.
  > Infos & Quellcode: https://pktmonitor.github.io/familienkochbuch/
  > #OpenSource #FOSS #Privatsphäre #Kochen

- **Englischer Post:**
  > Looking for an #OpenSource, #Privacy-friendly family recipe & meal planner on #Android without cloud accounts? Familienkochbuch (GPL-3.0 beta) keeps SQLCipher data local and syncs directly over home Wi-Fi via mutual TLS + QR pairing. (App UI currently in German.)
  > https://pktmonitor.github.io/familienkochbuch/en/ #FOSS #OfflineFirst

---

## 4. Kostenlose Wege für Beta-Feedback und Testergewinnung

1. **Test-Paket mit Beispieldaten (`.kochbuch`):** Ein unverfängliches Demo-Archiv ohne echte Privatdaten anlegen, damit Tester mit wenigen Klicks fertige Rezepte, Kategorien und Vorräte prüfen können.
2. **Strukturierte Test-Checkliste im Issue-Tracker:** Gezielt nach Tests mit zwei Smartphones im selben Heim-WLAN fragen (QR-Beitritt A/B, mDNS-Erkennung, Timer im Energiesparmodus, Backup-Wiederherstellung).
3. **Echte Screenshots ergänzen (`docs/screenshots/`):** Vor jedem öffentlichen Verzeichnis-Eintrag 4–6 echte Android-Screenshots mit Beispieldaten aufnehmen und in `README.md` sowie `site/` einbinden.
4. **Deutschsprachige Communitys & Bekanntenkreis:** Familienmitglieder, Freundeskreis oder lokale Linux-/FOSS-Gruppen gezielt mit der Debug-APK und klaren Rückmelde-Vorlagen (GitHub Issue Templates) testen lassen.
