# Universal Recipe Converter – Analyse, Formatmatrix, Zwischenformat & Architektur

> **Status:** Konzept- und Architekturdokument (PROMPT 21). **Noch kein Anwendungscode implementiert.**  
> **Stand Repository:** `v1.3.0-beta.1`, Lizenz `GPL-3.0-only` (`LICENSE`), Datenbankschema `v20` (`app/src/services/database-service.ts:27`).  
> **Geltende Projektgrenzen:** Offline-First, keine Cloudserver, keine Telemetrie, kein automatisches Web-Scraping aus der Android-App (`docs/00_SCOPE.md:137-138`, `docs/00_SCOPE.md:152-153`, `AGENTS.md` §2). manueller Datei-Import nur mit Vorschau und ausdrücklicher Bestätigung (`docs/07_IMPORT_EXPORT_BACKUP.md:52-66`).

---

## 1. Zielsetzung & Abgrenzung

Ein herstellerübergreifender Rezept-Konverter soll vollständige Rezeptsammlungen lokal und ohne Cloud-Übertragung zwischen verschiedenen Kochbuch-Anwendungen konvertieren können:

1. **Interne Verwendung in der Familienkochbuch-App** (reiner Datei-Import/-Export im Browser-/WebView-Kontext mit Vorschau, Duplikaterkennung und Konfliktentscheidung).
2. **Optionale separate statische Webseite** (z. B. reine Client-Side-Web-App mit Web Worker, Zero-Upload, DSGVO-/datenschutzfreundlich — Dateien verlassen niemals das Gerät des Nutzers).

### Wichtige Abgrenzung zum bestehenden Scope
- Das bestehende Familienkochbuch-Archiv `.kochbuch` (`BACKUP_FORMAT = 'familienkochbuch-archive'`, `BACKUP_FORMAT_VERSION = 1`, `app/src/services/backup-service.ts:46-47`) ist ein **passwortgeschütztes JSON-Envelope** (`PBKDF2-SHA-256` mit 600.000 Iterationen + `AES-256-GCM`), **kein ZIP-Archiv**.
- In `app/package.json` ist derzeit **keine ZIP-, XML-, YAML- oder Schema-Validierungsbibliothek** installiert.
- `docs/00_SCOPE.md:137-138` stellt „Automatischer Rezeptimport“ und „Integration von Mealie oder Tandoor“ ausdrücklich zurück. Eine dateibasierte Offline-Konvertierung (ohne Server/API-Zugriff und ohne Scraping) berührt diese Ausschlüsse nicht direkt, erfordert aber vor einer späteren App-Integration eine bewusste Scope-Freigabe.

---

## 2. Ausführliche Formatmatrix (16 untersuchte Formate / Quellen)

Legende Bewertbarkeit:
- **Ja / Verifiziert:** öffentlich dokumentiert oder durch Primärquellen belegt.
- **Teilweise / Community:** keine formale Entwicklerspezifikation; Struktur aus offiziellen Hilfeartikeln und Open-Source-Importern bekannt.
- **Nicht vorhanden / Nicht zulässig:** offiziell nicht unterstützt oder aus rechtlichen/technischen Gründen ausgeschlossen.

### 2.1 Vollständige Vergleichstabelle (Kernmerkmale)

| Format / App | Offizieller Import | Offizieller Export | Dateiformat | Archivstruktur | Bildspeicherung | Lizenz / Rechtliches |
|---|---|---|---|---|---|---|
| **Mealie** | Ja: Backups (ZIP) + Migrationen (Tandoor, Nextcloud, Paprika, Chowdown, Plan to Eat, Recipe Keeper, Copy Me That, My Recipe Box, DVO Cook'n X3) | Ja: Admin-Backup (ZIP); per API/Export JSON-Strukturen | `.zip` mit `.json` | Vollbackup: `database.json` + `data/`; Rezeptlayout historisch/exportiert: `recipes/<slug>/<slug>.json` | Dateien im Archiv (z. B. `.webp` / Bilddateien) unter `data/` bzw. Rezeptordner | **AGPL-3.0** (Core-Repo `mealie-recipes/mealie`; einige Neben-Repos MIT) |
| **Tandoor Recipes** | Ja: Natives „Default“-ZIP, Schema.org JSON-LD, Nextcloud Cookbook, RecipeSage, Recipe Keeper u. a. | Ja: Natives „Default“-ZIP („ZIP-in-ZIP“); alternative Formate je Kontext | `.zip` | Verschachteltes `.zip` (einzelne Rezept-ZIPs/Ordner mit JSON; muss als Ganzes hochgeladen werden) | Bilddateien im Archiv referenziert | **AGPL-3.0 + Commons Clause** (kein kommerzielles Hosting/Verkauf) |
| **Paprika** | Ja: `.paprikarecipes`, `.paprikarecipe`, dokumentiertes YAML | Ja: `.paprikarecipes`, HTML (`index.html` + Einzeldateien), Druck-PDF | `.paprikarecipes` / `.paprikarecipe` / `.html` / `.yml` | `.paprikarecipes` = ZIP mit gzip-komprimierten `.paprikarecipe`-JSON-Dateien | `photo_data` (Base64 im JSON) + optional `image_url` | Proprietär (Kommerzielle App); Exportformat nicht als offener Standard lizenziert, aber strukturell einfach |
| **Nextcloud Cookbook** | Ja: Ordnerstruktur im Dateisystem + URL-Import (Schema.org JSON-LD) | Ja: Ordner-Download als `.zip` aus Nextcloud Files | `recipe.json` (JSON-LD) + Bilddateien | `Recipes/<Rezeptname>/recipe.json` + `full.jpg` (+ `thumb.jpg`) | Lokale Datei im Rezeptordner (`full.jpg`, variabel) | **AGPL-3.0-or-later** (`nextcloud/cookbook`) |
| **RecipeSage** | Ja: JSON-LD, `.zip` (Recipe Keeper u. a.), Bild-ZIP (OCR), Text, CSV, Markdown, HTML, DOCX | Ja: JSON-LD (`.json`), `.txt`, `.pdf`, `.csv` | `.json` (JSON-LD-ähnlich), `.txt`, `.csv`, `.pdf` | Flache JSON-LD-Datei (kein verpflichtender Medien-ZIP für Standardexport) | Überwiegend `image`-URLs (keine Einbettung im Standard-JSON-LD garantiert) | **AGPL-3.0** (privat/self-hosted frei; kommerzielle Nutzung erfordert separaten Lizenzkauf) |
| **Cooklang** | Ja: `.cook`-Dateien (inkl. YAML-Frontmatter) | Ja: Klartext `.cook`-Dateien (verwandt: `.cook.md`) | `.cook` (UTF-8 Klartext) | Flache Datei oder Ordnerbaum (kein eigenes ZIP-Format nötig) | Dateinamens-Konvention im selben Ordner (`Rezept.jpg`/`.png`/`.webp`; Schritte z. B. `Rezept.1.jpg`) oder Frontmatter | **MIT** (Spezifikation, Parser & CLI) |
| **Mela** | Ja: `.melarecipe`, `.melarecipes` | Ja: `.melarecipe` (einzeln), `.melarecipes` (Sammlung) | `.melarecipe` (JSON), `.melarecipes` (ZIP) | ZIP enthält einzelne `.melarecipe`-JSON-Dateien | `images`: Array mit **Base64-kodierten** Bild-Strings | App proprietär (Apple-Plattformen); Dateiformat **offen dokumentiert** auf `mela.recipes` |
| **Cookmate** *(ehem. My CookBook)* | Ja: `.mcb`, `.xml` (und weitere App-Quellen) | Ja: `.mcb` (mit Bildern), `.xml` (nur Text) | `.mcb` (ZIP mit XML + Bildern), `.xml` | Root-XML-Datei + Unterordner `images/` | Dateiname im XML (`<image>`) zeigt auf Datei in `images/` | Proprietär; keine formale Entwickler-Doku für Schema |
| **Recipe Keeper** | Ja: eigene Sicherung (`.zip`) + URL-/Datei-Importe | Ja: Backup-`.zip` mit HTML + `images/` | `.zip` mit `recipes.html` (oder Master-HTML) | Einzelnes Master-HTML + Bilderordner `images/` | Lokale Bilddateien in `images/`, im HTML verlinkt | Proprietär; keine formale Entwickler-Doku |
| **Chefkoch** *(Rezeptimport)* | Nicht zutreffend (Quellplattform) | **Kein offizieller Massenexport** | HTML mit eingebettetem Schema.org JSON-LD (und interne, unauthentifizierte JSON-Endpunkte, nicht offiziell freigegeben) | Einzelne Webseiten | Externe Bild-URLs | **AGB/Urheberrecht:** Automatisiertes Massen-Scraping i. d. R. untersagt; Live-Abruf in Familienkochbuch-App zusätzlich durch Offline-/No-Internet-Regel ausgeschlossen |
| **Schema.org Recipe / JSON-LD** | Standard-Austauschformat (u. a. Nextcloud, Tandoor, Mealie, RecipeSage) | Standard-Exportformat vieler Apps & Websites | `.json` / `.jsonld` / `<script type="application/ld+json">` | Keine Archivstruktur (reine Strukturdaten) | URL, Dateiname oder `ImageObject` (bei Dateiaustausch relativer Pfad nötig) | Offener Webstandard (W3C / Schema.org, CC BY-SA 3.0) |
| **JSON (generisch / `.kochbuch`)** | `.kochbuch` v1 nativ in Familienkochbuch (`backup-service.ts`) | `.kochbuch` v1 (verschlüsselt) + Shopping-JSON | `.json` / `.kochbuch` | `.kochbuch` = AES-256-GCM verschlüsselter JSON-Envelope mit `data` + `media` (Base64) | `.kochbuch`: `media[]` mit `dataBase64` + `sha256` | Familienkochbuch: **GPL-3.0-only**; generisches JSON: offener Standard |
| **XML (generisch / RecipeML / MasterCook)** | App-spezifisch (z. B. Cookmate `.xml`) | App-spezifisch | `.xml` | Optional in ZIP verpackt (wie `.mcb`) | Ohne ZIP nur Dateinamen/URLs | **Achtung RecipeML:** **NICHT Open Source!** Proprietäre FormatData-Lizenz verlangt u. a. Namensnennung, Änderungsverbot und **vorherige Erlaubnis für Software-Einsatz** → *nicht implementieren!* |
| **HTML** | Diverse Importer (Recipe Keeper, Paprika-HTML, Browser-Speicherung) | Paprika HTML, Recipe Keeper HTML, Web-Druckansicht | `.html` / `.htm` | Einzeldatei oder Ordner (`index.html` + Unterseiten + `images/`) | `<img src="...">` (lokale Datei, Data-URI oder URL) | Offener W3C-Standard |
| **Markdown** *(RecipeMD / YAML-MD)* | RecipeMD-Tools, Obsidian/Cooklang-MD, eigene Konverter | RecipeMD, Mela-Felder (Markdown-Strings) | `.md` / `.markdown` | Einzeldatei oder Ordnerbaum | Markdown-Bildlink (`![...](pfad.jpg)`) | **RecipeMD:** **LGPL-3.0+** (Spezifikation & Referenztools); generisches CommonMark: frei |
| **ZIP-Rezeptarchive** *(Container)* | Basiscontainer für Mealie, Tandoor, Paprika, Nextcloud, Mela, Cookmate, Recipe Keeper | Universal-Container für verlustfreie Übertragung inkl. Medien | `.zip` (bzw. umbenannt `.paprikarecipes`, `.melarecipes`, `.mcb`) | Manifest/Index + Datendateien + Medienordner | Echte Binärdateien (besser als Base64 für Speicher/Streaming) | Offenes Containerformat (APPNOTE); JS-Libraries z. B. `fflate` (**MIT**) |

---

### 2.2 Detailprüfung aller 12 Kriterien je Format

#### 1. Mealie
1. **Import:** Admin-Backup-Restore (`.zip`) sowie Migrationsassistent (`/group/migrations`) für Tandoor, Nextcloud Cookbook, Paprika, Chowdown, Plan to Eat, Recipe Keeper, Copy Me That, My Recipe Box, DVO Cook'n X3.
2. **Export:** Vollständiges Admin-Backup (`.zip`) und OpenAPI-basierte JSON-Exports.
3. **Dateiformat:** `.zip` mit JSON-Daten.
4. **Archivstruktur:** Vollbackup: `database.json` + `data/`. Einzel-/Rezeptexport-Layout: `recipes/<slug>/<slug>.json` + Assets.
5. **Bildspeicherung:** Lokale Dateien (häufig `.webp`) im Archiv.
6. **Zutatenstruktur:** Sehr reichhaltig (Menge, Einheit, Lebensmittel, Notiz, Titel/Gruppen, Verknüpfungen).
7. **Zubereitungsschritte:** Strukturierte Step-Objekte inkl. optionaler Abschnittstitel und Zutatenreferenzen.
8. **Kategorien & Tags:** Getrennte Listen für `categories`, `tags` und `tools`.
9. **Metadaten:** Zeiten, Portionen, Nährwerte, Notizen, Bewertungen, Quelle/URL, Org/Slug, Kommentare, Zeitstempel.
10. **Einschränkungen:** Exaktes JSON-Schema ändert sich zwischen Mealie-Major-Versionen (Pre-v1 vs. v1+); Vollbackup enthält Instanz-Daten außerhalb von Rezepten (Benutzer, Haushalte, Mealplans).
11. **Offizielle Doku:** Vorhanden (`mealie.io`, OpenAPI `/docs` bzw. `/openapi.json` jeder Instanz).
12. **Lizenz:** **AGPL-3.0** (`mealie-recipes/mealie`). Keine Code-Übernahme in ein `GPL-3.0-only`-Projekt; Format-Interoperabilität durch eigene Implementierung ist zulässig.

#### 2. Tandoor Recipes
1. **Import:** Natives „Default“-ZIP, Schema.org JSON-LD, Nextcloud Cookbook, RecipeSage, Recipe Keeper u. a.
2. **Export:** Natives „Default“-ZIP („ZIP-in-ZIP“).
3. **Dateiformat:** Verschachteltes `.zip` mit JSON-Dateien.
4. **Archivstruktur:** Äußeres ZIP mit inneren Rezept-ZIPs/Ordnern. Darf laut offizieller Doku nicht entpackt einzeln importiert werden.
5. **Bildspeicherung:** Bilddateien im Archiv.
6. **Zutatenstruktur:** Strukturiert (Menge, Einheit, Lebensmittel, Notiz, optional Gruppen/Steps).
7. **Zubereitungsschritte:** Strukturierte Step-Objekte (Anleitung, Zeit, Zutatenbezug).
8. **Kategorien & Tags:** Über `keywords` (Tags/Kategorien).
9. **Metadaten:** Arbeitszeit, Kochzeit, Wartezeit, Portionen, Quelle/URL, Nährwerte, Rating, interne IDs.
10. **Einschränkungen:** Verschachteltes ZIP erhöht Parsing-Komplexität und ZIP-Bomben-Risiko (Rekursionslimit erforderlich!); ohne laufende Instanz keine vollständige OpenAPI-Referenz im Repo.
11. **Offizielle Doku:** Vorhanden (`tandoor.dev` Import-/Export-Hinweise).
12. **Lizenz:** **AGPL-3.0 + Commons Clause** — Code darf **nicht** in Familienkochbuch übernommen werden und darf nicht kommerziell gehostet/verkauft werden. Nur eigene Implementierung der Datei-Einleselogik.

#### 3. Paprika Recipe Manager
1. **Import:** `.paprikarecipes`, `.paprikarecipe`, sowie dokumentiertes YAML-Textformat (`.yml`).
2. **Export:** `.paprikarecipes` (ZIP aus gzip-JSONs), HTML (`index.html` + Einzel-HTML-Seiten mit Schema-Metadaten), Druck-PDF.
3. **Dateiformat:** `.paprikarecipes` (ZIP → `.paprikarecipe` → gzip → UTF-8 JSON).
4. **Archivstruktur:** Flache Liste aus `<name>.paprikarecipe` im ZIP-Root.
5. **Bildspeicherung:** Base64-String in `photo_data` + optionale `image_url`.
6. **Zutatenstruktur:** Freitextblock, zeilengetrennt (`\n`) in `ingredients` (keine getrennten `quantity`/`unit`/`name`-Felder).
7. **Zubereitungsschritte:** Freitextblock, zeilengetrennt (`\n`) in `directions`.
8. **Kategorien & Tags:** String-Array `categories` (keine separaten Tags).
9. **Metadaten:** `uid`, `name`, `description`, `prep_time` (String!), `cook_time` (String!), `total_time` (String!), `servings` (String!), `source`, `source_url`, `rating` (0–5), `difficulty`, `notes`, `nutritional_info`, `on_favorites`, `created`.
10. **Einschränkungen:** Zweistufige Dekompression (ZIP + gzip); Zeiten und Portionen sind unstrukturierte Strings (z. B. `"1 hour"`, `"4 servings"`); Base64-Fotos blähen JSON stark auf.
11. **Offizielle Doku:** Nutzerdoku vorhanden (Support/Zendesk); `.paprikarecipes`-Struktur weitgehend durch Community/Open-Source belegt; YAML-Import dokumentiert.
12. **Lizenz:** Proprietäre App; eigene Interoperabilitäts-Implementierung für Nutzerdateien üblich, keine App-Assets/Code kopieren.

#### 4. Nextcloud Cookbook
1. **Import:** Ordnerstruktur direkt im Nextcloud-Dateisystem (`Recipes/`) + Web-URL-Import (Schema.org JSON-LD).
2. **Export:** Ordner-Download als `.zip` über Nextcloud Files.
3. **Dateiformat:** `recipe.json` (Schema.org JSON-LD).
4. **Archivstruktur:** `Recipes/<Rezeptname>/recipe.json` + `full.jpg` (+ optional `thumb.jpg`).
5. **Bildspeicherung:** Echte Bilddatei im selben Ordner (`full.jpg`, Dateiname teils variabel; `image`-Feld verweist darauf).
6. **Zutatenstruktur:** `recipeIngredient`: Array von Freitext-Strings (nicht in Menge/Einheit/Name getrennt).
7. **Zubereitungsschritte:** `recipeInstructions`: Array aus `HowToStep`-Objekten (oder Strings / `HowToSection`).
8. **Kategorien & Tags:** `recipeCategory` (String) + `keywords` (kommagetrennter String oder Array).
9. **Metadaten:** `name`, `description`, `author`, `datePublished`, `prepTime`/`cookTime`/`totalTime` (ISO 8601), `recipeCuisine`, `recipeYield`, `nutrition`, `url`.
10. **Einschränkungen:** Nur eine Kategorie vorgesehen; keine eingebauten Favoriten/Familienvorlieben; Ordnername muss für sichere Pfade bereinigt werden (Path Traversal!).
11. **Offizielle Doku:** Vorhanden (Nextcloud Cookbook GitHub Pages / Doku + `schema.org/Recipe`).
12. **Lizenz:** **AGPL-3.0-or-later** (`nextcloud/cookbook`). Eigene Implementierung des Schema.org-Ordnerlayouts ist unproblematisch.

#### 5. RecipeSage
1. **Import:** JSON-LD, `.zip` (u. a. Recipe Keeper, Bild-ZIP mit OCR), `.txt`, `.csv`, Markdown, HTML, DOCX.
2. **Export:** JSON-LD (`.json`), `.txt`, `.csv`, `.pdf`.
3. **Dateiformat:** JSON-LD (Schema.org-ähnlich).
4. **Archivstruktur:** Flache JSON-Datei (kein verpflichtendes ZIP-Archiv für Standardexport).
5. **Bildspeicherung:** Primär Bild-URLs; lokale Dateien werden beim Offline-Transfer nicht garantiert eingebettet.
6. **Zutatenstruktur:** Array von Freitext-Strings (Schema.org-Stil).
7. **Zubereitungsschritte:** `HowToStep`/String-Array.
8. **Kategorien & Tags:** Labels/Keywords.
9. **Metadaten:** Titel, Notizen, Rating, Quelle/URL, Zeiten, Portionen.
10. **Einschränkungen:** Externe Bild-URLs veralten oder sind offline nicht abrufbar; kein reiner Offline-Medienexport im Standard-JSON-LD garantiert.
11. **Offizielle Doku:** Nutzer-Hilfeseiten auf `recipesage.com`.
12. **Lizenz:** **AGPL-3.0** (persönlich frei; kommerziell lizenzpflichtig). Keine Code-Übernahme.

#### 6. Cooklang
1. **Import:** Natives `.cook`-Format.
2. **Export:** Natives `.cook`-Format (Klartext).
3. **Dateiformat:** `.cook` (UTF-8 Text mit `@Zutat{Menge%Einheit}`, `#Kochgeschirr{}`, `~Timer{Dauer%Einheit}` und YAML-Frontmatter `---`).
4. **Archivstruktur:** Einzeldatei oder Verzeichnisbaum.
5. **Bildspeicherung:** Namenskonvention (`Rezept.jpg`/`.png`/`.webp`, Schrittbilder `Rezept.1.jpg`) oder Frontmatter.
6. **Zutatenstruktur:** **Inline im Text strukturiert** (`@Mehl{200%g}`); ermöglicht automatische Extraktion mit Menge und Einheit!
7. **Zubereitungsschritte:** Fließtext-/Absatz-basiert mit eingebetteten Timern und Kochgeschirr.
8. **Kategorien & Tags:** YAML-Frontmatter `tags` (Liste).
9. **Metadaten:** YAML-Frontmatter (`title`, `author`, `servings`, `time`, `source`, beliebige eigene Keys); Legacy: `>> key: value`.
10. **Einschränkungen:** Keine getrennte klassische Zutatenliste ohne Konvertierung; mehrfaches Vorkommen derselben Zutat im Text erfordert ggf. Zusammenführung; YAML-Frontmatter ist optional/heterogen.
11. **Offizielle Doku:** Sehr gut dokumentiert (`cooklang.org/docs/spec/`).
12. **Lizenz:** **MIT** (Spezifikation & offizielle Parser wie `cooklang-rs`, `@cooklang/cooklang-ts`). **Voll kompatibel** mit `GPL-3.0-only`!

#### 7. Mela
1. **Import:** `.melarecipe` und `.melarecipes`.
2. **Export:** `.melarecipe` (einzeln) und `.melarecipes` (ZIP-Sammlung).
3. **Dateiformat:** JSON (`.melarecipe`) / ZIP aus JSONs (`.melarecipes`).
4. **Archivstruktur:** Flaches ZIP mit einzelnen `.melarecipe`-Dateien.
5. **Bildspeicherung:** `images`: Array aus **Base64-Strings** (mehrere Bilder möglich!).
6. **Zutatenstruktur:** Zeilengetrennter String (`ingredients`), Markdown-Überschriften (`# Gruppe`) und Links unterstützt.
7. **Zubereitungsschritte:** Zeilengetrennter String (`instructions`) mit Markdown (`#`, `*`, `**`, Links).
8. **Kategorien & Tags:** `categories`: String-Array (**keine Kommas** innerhalb eines Kategorienamens erlaubt!).
9. **Metadaten:** `id` (Pflichtfeld, URL ohne Schema oder UUID), `title`, `text` (Kurzbeschreibung), `notes`, `nutrition`, `source` (URL oder Text), weitere optionale Felder (unbekannte werden beim Import ignoriert).
10. **Einschränkungen:** Komma-Verbot in Kategorien; Markdown-Formatierung in Zutaten/Schritten muss sauber normalisiert oder für Round-Trip erhalten werden; Base64-Bilder erhöhen Speicherverbrauch.
11. **Offizielle Doku:** **Ja**, offiziell und frei dokumentiert (`mela.recipes/format/`).
12. **Lizenz:** App proprietär (Apple); Format bewusst offen dokumentiert für Portabilität.

#### 8. Cookmate *(ehemals My CookBook)*
1. **Import:** `.mcb` und `.xml`.
2. **Export:** `.mcb` (mit Bildern) und `.xml` (nur Text).
3. **Dateiformat:** `.mcb` = ZIP-Archiv mit XML-Datei + `images/`-Ordner.
4. **Archivstruktur:** Root-XML + `images/`.
5. **Bildspeicherung:** Lokale Dateien in `images/`, referenziert über `<image>` im XML.
6. **Zutatenstruktur:** XML-Tag `<ingredients>` (meist CDATA-Freitextblock).
7. **Zubereitungsschritte:** XML-Tag `<instructions>` (meist CDATA-Freitextblock).
8. **Kategorien & Tags:** XML-Tag `<category>`.
9. **Metadaten:** `<title>`, `<url>`, `<comment>`, `<yield>`, `<prepTime>`, `<cookTime>`, `<image>` (Details variieren leicht je App-Version).
10. **Einschränkungen:** Keine offizielle XSD-/Schema-Spezifikation; XML-Export allein verliert Bilder; XML-Sicherheit (XXE/Entity Expansion!) zwingend beachten.
11. **Offizielle Doku:** Nur allgemeine Anwenderhilfe (`cookmate.blog`).
12. **Lizenz:** Proprietär; Formatstruktur basiert auf gängigen XML-Exports/Community-Parsern.

#### 9. Recipe Keeper
1. **Import:** Eigene Backup-`.zip` (sowie diverse App-/Web-Importe).
2. **Export:** `.zip`-Backup mit HTML (`recipes.html` / Master-HTML) und Bilderordner (`images/`).
3. **Dateiformat:** `.zip` mit HTML + Bildern.
4. **Archivstruktur:** Eine zentrale HTML-Datei für die gesamte Sammlung + Unterordner `images/`.
5. **Bildspeicherung:** Lokale Dateien in `images/`, im HTML verlinkt.
6. **Zutatenstruktur:** HTML-Struktur (Textzeilen/Elemente im Dokument, nicht als reines JSON getrennt).
7. **Zubereitungsschritte:** HTML-Blöcke/Absätze.
8. **Kategorien & Tags:** Im HTML-Layout codiert (variiert je Exportversion).
9. **Metadaten:** Titel, Kategorien, Portionen, Zeiten, Quelle, Notizen (Layout-abhängig!).
10. **Einschränkungen:** Fragiles HTML-Parsing bei App-Updates; kein offizielles JSON-/XML-Schema; keine garantierte vollständige Round-Trip-Treue beim Re-Export.
11. **Offizielle Doku:** Nur Anwenderhilfe (`recipekeeperonline.com`).
12. **Lizenz:** Proprietär.

#### 10. Chefkoch *(Rezeptimport)*
1. **Import:** Nicht zutreffend (Quelle).
2. **Export:** Kein offizieller Massenexport für Rezeptsammlungen.
3. **Dateiformat:** Webseiten-HTML mit `<script type="application/ld+json">` (`schema.org/Recipe`); zusätzlich existieren in Community-Tools genutzte inoffizielle Endpunkte (z. B. `api.chefkoch.de/v2`), die jedoch **nicht als stabile öffentliche API freigegeben** sind.
4. **Archivstruktur:** Keine.
5. **Bildspeicherung:** Externe CDN-URLs.
6. **Zutatenstruktur:** Im JSON-LD als String-Array (`recipeIngredient`); auf Webseite getrennt.
7. **Zubereitungsschritte:** Im JSON-LD als `HowToStep`/Text.
8. **Kategorien & Tags:** `recipeCategory`, `keywords`.
9. **Metadaten:** Zeiten (ISO 8601), Portionen, Bewertungen (im Familienkochbuch ohnehin ausgeschlossen), Autor, Quelle.
10. **Einschränkungen:** Kein legaler/stabiler Bulk-Export; URL-Abruf aus der App heraus widerspricht dem Offline-/No-Internet-Prinzip; Urheberrecht an Texten/Fotos bei Weiterverbreitung.
11. **Offizielle Doku:** Keine öffentliche Export-/API-Doku für Dritt-Apps.
12. **Lizenz / Rechtliches:** **AGB-Einschränkung:** Automatisiertes Massen-Scraping und Weiterverbreitung sind untersagt. **Empfehlung:** **Kein** aktives Chefkoch-Scraping und keine inoffizielle API einbauen! Stattdessen ausschließlich *manuell vom Nutzer gespeicherte lokale HTML-/JSON-LD-Dateien* für den privaten Eigenbedarf über den generischen **Schema.org / HTML-Importer** auslesen.

#### 11. Schema.org Recipe / JSON-LD
1. **Import / Export:** Weltweiter De-facto-Standard (u. a. Nextcloud, Tandoor, Mealie, RecipeSage, Suchmaschinen).
2. **Dateiformat:** `.json` / `.jsonld` oder eingebettet in HTML (`<script type="application/ld+json">`, auch als Array oder `@graph`).
3. **Archivstruktur:** Keine eigene (kann in ZIP mit Medien gepackt werden).
4. **Bildspeicherung:** String (URL/Pfad), String-Array oder `ImageObject`.
5. **Zutatenstruktur:** `recipeIngredient` (String-Array; Mengen/Einheiten müssen geparst werden).
6. **Zubereitungsschritte:** `recipeInstructions` als String, String-Array, `HowToStep[]` oder `HowToSection[]` (mit verschachtelten `itemListElement`).
7. **Kategorien & Tags:** `recipeCategory` (String oder Array), `recipeCuisine`, `keywords`.
8. **Metadaten:** `name`, `description`, `author`, `datePublished`, `prepTime`, `cookTime`, `totalTime` (ISO 8601), `recipeYield`, `nutrition` (`NutritionInformation`), `recipeIngredient`, `tool`, `suitableForDiet`, `url`, `aggregateRating` *(im Familienkochbuch nicht übernehmen!)*.
9. **Einschränkungen:** Sehr permissive Praxis im Web (mal String, mal Array, mal `@graph`, fehlende `PT`-Präfixe bei Zeiten, relative Bildpfade, HTML-Entities).
10. **Offizielle Doku:** `https://schema.org/Recipe` (sehr umfassend).
11. **Lizenz:** Offener Standard (CC BY-SA 3.0 für Schema.org-Vokabular).

#### 12. JSON (generisch & Familienkochbuch `.kochbuch`)
1. **Import / Export:** `.kochbuch` v1 ist bereits in `app/src/services/backup-service.ts` implementiert (inkl. Vorschau, Duplikaterkennung und Konfliktprüfung).
2. **Dateiformat:** `.kochbuch` = JSON-Envelope (`EncryptedBackupEnvelope`: `format`, `formatVersion`, `kdf`, `cipher`, `ciphertextBase64`); entschlüsselt `BackupDataBundle`.
3. **Archivstruktur:** Ein JSON-Dokument inkl. `recipes`, `recipeCategories`, `recipeIngredients`, `recipeSteps`, `media` (und optional Familie/Wochenplan/Historie/Vorrat/Einkaufsliste).
4. **Bildspeicherung:** `media[]` mit `id`, `mimeType` (`image/jpeg`, `image/png`, `image/webp`), `dataBase64`, `sha256` (Limits: 200 MB Archiv, 25 MB je Bild, `backup-service.ts:49-56`).
5. **Zutatenstruktur:** Voll strukturiert (`name`, `quantity: number | null`, `unit`, `position`, `pantry_item_id`, `pantry_link_mode`).
6. **Zubereitungsschritte:** Strukturiert (`id`, `recipe_id`, `instruction`, `position`).
7. **Kategorien & Tags:** `category` + `category_id` + `category_ids` (Referenz auf `recipe_categories` mit Farbe/Icon) + `suitable_meal_type_ids`.
8. **Metadaten:** `default_servings`, `preparation_minutes`, `cooking_minutes`, `is_favorite`, `created_at`, `updated_at`, `archived_at`.
9. **Einschränkungen:** Passwortgeschützt (Konverter-Webseite muss Entschlüsselung rein lokal per Web Crypto API durchführen); keine Felder für `sourceUrl`, `nutrition`, `author`, `tags`, `notes`, `stepSections` im aktuellen Familienkochbuch-Schema v20.
10. **Offizielle Doku:** `docs/07_IMPORT_EXPORT_BACKUP.md` & `app/src/services/backup-service.ts`.
11. **Lizenz:** `GPL-3.0-only`.

#### 13. XML (generisch / Cookmate XML / RecipeML)
1. **Import / Export:** Je nach Dialekt (Cookmate `.xml` direkt; weitere Altformate nur bei klarem Bedarf).
2. **Dateiformat:** `.xml` (UTF-8, teils andere Zeichensätze).
3. **Archivstruktur:** Einzeldatei oder in ZIP mit `images/`.
4. **Bildspeicherung:** Ohne ZIP nicht enthalten (nur Dateiname/URL).
5. **Zutaten/Schritte/Metadaten:** Abhängig vom Dialekt (Cookmate siehe oben).
6. **Einschränkungen:** **XXE / Billion-Laughs-Risiko** → Parser muss externe Entities und DTD-Expansion strikt deaktivieren.
7. **Offizielle Doku:** **RecipeML** hat DTD auf `formatdata.com`.
8. **Lizenz-Warnung:** **RecipeML ist NICHT Open Source!** Laut FormatData-Lizenz sind Änderungen unzulässig, Namensnennung ist Pflicht und der **Einsatz in Software erfordert vorherige Erlaubnis**. → **RecipeML bewusst nicht implementieren!** (Cookmate-XML nur als separates Dialekt-Profil; später ggf. Open-Format wie Schema.org bevorzugen.)

#### 14. HTML
1. **Import:** Primär über eingebettetes Schema.org JSON-LD (`<script type="application/ld+json">`), optional Microdata (`itemtype="https://schema.org/Recipe"`), sowie spezifische Exports (Paprika-HTML, Recipe Keeper `recipes.html`).
2. **Export:** Lesbare Offline-HTML-Übersicht/Einzelseiten inkl. eingebettetem JSON-LD (nützlich für Archivierung, Browser & Druck-zu-PDF!).
3. **Dateiformat:** `.html` / `.htm`.
4. **Bildspeicherung:** `<img>` (lokaler Pfad im ZIP, Data-URI oder URL).
5. **Zutaten/Schritte/Kategorien/Metadaten:** Exakt strukturiert, sofern JSON-LD eingebettet ist; sonst Heuristik/Layout-abhängig (fehleranfällig).
6. **Einschränkungen:** **XSS-Risiko**! Fremdes HTML darf **niemals** per `v-html`/`innerHTML` im App-/Web-Kontext gerendert werden; Parsing nur über `DOMParser` (isoliert) mit Textextraktion und HTML-Stripping.
7. **Offizielle Doku:** W3C HTML / Schema.org.
8. **Lizenz:** Offener Standard.

#### 15. Markdown *(RecipeMD & YAML-Frontmatter Markdown)*
1. **Import / Export:** **RecipeMD** (CommonMark-basiert: `# Titel`, Beschreibung, `*tags*`, `**Portionen**`, `---`, Zutaten als `- *Menge* Zutat` mit `## Gruppe`, `---`, Zubereitung) sowie gängiges **Markdown mit YAML-Frontmatter**.
2. **Dateiformat:** `.md`.
3. **Bildspeicherung:** Standard-Markdown-Bildreferenz (`![Alt](bild.jpg)`) im selben Ordner/ZIP.
4. **Zutatenstruktur:** Bei RecipeMD semi-strukturiert (`*1 cup* flour`); bei YAML-MD je nach Konvention.
5. **Zubereitungsschritte:** Freier Markdown-Text (Absätze oder nummerierte Liste).
6. **Kategorien & Tags:** Kursive Zeile (RecipeMD) bzw. `tags`/`categories` im YAML-Frontmatter.
7. **Metadaten:** RecipeMD unterstützt nativ keine standardisierten Zeiten/Nährwerte/Quellen-Keys (können optional über Frontmatter oder HTML-Kommentar/Extension ergänzt werden).
8. **Einschränkungen:** Uneinheitliche Wildwuchs-Dialekte außerhalb von RecipeMD; Verlust bei komplexen Metadaten ohne Frontmatter-Erweiterung.
9. **Offizielle Doku:** `recipemd.org`.
10. **Lizenz:** **RecipeMD** steht unter **LGPL-3.0+** (mit `GPL-3.0-only` kompatibel bei dynamischem Linking / als separates Paket; alternativ eigene kleine TS-Implementierung nach Spec).

#### 16. ZIP-basierte Rezeptarchive *(Container)*
1. **Rolle:** Kein eigenes Datenmodell, sondern **Transport-Container** für `.zip`, `.paprikarecipes`, `.melarecipes`, `.mcb`, Mealie-, Tandoor-, Nextcloud- und Recipe-Keeper-Exports sowie ein optionales offenes Export-Format des Konverters (**Universal Recipe Bundle `.urb.zip`** oder `.zip` mit `manifest.json` + `recipes/*.json` + `media/*`).
2. **Sicherheitsanforderungen (Pflicht!):**
   - **Zip-Slip / Path Traversal** blockieren (`..`, führendes `/`, Backslashes `\`, Symlinks).
   - **Zip-Bomben-Schutz:** Max. Archivgröße, max. entpackte Gesamtgröße, max. Dateianzahl, max. Kompressionsfaktor, max. Verschachtelungstiefe (besonders bei Tandoor „ZIP-in-ZIP“ = max. Tiefe `2`).
   - **MIME- & Magic-Byte-Prüfung** für Bilder (`image/jpeg`, `image/png`, `image/webp`; optional Heic/Avif nur als nicht-konvertierter Roh-Anhang oder Warnung).
3. **Lizenz:** Offener Standard; JS-Bibliothek `fflate` (**MIT**) oder `jszip` (**MIT**) voll kompatibel.

---

## 3. Untersuchung bestehender Open-Source-Implementierungen & Lizenzkompatibilität

Die Familienkochbuch-App steht unter **`GPL-3.0-only`** (`LICENSE`). Daraus ergibt sich für Wiederverwendung:

| Bibliothek / Projekt | Sprache | Lizenz | Kompatibel mit `GPL-3.0-only`? | Empfehlung |
|---|---|---|---|---|
| **`fflate`** | TS/JS | **MIT** | **Ja** | **Empfohlen** für ZIP + gzip (`.paprikarecipe`!), ca. 8 kB Core, Web-Worker-fähig, ideal für App & Browser-Webseite. |
| **`jszip`** | JS | **MIT** | **Ja** | Gute Alternative, aber deutlich größer als `fflate` und ohne Streaming-/Worker-Leichtgewicht für gzip. |
| **`fast-xml-parser`** | JS/TS | **MIT** | **Ja** | **Empfohlen** für Cookmate-`.xml`/`.mcb` (Entities/DTD-Expansion deaktivierbar, browser- & Node-tauglich). |
| **`yaml`** | JS/TS | **ISC** | **Ja** | **Empfohlen** für Cooklang-YAML-Frontmatter, Paprika-YAML und Markdown-Frontmatter. |
| **`zod`** | TS | **MIT** | **Ja** | **Empfohlen** für strikte Laufzeitvalidierung aller Eingabe- und Zwischenformat-Objekte. |
| **`@cooklang/cooklang-ts` / `cooklang-rs`** | TS / Rust | **MIT** | **Ja** | Sehr gute Option für Cooklang-Adapter (vor Installation konkrete Paketversion & Browser-Bundling prüfen!). |
| **`recipemd-ts`** | TS | **LGPL-3.0** *(Ref. RecipeMD)* | **Ja** (LGPL-3.0 kompatibel) | Prüfen, ob Paket gepflegt und browserfähig ist; sonst kompakter eigener RecipeMD-Adapter nach offener Spec. |
| **`parse-ingredient`** | TS/JS | **MIT** | **Ja** | Nur für englische Einheiten stark; für Deutsch existiert bereits das eigene, getestete **`app/src/services/ingredient-parser.ts`**! Kombination/Erweiterung um englische/US-Einheiten (`cup`, `tbsp`, `tsp`, `oz`, `lb`) prüfen. |
| **`hhursev/recipe-scrapers`** | Python *(Community-TS-Ports)* | **MIT** | **Ja** (Lizenz) | Für Online-Scraping konzipiert — **nicht** in der Offline-App nutzen; lediglich als Wissensquelle für Schema.org-Randfälle heranziehen. |
| **Mealie** | Python/TS | **AGPL-3.0** | **Nein** *(Copyleft-Konflikt / Netzwerkklausel)* | **Keinen Code übernehmen!** Nur Format-Dokumentation & eigene Test-Fixtures nutzen. |
| **Tandoor Recipes** | Python/TS | **AGPL-3.0 + Commons Clause** | **Nein** | **Keinen Code übernehmen!** Nur Format-Struktur per eigenem Adapter lesen. |
| **RecipeSage** | TS/JS | **AGPL-3.0** | **Nein** | **Keinen Code übernehmen!** |
| **Nextcloud Cookbook** | PHP/JS | **AGPL-3.0-or-later** | **Nein** | **Keinen Code übernehmen!** (Nutzt ohnehin offenes Schema.org JSON-LD.) |
| **RecipeML** | DTD | **Proprietär / Restriktiv** | **Nein** | **Nicht implementieren** (Lizenz verlangt vorherige Software-Genehmigung). |

---

## 4. Gemeinsames internes Zwischenformat (IR – Intermediate Representation)

Das Ziel ist ein **anbieterunabhängiges, strikt versioniertes, möglichst verlustfreies JSON-Zwischenformat** (`UniversalRecipeBundle`, Schema-Version `1.0.0`).

### 4.1 Designprinzipien für Verlustfreiheit
1. **Rohtext + Struktur parallel speichern:** Zutaten behalten immer `rawText` *und* optionale geparste Felder (`quantity`, `unit`, `name`). So geht bei Apps mit Freitext (Paprika, Nextcloud, Mela) niemals Information verloren.
2. **Abschnitte/Gruppen unterstützen:** Auch wenn Familienkochbuch v20 flache Listen verwendet, erhält die IR `group?: string` an Zutaten und `sectionTitle?: string` an Schritten (für Mealie, Tandoor, Mela, Schema.org `HowToSection`, RecipeMD).
3. **Klare Medientrennung:** Medien werden als eigene Entitäten (`media[]`) mit stabiler `id`, `sha256`, `mimeType`, `role` (`main` | `step` | `gallery`), optional `stepIndex` und Quelle (`embedded` Binärbytes im Bundle vs. `externalUrl` vs. `missing`) geführt.
4. **Durations als Sekunden/Minuten + Rohwert:** `prepTime`, `cookTime`, `totalTime` speichern sowohl normalisierte Minuten (`minutes?: number`) als auch `raw?: string` (z. B. `"ca. 45 Min. + 2 Std. Ruhezeit"`).
5. **Unbekannte Felder & Extensions erhalten (`extensions` + `sourceRaw`):** Unbekannte Herstellerfelder (z. B. Mealie-`orgURL`/Tools, Paprika-`difficulty`, Cookmate-Custom-Tags) werden pro Rezept in `extensions[formatId]` unverändert mitgeführt, sodass ein Round-Trip (`A → IR → A`) weitestgehend verlustfrei bleibt.
6. **Konversionsbericht als Erstklass-Ergebnis:** Jeder Import/Export liefert neben den Daten ein maschinenlesbares `ConversionReport`-Protokoll mit Verlusten, Warnungen, unaufgelösten Bildern und Feld-Kategorisierung.

### 4.2 Vorgeschlagene TypeScript-Struktur (Konzept, noch nicht angelegt)

```ts
export const IR_FORMAT = 'universal-recipe-bundle';
export const IR_SCHEMA_VERSION = '1.0.0';

export type FieldConversionStatus =
  | 'exact'       // Vollständig verlustfrei konvertierbar
  | 'partial'     // Teilweise/normalisiert (z. B. String->Zahl, Gruppe abgeflacht)
  | 'unsupported' // Vom Zielformat nicht unterstützt (optional in Notiz/Beschreibung oder verworfen)
  | 'unknown';    // Unbekanntes Zusatzfeld (in extensions aufbewahrt)

export interface UniversalRecipeBundle {
  format: typeof IR_FORMAT;
  schemaVersion: typeof IR_SCHEMA_VERSION;
  createdAt: string; // ISO-8601 UTC
  sourceFormat: ConverterFormatId;
  sourceAppVersion?: string;
  recipes: UniversalRecipe[];
  media: UniversalMediaAsset[];
  /** Sammlungsweite, nicht einem einzelnen Rezept zugeordnete Daten */
  collectionExtensions?: Record<string, unknown>;
}

export interface UniversalRecipe {
  id: string;                     // Stabile UUID (oder abgeleitete/erhaltene Quell-ID)
  externalIds?: Record<string, string>; // z. B. { paprika: "...", mealie: "slug", kochbuch: "uuid" }
  title: string;
  description?: string;
  notes?: string;                 // Allgemeine Rezeptnotizen / Kommentare
  source?: {
    name?: string;                // Autor / Buch / Person
    url?: string;                 // Ursprungs-URL (nur Datenfeld, kein automatischer Abruf!)
  };
  yield?: {
    servings?: number;            // Numerische Portionszahl
    text?: string;                // z. B. "4 Portionen" oder "1 Springform (26 cm)"
  };
  times?: {
    prep?: DurationValue;
    cook?: DurationValue;
    rest?: DurationValue;         // Zieh-/Ruhe-/Kühlzeit
    total?: DurationValue;
  };
  categories: string[];           // Hauptkategorien
  tags: string[];                 // Schlagworte / Keywords
  cuisine?: string[];             // Landesküche (z. B. "Italienisch")
  diets?: string[];               // Hinweis: Familienkochbuch ignoriert Allergie-Verwaltung!
  isFavorite?: boolean;
  difficulty?: string;
  ingredients: UniversalIngredient[];
  steps: UniversalStep[];
  tools?: string[];               // Kochgeschirr (z. B. aus Cooklang #Topf{} oder Mealie)
  nutrition?: UniversalNutrition;
  mediaRefs: UniversalMediaRef[];
  timestamps?: {
    createdAt?: string;
    updatedAt?: string;
    publishedAt?: string;
    archivedAt?: string;
  };
  /** Nicht vom Kernmodell abgedeckte, aber bekannte/unbekannte Zusatzdaten je Format */
  extensions?: Record<string, Record<string, unknown>>;
  /** Optionaler Hinweis auf ursprüngliche Sprach-/Formatdetails */
  locale?: string;
}

export interface DurationValue {
  minutes?: number;
  raw?: string;                   // z. B. "PT1H15M" oder "ca. 1 Std."
}

export interface UniversalIngredient {
  position: number;
  rawText: string;                // Immer erhalten (für Verlustfreiheit!)
  name?: string;
  quantity?: number | null;
  quantityMax?: number | null;    // Für Bereiche wie "2–3"
  unit?: string;
  note?: string;                  // z. B. "fein gewürfelt", "optional"
  group?: string;                 // Abschnittsüberschrift (z. B. "Für die Sauce")
  isHeaderOnly?: boolean;
  optional?: boolean;
}

export interface UniversalStep {
  position: number;
  sectionTitle?: string;          // z. B. Schema.org HowToSection / Mealie-Titel
  text: string;                   // Klartext bzw. normalisierte Anleitung
  rawMarkup?: string;             // Optional Original-Markdown/Cooklang-Zeile
  durationSeconds?: number;       // Erkannter/expliziter Timer (~{15%min})
  mediaIds?: string[];            // Optional Schrittbilder
  ingredientPositions?: number[]; // Optional Verknüpfung zu Zutaten (Tandoor/Mealie)
}

export interface UniversalMediaAsset {
  id: string;
  sha256?: string;
  mimeType?: string;              // z. B. 'image/jpeg' | 'image/png' | 'image/webp'
  filenameHint?: string;
  byteSize?: number;
  storage:
    | { kind: 'binary-ref'; path: string } // In ZIP-Archiv / Browser-Blob-Map
    | { kind: 'external-url'; url: string }
    | { kind: 'missing'; originalRef: string };
}

export interface UniversalMediaRef {
  mediaId: string;
  role: 'main' | 'step' | 'gallery';
  stepPosition?: number;
}

export interface UniversalNutrition {
  raw?: string;                   // z. B. Mela/Paprika Freitext
  calories?: string;
  protein?: string;
  fat?: string;
  saturatedFat?: string;
  carbohydrates?: string;
  fiber?: string;
  sugar?: string;
  sodium?: string;
}

export interface ConversionIssue {
  severity: 'info' | 'warning' | 'error';
  status: FieldConversionStatus;
  recipeId?: string;
  recipeTitle?: string;
  fieldPath: string;
  message: string;
}

export interface ConversionReport {
  sourceFormat: ConverterFormatId;
  targetFormat: ConverterFormatId;
  recipeCountIn: number;
  recipeCountOut: number;
  mediaEmbedded: number;
  mediaExternalOnly: number;
  mediaMissing: number;
  issues: ConversionIssue[];
}
```

### 4.3 Verlust- und Feldklassifizierung (IR ↔ Familienkochbuch Schema `v20`)

| Kategorie | Felder | Verhalten beim Import in Familienkochbuch (`v20`) | Verhalten beim Export aus Familienkochbuch (`v20`) |
|---|---|---|---|
| **Vollständig konvertierbar (`exact`)** | `title` ↔ `name`, `description` ↔ `description`, `yield.servings` ↔ `default_servings`, `times.prep.minutes` ↔ `preparation_minutes`, `times.cook.minutes` ↔ `cooking_minutes`, `ingredients[].{name, quantity, unit, position}`, `steps[].{text, position}`, `media[role=main]` ↔ `main_photo_id` (`jpeg`/`png`/`webp`), `isFavorite` ↔ `is_favorite`, `timestamps.{createdAt, updatedAt, archivedAt}` | Direkt verlustfrei in `recipes`, `recipe_ingredients`, `recipe_steps`, `media_assets` | Direkt verlustfrei aus `BackupDataBundle` |
| **Teilweise konvertierbar (`partial`)** | `ingredients[].group` / `steps[].sectionTitle` (Familienkochbuch ist flach → optional Präfix z. B. `"[Sauce] "` in Notiz/Schritttext, nur nach Wahl in Vorschau); `ingredients[].rawText` (nur Menge/Einheit/Name gespeichert; Mengenbereiche `2–3` über bestehenden `ingredient-parser.ts` als Freitext mit `quantity: null`); `categories[]` + `tags[]` (Mapping auf `Hauptgericht`, `Suppe / Vorspeise`, `Beilage` oder benutzerdefinierte `recipe_categories`); `times.total` ohne `prep`/`cook` (als `cooking_minutes` oder Hinweis); `yield.text` ohne Zahl (Fallback `4` mit Warnhinweis) | Transparente Warnung im `ConversionReport` + editierbare Vorschau | `category_ids` → Kategorie-Namen als `categories[]`; `suitable_meal_type_ids` nur als `extensions.kochbuch` |
| **Nicht unterstützt (`unsupported`)** | `source.url`, `source.name`, `notes`, `nutrition`, `difficulty`, `cuisine`, `diets`, `tools`, `step.mediaIds` (Schrittbilder), `media[role=gallery]` (Mehrfachbilder), `aggregateRating` *(Sternebewertungen im Familienkochbuch dauerhaft ausgeschlossen! `docs/00_SCOPE.md:149`)*, Allergie-Flags *(dauerhaft ausgeschlossen! `docs/00_SCOPE.md:148`)* | **Nicht stillschweigend verlieren:** Optional auf Nutzerwunsch (Checkbox in Vorschau) `notes`/`source` als Anhang an `description` anhängen; Bewertungen und Allergie-Verwaltung werden **nicht** übernommen | Nicht in `recipes` vorhanden (bei `.kochbuch`-Export natürlich weiterhin voll enthalten: `pantry_item_id`, `pantry_link_mode`, `family_members`, `weekly_plans`, `cooking_events` etc.) |
| **Unbekannte Zusatzinformationen (`unknown`)** | Format-spezifische Extra-Keys (z. B. `mealie.*`, `tandoor.*`, `paprika.uid`, `mela.id`, unbekannte JSON-Properties, unbekannte YAML-Frontmatter-Keys) | Im Converter-IR unter `extensions[formatId]` unverändert bewahrt; bei direktem App-Import verworfen (mit Hinweis im Bericht) | Im Universal-Konverter beim Export ins selbe Format wieder zurückgeschrieben |

> **Wichtige Beobachtung für Familienkochbuch-Qualität:** Allein ein optionales separates Export-/Import-Modul für **alle** bestehenden Nutzer erfordert **keine Datenbankmigration** auf Schema `v21`. Erst wenn künftig Felder wie `source_url` oder `notes` dauerhaft in der App selbst gespeichert werden sollten, wäre eine gezielte, versionierte Migration nötig (hierfür liegt noch kein Auftrag vor).

---

## 5. Gemeinsame Architektur: App + separate Webseite

Der Konvertierungskern wird als **reines, plattformunabhängiges TypeScript-Paket** ohne DOM-, Capacitor-, SQLite- oder Node.js-Abhängigkeiten entworfen.

```text
packages/recipe-converter-core/       (oder zunächst app/src/converter/ als Modul mit strenger Isolation)
├── src/
│   ├── ir/
│   │   ├── types.ts                  # UniversalRecipeBundle, ConversionReport, FieldStatus
│   │   └── schema.ts                 # Zod-Validierung & Sanitizing
│   ├── archive/
│   │   ├── zip-guard.ts              # fflate-Wrapper mit Zip-Slip-, Zip-Bomb-, Tiefen- & Größenlimits
│   │   └── media-utils.ts            # Magic-Byte-Erkennung (JPEG/PNG/WebP), SHA-256 (Web Crypto API)
│   ├── parsers/
│   │   ├── ingredient-text.ts        # Bridge zu/Reuse von ingredient-parser.ts (DE + optional EN-Einheiten)
│   │   ├── duration.ts               # ISO 8601 (PT1H30M) + DE/EN-Freitext ("1 Std. 15 Min.")
│   │   └── html-sanitize.ts          # Reiner Text-/JSON-LD-Extraktor (kein innerHTML/XSS)
│   ├── adapters/
│   │   ├── registry.ts               # Format-Erkennung (Magic-Bytes, Endung, Struktur-Sniffing)
│   │   ├── kochbuch-adapter.ts       # .kochbuch v1 (Ent-/Verschlüsselung optional via Web Crypto API)
│   │   ├── schema-org-adapter.ts     # JSON-LD + eingebettetes HTML (deckt auch Basis von Chefkoch-Dateien ab)
│   │   ├── nextcloud-adapter.ts      # Recipes/<Name>/recipe.json + full.jpg
│   │   ├── paprika-adapter.ts        # .paprikarecipes (ZIP + gzip + JSON) + HTML
│   │   ├── mela-adapter.ts           # .melarecipe / .melarecipes
│   │   ├── cooklang-adapter.ts       # .cook + YAML-Frontmatter + Bildkonvention
│   │   ├── recipemd-adapter.ts       # RecipeMD + YAML-Frontmatter Markdown
│   │   ├── cookmate-adapter.ts       # .mcb (ZIP + XML + images/) & .xml (fast-xml-parser, DTD aus)
│   │   ├── recipe-keeper-adapter.ts  # .zip (recipes.html + images/)
│   │   ├── mealie-adapter.ts         # Mealie-ZIP / Rezept-JSON (Versionserkennung v1+)
│   │   ├── tandoor-adapter.ts        # Tandoor „Default“-ZIP (ZIP-in-ZIP, Max-Tiefe 2)
│   │   ├── recipesage-adapter.ts     # RecipeSage JSON-LD
│   │   └── html-export-adapter.ts    # Statisches Offline-HTML + eingebettetes JSON-LD
│   └── pipeline.ts                   # detectFormat() -> parse() -> validate() -> convert() -> report()
```

### Einsatz in beiden Zielumgebungen

| Aspekt | Familienkochbuch-App (`app/`) | Separate Konverter-Webseite (z. B. `converter-web/` oder eigenes Repo) |
|---|---|---|
| **Laufzeit** | Android WebView (Capacitor) + Web-Preview | Jeder moderne Browser (GitHub Pages / statisches Hosting, **0 € Serverkosten**) |
| **Netzwerk / Datenschutz** | **100 % offline**, kein Internetaufruf | **100 % clientseitig** (Dateien verlassen niemals das Gerät; kein Upload, kein Backend, kein Tracking) |
| **Große Archive / UI-Blockade** | `Web Worker` für ZIP/gzip/PBKDF2/JSON-Parsing | `Web Worker` für flüssiges Drag-&-Drop großer Archive (z. B. 500+ Rezepte mit Bildern) |
| **Binär-/Dateispeicher** | `File` / `ArrayBuffer` → Vorschau → nach Bestätigung via `RecipeRepository` + `MediaVault` | `File` / `ArrayBuffer` → Konvertierung → `Blob`-Download (`.zip` / `.kochbuch` / `.paprikarecipes` / etc.) |
| **DOM-Abhängigkeit (HTML-Parsing)** | Injektion über Interface `HtmlDocumentParser` (Browser `DOMParser`) | Selbes Interface (`DOMParser`) |
| **Crypto (`.kochbuch` PBKDF2 + AES-GCM)** | Standard **Web Crypto API** (`crypto.subtle`) — läuft identisch in WebView & Browser! | Standard **Web Crypto API** (`crypto.subtle`) |
| **Plattform-Integration** | Nutzt `BackupService`-Logik + `RecipeSimilarity` + bestehende Import-Vorschau | Keine SQLite-/Capacitor-Abhängigkeiten; reine Datei-zu-Datei-Konvertierung inkl. Download-Bericht |

### Sicherheitsprinzipien für den Converter-Core
1. **Zip-Slip & Path Traversal:** Jeder Archivpfad wird vor der Verarbeitung normalisiert; Pfade mit `..`, absolutem Start, Laufwerksbuchstaben oder Steuerzeichen werden verworfen.
2. **Zip-Bomben & DoS:** Konfigurierbare harte Limits (z. B. Archiv ≤ 200 MB, entpackt ≤ 500 MB, max. 5.000 Dateien, max. ZIP-Tiefe 2 für Tandoor, max. 25 MB pro Bild gemäß `backup-service.ts:49-50`).
3. **XML-Sicherheit:** `fast-xml-parser` mit deaktivierter DTD-/Entity-Verarbeitung (`processEntities` limitiert, keine externen Referenzen).
4. **HTML-/XSS-Schutz:** Fremdes HTML wird niemals ausgeführt oder direkt ins DOM gemountet; nur reines Text-/Attribut-Auslesen.
5. **Bildvalidierung:** Magic-Byte-Prüfung (`JPEG`, `PNG`, `WebP`) statt blindem Vertrauen auf Dateiendungen.
6. **Kein Nachladen externer Bild-URLs:** Im Core werden `external-url`-Medien **nicht** automatisch heruntergeladen (verhindert Tracking, SSRF und Offline-Brüche), sondern transparent als `external-url` im Bericht ausgewiesen.
7. **Explizite Vorschau & Konfliktregeln:** In der App gelten dieselben Schutzregeln wie in `docs/07_IMPORT_EXPORT_BACKUP.md:52-74` (niemals stillschweigend überschreiben, Duplikatprüfung, transaktionale Übernahme).

---

## 6. Gestufter Implementierungsplan (ohne Risiko für Bestandscode)

> Vor Phase 1: Klärung der neuen Abhängigkeiten (`fflate`, `fast-xml-parser`, `yaml`, `zod`, ggf. `@cooklang/cooklang-ts`) gemäß `AGENTS.md` §6 sowie kurze Freigabe der Scope-Ergänzung in `docs/00_SCOPE.md` für *dateibasierten Offline-Rezeptimport/-export* (ohne automatisches Scraping/Cloud-APIs).

### Phase 0 – Vorbereitung & Test-Fixtures (1–2 Tage)
- Rechtlich unbedenkliche, selbst erstellte synthetische Beispiel-Fixtures (`.json`, `.zip`, `.paprikarecipes`, `.melarecipes`, `.cook`, `.md`, `.mcb`, `.html` inkl. JSON-LD, Edge Cases mit Umlauten, Unicode-Brüchen `½`, Gruppen, fehlenden Bildern, großen Zahlen, Path-Traversal-Angriffstests).
- Klare Entscheidung über Repo-Layout (`packages/recipe-converter-core` als Workspace-Paket vs. anfangs isolierter Ordner `app/src/converter/` mit späterem Herauslösen).

### Phase 1 – Core, IR, Sicherheit & Basisformate *(MVP, höchster Nutzen / niedrigstes Risiko)*
- Implementierung von `ir/types.ts`, `ir/schema.ts`, `archive/zip-guard.ts` (`fflate`), `archive/media-utils.ts`, `parsers/duration.ts`, `adapters/registry.ts`.
- Adapter:
  1. **Schema.org / JSON-LD** (inkl. HTML-Extraktor — deckt Web-Exporte & manuell gespeicherte Chefkoch-HTML-Dateien ab!)
  2. **Nextcloud Cookbook** (`recipe.json` + `full.jpg` im ZIP)
  3. **Familienkochbuch `.kochbuch` v1** (bidirektional inkl. PBKDF2/AES-GCM via Web Crypto API)
  4. **Statisches Offline-HTML-Export** (mit eingebettetem JSON-LD)
- Automatisierte Vitest-Tests inkl. Security-Tests (Zip-Slip, Zip-Bombe, XSS-Strings, korrupte Bilder).

### Phase 2 – Beliebte Desktop-/Mobile-App-Formate
- Adapter:
  5. **Paprika** (`.paprikarecipes` / `.paprikarecipe` ZIP+gzip+JSON + Paprika-HTML)
  6. **Mela** (`.melarecipe` / `.melarecipes` inkl. Base64-Bilder & Komma-Bereinigung in Kategorien)
  7. **Cooklang** (`.cook` + YAML-Frontmatter + Bild-Namenskonvention; Evaluation von `@cooklang/cooklang-ts`)
  8. **Markdown / RecipeMD** (CommonMark + optional YAML-Frontmatter)
- Round-Trip-Tests (`A → IR → A`) für Verlustfreiheitsprüfung und vollständige `ConversionReport`-Aussagen.

### Phase 3 – Komplexere Archiv- und Drittanbieterformate
- Adapter:
  9. **Cookmate** (`.mcb` ZIP+XML+`images/` + `.xml` via `fast-xml-parser`)
  10. **Mealie** (Rezept-JSON & Backup-ZIP; gegen reale exportierte Versionen absichern)
  11. **Tandoor Recipes** (ZIP-in-ZIP mit strikter Tiefenbegrenzung)
  12. **RecipeSage** (JSON-LD-Dialekt)
  13. **Recipe Keeper** (`.zip` mit `recipes.html` + `images/` — Layout-Varianten klar testen & als „Best Effort“ kennzeichnen!)
- Ausdrücklich **nicht** umsetzen: **RecipeML** (Lizenzproblem), **aktives Chefkoch-Scraping / inoffizielle API** (AGB/Offline-Regel).

### Phase 4 – Integration in Familienkochbuch-App & optionale Konverter-Webseite
- **App:** Neuer Unterpunkt unter *Mehr → Backup, Export & Import → Fremdformate konvertieren / importieren* mit Web Worker, detaillierter Vorschau (Anzahl Rezepte, Bilder, Warnungen, Duplikaterkennung, Checkbox für optionale Notiz-Übernahme) und expliziter Bestätigung. Bestehender `.kochbuch`-Import/Export bleibt vollständig unverändert.
- **Separate statische Webseite:** Schlankes Vue-Frontend (rein lokal im Browser, zero upload, trackingfrei) rund um denselben Converter-Core — nutzbar als eigenständiges Open-Source-Hilfstool (z. B. via GitHub Pages).

---

## 7. Offene Entscheidungen & Risiken

1. **Testdaten aus echten Apps:** Öffentliche Spezifikationen für Cookmate, Recipe Keeper, Mealie und Tandoor variieren je App-Version. Vor Freigabe eines Adapters in Phase 2/3 sollten reale (datenschutzfreie) Beispiel-Exporte als Test-Fixtures geprüft werden.
2. **Zutaten-Sprachraum:** Das bestehende `app/src/services/ingredient-parser.ts` ist auf **Deutsch** optimiert. Internationale Sammlungen (Paprika, Mela, Cooklang) enthalten häufig englische Einheiten (`cup`, `tbsp`, `tsp`, `oz`, `lb`, `clove`). Der Parser muss sprachsensitiv erweitert werden, ohne deutsche Erkennung zu verschlechtern.
3. **Allergien & Bewertungen:** In Quellformaten enthaltene Sternebewertungen und Allergie-Tags werden in der IR nur passiv (für den Converter-Round-Trip) vorgehalten, aber in die Familienkochbuch-App **nicht** importiert (`docs/00_SCOPE.md:148-149`).
4. **Abgrenzung Offline-Modus:** Keine automatischen Bild-Downloads für URL-basierte Exporte (RecipeSage, Chefkoch-HTML, manche JSON-LD-Dateien). Nutzer müssen im Bericht klar sehen, welche Bilder nicht offline eingebettet vorlagen.
5. **Lizenz-Hygiene:** Strikt keine Code-Übernahme aus AGPL-3.0-Projekten (Mealie, Tandoor, RecipeSage, Nextcloud Cookbook) und keine Implementierung von RecipeML.
6. **Repository-Layout & Paketfreigabe:** Vor Umsetzung entscheiden, ob ein Monorepo-Workspace (`packages/recipe-converter-core`) oder zunächst `app/src/converter/` gewünscht ist, und die neuen Pakete (`fflate`, `fast-xml-parser`, `yaml`, `zod`) explizit freigeben.
