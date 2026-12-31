# Familienkochbuch (English Overview)

> **Language notice:** This is the English repository overview (`README.en.md`). The primary documentation and current Android app UI are written in German ([`README.md`](README.md)). Project website: **https://pktmonitor.github.io/familienkochbuch/en/**

An offline-first digital family cookbook and meal planner for Android (`Capacitor` + `Vue 3` + `TypeScript` + `SQLite`/`SQLCipher`), with encrypted local media storage, direct peer-to-peer Wi-Fi synchronization, shared meal timers, pantry tracking, and password-encrypted backups — without cloud servers, accounts, ads, or tracking.

![Familienkochbuch Social Preview](site/assets/social-preview.png)

## Implemented Features

- **Recipe Management & Custom Categories**: Create, edit, archive, scale servings, parse multi-line ingredient lists, warn on duplicate names, organize customizable categories with colors/icons, and export single recipes offline as A4 PDFs.
- **Family Preferences & Meal Planner Shuffle**: Define family members and per-recipe preferences (`likes`, `neutral`, `dislikes`). Configure meal types (`Dinner` by default; `Breakfast`, `Lunch`, `Snack`, or custom slots) and run daily/weekly shuffles that strictly exclude disliked dishes for selected members while allowing manual overrides.
- **Interactive Step-by-Step Cooking Mode**: Single-step kitchen view (`Step X of N`), matched scaled ingredients, detected step durations launching parallel shared meal timers, wake-lock support while cooking (`FLAG_KEEP_SCREEN_ON`), persistent resume across app restarts, and optional completion notes.
- **Pantry, Locations & Automatic Cooking Deduction**: Track groceries with quantities, expiry dates (BBD warnings), hierarchical storage locations (`Room → Shelf → Compartment`), optional automatic pantry deduction strictly when marking dishes as cooked, and unit-safe conversions (`kg/g`, `l/ml`, pieces).
- **Shared Shopping List & Smart Pantry Check**: Four item states (`Open`, `Bought`, `Done (not bought)`, `Archived`), Today/Week smart pantry checks with confirmed net shopping proposals (`max(0, required − pantry − already on open list)`), automatic pantry stock updates exclusively on `Bought`, and local text/JSON export/import merge.
- **Offline Barcode, QR & Packaging OCR (`ProductScannerPlugin`)**: Bundled Android ML Kit barcode (`EAN-13`, `EAN-8`, `UPC-A`, `UPC-E`, product QR) and Latin packaging text recognition (strictly separated from `fkpair://v1/` LAN pairing QRs), local `product_catalog`, and strictly manual opt-in Open Food Facts API v3 lookup (`GET` only, zero user photo uploads, ODbL / DbCL 1.0 / CC BY-SA attribution).
- **Direct Local Wi-Fi Sync & Shared Timers**: mDNS / Android NSD peer discovery (`_famkochbuch._tcp.`) bound to `NetworkCapabilities.TRANSPORT_WIFI`, mutual TLS + per-epoch `AES-256-GCM`, bidirectional one-time QR pairing with 6-digit SAS verification, device revocation with epoch key rotation, and foreground-service shared timers.
- **Universal Recipe Converter (Offline)**: Import & export across 8 formats (`Familienkochbuch`, `Schema.org JSON-LD / HTML`, `Cooklang`, `Mealie`, `Tandoor`, `Paprika`, `Nextcloud Cookbook`, and `RecipeSage`), including ZIP collections, image folders, preview reports, quality/duplicate checks, and preservation of unknown metadata.
- **Optional Local Voice & AI Integration (Phase 24)**: Disabled by default with zero cloud AI. Deterministic local command parser plus `LiteRT-LM 0.21.0` + `Qwen3-1.7B` (Dynamic INT4) integration with explicit user-confirmed HTTPS download, SHA-256 verification, and tool allowlist. *Note: native Android build and physical on-device offline inference verification remain pending (automated web/SQLite tests: 38 files, 328 tests passing).*
- **Encrypted Backups (`.kochbuch`)**: Password-protected full or selective exports using PBKDF2-SHA-256 (600,000 iterations) + AES-256-GCM with preview and conflict resolution on import.

## Project Website & Documentation

- German Project Website: https://pktmonitor.github.io/familienkochbuch/
- English Overview Page: https://pktmonitor.github.io/familienkochbuch/en/
- German Main README: [`README.md`](README.md)
- Changelog: [`CHANGELOG.md`](CHANGELOG.md)
- Privacy & Security Concept: [`docs/06_PRIVACY_SECURITY.md`](docs/06_PRIVACY_SECURITY.md)
- Release Notes (`v1.3.0-beta.1`): [`docs/RELEASE_1.3.0-beta.1.md`](docs/RELEASE_1.3.0-beta.1.md)

## Download & Build from Source

Precompiled beta artifacts (when published) are listed on [GitHub Releases](https://github.com/pktmonitor/familienkochbuch/releases) and built via [GitHub Actions Android APK workflow](.github/workflows/android-apk.yml).

To run tests and build the Android debug APK locally inside `app/` (requires Node.js 22+, Java 21, and Android SDK):

```bash
cd app
npm ci
npm run lint
npm run test
npm run build
npx cap sync android
cd android
./gradlew --no-daemon assembleDebug
```

Output: `app/android/app/build/outputs/apk/debug/app-debug.apk`.

## License

Copyright (C) 2026 pktmonitor  
Licensed under the **GNU General Public License v3.0 only (`GPL-3.0-only`)**. See [`LICENSE`](LICENSE).
