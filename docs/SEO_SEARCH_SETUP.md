# SEO-, GitHub-Pages- & Suchmaschinen-Einrichtung (`docs/SEO_SEARCH_SETUP.md`)

Diese Anleitung beschreibt alle manuellen Schritte nach dem Push auf GitHub, um die Projektwebseite unter `https://pktmonitor.github.io/familienkochbuch/` kostenlos zu veröffentlichen und für Google, Bing und KI-Suchsysteme auffindbar zu machen.

Grundsatz: Keine Verifizierungsschlüssel erraten, keine persönlichen Zugangsdaten im Repository ablegen und keine Analyse-/Tracking-Skripte einbauen.

---

## 1. GitHub Pages & Repository-Präsentation einrichten

1. **GitHub Pages aktivieren:**
   - Auf GitHub im Repository `pktmonitor/familienkochbuch` öffnen: **Settings → Pages**.
   - Unter **Build and deployment → Source** auswählen: **`GitHub Actions`**.
   - Der Workflow `.github/workflows/pages.yml` veröffentlicht das Verzeichnis `site/` automatisch bei Änderungen an `site/**` auf `master` oder manuell über **Actions → Projektwebseite auf GitHub Pages veröffentlichen → Run workflow**.
   - Danach ist die Webseite unter `https://pktmonitor.github.io/familienkochbuch/` erreichbar.
2. **GitHub Repository-Kopf optimieren:**
   - Rechts oben im Repository auf das Zahnrad neben **About** klicken.
   - **Description**, **Website** (`https://pktmonitor.github.io/familienkochbuch/`) und **Topics** aus [`docs/PROMOTION.md`](PROMOTION.md) Abschnitt 1 übernehmen.
3. **Social Preview Bild hinterlegen:**
   - Im Repository **Settings → General → Social preview → Edit → Upload an image...** wählen.
   - Die vorbereitete Datei `site/assets/social-preview.png` (`1200 × 630` px) hochladen.

---

## 2. Suchcrawler, KI-Suche & `robots.txt`-Besonderheit auf GitHub Pages

Unter **RFC 9309** werten Suchcrawler (`Googlebot`, `bingbot`, `OAI-SearchBot`, `GPTBot`, `Google-Extended`) eine `robots.txt` **ausschließlich im Stammverzeichnis des jeweiligen Hosts** aus – bei einer GitHub-Pages-Projektadresse also unter `https://pktmonitor.github.io/robots.txt` und **nicht** unter `https://pktmonitor.github.io/familienkochbuch/robots.txt`.

Aus diesem Grund liegt in `site/` bewusst **keine wirkungslose Unterverzeichnis-`robots.txt`**:

- **Standardverhalten ohne Root-`robots.txt`:** Solange unter `https://pktmonitor.github.io/robots.txt` keine Sperre existiert, dürfen `Googlebot` (inkl. Google AI Overviews), `bingbot` (Bing & Copilot) und `OAI-SearchBot` (ChatGPT Search) die öffentlichen Seiten unter `/familienkochbuch/` standardmäßig abrufen.
- **Wie man `GPTBot` und `Google-Extended` ohne eigene Domain sauber steuert:**
  1. Lege auf GitHub das optionale User-Site-Repository **`pktmonitor/pktmonitor.github.io`** an (GitHub Pages auf Branch `main`/`master` aktivieren).
  2. Lege dort im Stammverzeichnis die Datei **`robots.txt`** ab (erreichbar unter `https://pktmonitor.github.io/robots.txt`):
     ```text
     User-agent: Googlebot
     Allow: /familienkochbuch/

     User-agent: bingbot
     Allow: /familienkochbuch/

     User-agent: OAI-SearchBot
     Allow: /familienkochbuch/

     User-agent: GPTBot
     Disallow: /familienkochbuch/

     User-agent: Google-Extended
     Disallow: /familienkochbuch/

     Sitemap: https://pktmonitor.github.io/familienkochbuch/sitemap.xml
     ```
  3. **Alternative mit eigener Domain (`CNAME`):** Sobald eine eigene Domain auf `site/` verweist, liegt das Repository im Host-Stammverzeichnis und eine `site/robots.txt` greift direkt.
- **Hinweis zu HTML-Meta-Tags:** Google (`Google-Extended`) und OpenAI (`GPTBot`) bieten für die Trainingsabwahl kein gleichwertiges HTML-`<meta>`-Tag auf Seitenebene an; dies funktioniert ausschließlich über die Host-Root-`robots.txt`.
- **Sitemap-Einreichung:** Da `/familienkochbuch/robots.txt` nicht ausgewertet wird, muss `https://pktmonitor.github.io/familienkochbuch/sitemap.xml` direkt in Google Search Console und Bing Webmaster Tools eingereicht werden.
- **Keine Garantie:** Technische Zugänglichkeit und Sitemap stellen keine Garantie dar, dass Suchmaschinen oder KI-Systeme das Projekt automatisch empfehlen oder hoch ranken.

---

## 3. Google Search Console einrichten

1. [Google Search Console](https://search.google.com/search-console) öffnen.
2. Property hinzufügen → **URL-Präfix** wählen und exakt eingeben:
   `https://pktmonitor.github.io/familienkochbuch/`
3. **Eigentümerschaft bestätigen (Verifizierung):**
   - Entweder die von Google bereitgestellte HTML-Bestätigungsdatei (`google<TOKEN>.html`) direkt in `site/` speichern und pushen,
   - oder das bereitgestellte `<meta name="google-site-verification" content="..." />`-Tag in den `<head>` von `site/index.html` einfügen.
   - *(Hinweis: Den echten Token erst nach Anzeige in der eigenen Search Console erzeugen – niemals Beispiel- oder Dummy-Schlüssel einchecken.)*
4. **Sitemap einreichen:**
   - Links im Menü **Sitemaps** öffnen.
   - `sitemap.xml` eingeben (ergibt `https://pktmonitor.github.io/familienkochbuch/sitemap.xml`) und absenden.
5. **URL-Indexierung anfragen:**
   - Über das obere Suchfeld (**URL-Prüfung**) zentrale Seiten einzeln prüfen (`https://pktmonitor.github.io/familienkochbuch/`, `.../download.html`, `.../funktionen.html`, `.../en/`) und jeweils **Indexierung beantragen** klicken.
6. **Strukturierte Daten (JSON-LD) online prüfen:**
   - Nach dem Deployment die Live-URLs `https://pktmonitor.github.io/familienkochbuch/`, `.../download.html` und `.../faq.html` im [Google Rich Results Test](https://search.google.com/test/rich-results) prüfen (`SoftwareApplication` und `FAQPage`, ohne erfundene `aggregateRating`-/`review`-Felder).

---

## 4. Bing Webmaster Tools & IndexNow einrichten

1. [Bing Webmaster Tools](https://www.bing.com/webmasters) öffnen.
2. **Site hinzufügen:**
   - Entweder direkt über das verifizierte Google-Search-Console-Konto importieren (schnellster Weg),
   - oder `https://pktmonitor.github.io/familienkochbuch/` manuell eintragen und die von Bing bereitgestellte `BingSiteAuth.xml` in `site/` ablegen bzw. das echte Meta-Tag `msvalidate.01` in `site/index.html` ergänzen.
3. **Sitemap einreichen:**
   - Unter **Sitemaps** die URL `https://pktmonitor.github.io/familienkochbuch/sitemap.xml` einreichen.
4. **IndexNow (optional bei größeren Seiten-Updates sinnvoll):**
   - IndexNow lohnt sich auf statischen GitHub-Pages-Seiten immer dann, wenn neue Unterseiten oder Release-Änderungen zeitnah an Bing gemeldet werden sollen.
   - Einrichtung:
     1. Einen eigenen hexadezimalen Schlüssel (32 Zeichen) lokal erzeugen und als `site/<DEIN-SCHLUESSEL>.txt` mit exakt demselben Schlüssel als Inhalt ablegen und deployen, sodass `https://pktmonitor.github.io/familienkochbuch/<DEIN-SCHLUESSEL>.txt` abrufbar ist.
     2. Nach dem Deployment per `POST https://api.indexnow.org/indexnow` die geänderten URLs melden (`host: "pktmonitor.github.io"`, `keyLocation: "https://pktmonitor.github.io/familienkochbuch/<DEIN-SCHLUESSEL>.txt"`).
     3. Hinweis: IndexNow ersetzt keine `robots.txt`; blockierte URLs werden trotzdem nicht indexiert.
