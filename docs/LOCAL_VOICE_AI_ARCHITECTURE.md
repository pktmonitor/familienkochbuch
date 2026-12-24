# Lokale Sprachsteuerung und lokale KI (PROMPT 19)

Dieses Dokument beschreibt die technische Prüfung, Sicherheitsarchitektur und den tatsächlich umgesetzten Stand der **optionalen, strikt lokalen Sprachsteuerung** im Familienkochbuch.

> **Grundsatz:** Das Familienkochbuch funktioniert weiterhin vollständig ohne KI und ohne Mikrofon. Das Modul ist standardmäßig **deaktiviert** (`enabled: false` in `app_settings` unter `local_voice_ai_settings`).

---

## 1. Spracherkennung (Speech-to-Text) — Bewertung

### A. Android On-Device Speech Recognition (`SpeechRecognizer.createOnDeviceSpeechRecognizer`)
- **Umsetzungsstatus:** **Integriert** in `app/android/app/src/main/java/de/familienkochbuch/app/LocalVoiceAiPlugin.java`.
- **Android-Anforderung:** **API 31 (Android 12+)**. Vor jedem Start wird `SpeechRecognizer.isOnDeviceRecognitionAvailable(context)` geprüft.
- **Datenschutzgarantie (kein Cloud-Fallback):**
  - Es wird **ausschließlich** `SpeechRecognizer.createOnDeviceSpeechRecognizer(context)` verwendet.
  - Ein Fallback auf die klassische Factory `SpeechRecognizer.createSpeechRecognizer(context)` (selbst mit `EXTRA_PREFER_OFFLINE = true`) ist **ausdrücklich verboten**, da diese stillschweigend Audio an Cloud-Server weiterleiten kann.
  - Fehlt das lokale Offline-Sprachpaket (`ERROR_LANGUAGE_NOT_SUPPORTED` / `ERROR_LANGUAGE_UNAVAILABLE`) oder läuft das Gerät auf Android < 12, bricht das Plugin kontrolliert ab und verweist auf die Texteingabe bzw. das System-Sprachpaket.
- **Web-Vorschau:** Die Browser-Web-Speech-API wird **bewusst nicht verwendet**, da gängige Browser diese häufig über Cloud-Server verarbeiten.
- **Manifest-Prüfung (`app/android/app/src/main/AndroidManifest.xml`):**
  - `<uses-permission android:name="android.permission.RECORD_AUDIO" />` (Laufzeitberechtigung, erst bei aktivem Antippen des Mikrofons angefragt).
  - `<queries><intent><action android:name="android.speech.RecognitionService" /></intent></queries>` (für Android 11+/API 30+ Package Visibility).
- **Lebenszyklus:** Bei `handleOnPause()` und `handleOnDestroy()` wird eine laufende Erkennung sofort abgebrochen und freigegeben — keine Hintergrundaufnahme, keine Dateispeicherung von Audiodaten.

### B. `whisper.cpp` (GGML / JNI-Alternative)
- **Umsetzungsstatus:** **Geprüft, in diesem Build bewusst nicht gebündelt.**
- **Lizenz:** **MIT-Lizenz** (`whisper.cpp` und `ggml`).
- **Einsatzbereich:** Sinnvolle Alternative für Android 7–11 (API 24–30) oder Geräte ohne installiertes Android-Offline-Sprachpaket.
- **Modellgrößen (GGML) & Arbeitsspeicher:**
  | Modell | Parameter | Größe (f16) | Quantisiert (`q5_1`) | Quantisiert (`q8_0`) | Laufzeit-RAM (ca.) |
  |---|---|---|---|---|---|
  | `tiny` | ~39M | ~75 MiB | ~31 MiB | ~42 MiB | ~270–350 MB |
  | `base` | ~74M | ~142 MiB | ~57 MiB | ~78 MiB | ~400–500 MB |
  | `small` | ~244M | ~466 MiB | ~181 MiB | ~252 MiB | ~1,0–1,2 GB |
- **Technische Hinweise:** Audioaufnahme über `AudioRecord` (PCM 16 kHz mono) → JNI `whisper_full()`. Nur im Release-Build mit ARM NEON performant (Debug-Builds sind ca. 5–10× langsamer). Erfordert NDK-/CMake-Toolchain und einen optionalen, vom Nutzer verwalteten lokalen Modelldatei-Import (nie ins APK bündeln).

---

## 2. Lokales Sprachmodell (`LiteRT-LM`) — Bewertung

- **Umsetzungsstatus:** **Schnittstelle vorbereitet (`LocalLlmBackend` / `DisabledLocalLlmBackend`), Runtime und Modelle bewusst nicht gebündelt.**
- **Bibliothek:** `com.google.ai.edge.litertlm:litertlm-android` (Google Maven), **minSdk ≥ 24**.
- **Compiler-Voraussetzung:** Neuere LiteRT-LM-Artefakte setzen **Kotlin 2.3+**-Metadaten voraus. Das aktuelle Android-Projekt (`app/android/app/build.gradle`) nutzt reine Java-Plugins ohne Kotlin-Gradle-Plugin — daher wurde kein ungeprüfter Gradle-Import eingebaut.
- **Geräteanforderungen & Leistung:**
  - Empfohlen: mindestens **4–8 GB Geräte-RAM** für kleine Modelle (~1B / Gemma 3n / Gemma 4 E2B).
  - Beschleunigung: **CPU, GPU oder NPU** (modell- und geräteabhängig; Flaggschiff-NPUs erreichen niedrige Token-Latenzen, CPU ist langsamer).
  - Initialisierung (`Engine(config).initialize()`) dauert mehrere Sekunden und muss zwingend in einem Hintergrund-Thread erfolgen.
- **Modellgrößen (`.litertlm`, niemals ins APK einbetten):**
  - Ultra-kleine Textmodelle (~270M–1B): ca. **165–500 MB**.
  - Effiziente multimodale Modelle (z. B. Gemma 3n / Gemma 4 E2B): ca. **1,5–2,6 GB**.
- **Lizenzen (strikt getrennt zwischen Runtime und Modellgewichten):**
  - `LiteRT-LM`-Runtime: **Apache 2.0**.
  - Gemma 3 / 3n Gewichte: **eigene Gemma Terms of Use** (Prohibited Use Policy, Downstream-Weitergabe, `NOTICE`-Pflicht).
  - Gemma 4 Gewichte: **Apache 2.0**.
  - Qwen-Kernmodelle: überwiegend **Apache 2.0** (konkrete Modellvariante stets prüfen).
  - Llama-Gewichte: **eigene Llama Community License**.
- **Datenschutz & Download-Strategie:** Große Modellgewichte werden weder in Git noch in das APK aufgenommen. Ein späterer Download darf nur auf ausdrückliche Einzelaktion des Nutzers erfolgen, gefolgt von vollständig lokalem Offline-Betrieb.

---

## 3. Einkaufslisten-Schnittstelle (kein paralleler Datenspeicher)

Das Familienkochbuch besitzt bereits eine vollständige gemeinsame Einkaufsliste (`shopping_items` / `ShoppingRepository`). Deshalb wurde **keine** separate oder parallele Einkaufslisten-Datenbank angelegt:

- `VoiceShoppingAdapter` (`app/src/services/local-voice-types.ts`) definiert die schlanke Übergabeschnittstelle.
- `createRepositoryVoiceShoppingAdapter()` (`app/src/services/local-voice-service.ts`) delegiert bestätigte Artikel direkt an `ShoppingRepository.applyApprovedAdditions(...)` (inkl. Zusammenführung offener Einträge bei passendem Namen und gleicher Einheit).

---

## 4. Befehlsverarbeitung, Vorschau & Sicherheit

- **Strukturierte Analyse ohne SQL:** `voice-command-parser.ts` parst deutsche Eingaben rein deterministisch (Zahlenwörter, Einheiten, Zeitangaben, Rezeptnamen, Listen). Eingaben werden bereinigt (Steuerzeichen entfernt, max. 1000 Zeichen). Es werden **niemals** SQL-Abfragen generiert.
- **Vorschau vor jeder Änderung:**
  - **Vorrat (`pantry_add`):** Zeigt editierbare Liste inkl. Dubletten-Erkennung (Aufstockung bestehender Einträge wählbar) → schreibt erst nach Klick auf *„Bestätigen & speichern“* über `PantryRepository`.
  - **Einkaufsliste (`shopping_add`):** Editierbare Artikelliste → schreibt erst nach Bestätigung über `VoiceShoppingAdapter` (`ShoppingRepository`).
  - **Timer (`timer_start`):** Editierbare Dauer (validiert: 1 Sek. – 24 Std.) & Name → schreibt erst nach Bestätigung über `SharedTimerService`.
  - **Rezeptentwurf (`recipe_create_draft`):** Erstellt einen klar als unverbindlichen **Entwurf** gekennzeichneten Vorschlag und öffnet ihn im regulären `RecipeFormModal` — Mengenangaben und Zeiten werden nicht als gesicherte Tatsachen ausgegeben und nie ohne Prüfung gespeichert.
  - **Rezept erklären (`recipe_explain`):** Durchsucht ausschließlich lokale Rezepte; ohne lokalen Treffer wird ehrlich darauf hingewiesen statt Schritte zu erfinden.
  - **Kochmodus (`cooking_start`, `next`, `prev`, `complete`, `pause`):** Fuzzy-Suche über lokale Rezepte (Auswahl bei Mehrdeutigkeit) sowie sichere Steuerung der aktiven `CookingModeSession`.

---

## 5. Offene Geräte- und Integrationstests

Folgende Prüfungen konnten in dieser Build-Umgebung ohne Android SDK / Hardware nicht ausgeführt werden und müssen auf echten Android-Smartphones nachgeholt werden:
- Native Gradle-Kompilierung (`./gradlew assembleDebug`) inkl. `LocalVoiceAiPlugin.java` und Manifest-Merge (`RECORD_AUDIO`, `<queries>`).
- Verhalten von `SpeechRecognizer.createOnDeviceSpeechRecognizer` auf Android 12+ (mit installiertem und mit fehlendem `de-DE`-Offline-Sprachpaket) sowie auf Android 7–11.
- Verifikation im Flugmodus (keine Cloud-Anfrage, klares Fallback auf Texteingabe).
- Laufzeitverhalten beim Wechseln in den Hintergrund während laufender Aufnahme (`handleOnPause` muss sofort stoppen).
- Spätere optionale Einbindung von `whisper.cpp` (NDK/CMake) bzw. `LiteRT-LM` (Kotlin 2.3+ Gradle-Plugin & benutzerseitig geladene `.litertlm`-Datei).
