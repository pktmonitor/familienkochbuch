# ADR-005: Mesh-Delta-Synchronisierung, HLC, Tombstones, ID-Stabilität und Konfliktlösung

- **Status:** Vorgeschlagen (Phase 3 Architekturplanung)
- **Datum:** 2026-12-10
- **Bezug:** `docs/14_SYNC_TIMER_ARCHITECTURE.md` (Abschnitt 5.1 & 5.2)

## Kontext
Alle Geräte können unabhängig offline arbeiten. Im aktuellen Quellcode (`v1.1.0-beta.1`) wurden folgende Stolpersteine für eine spätere Synchronisierung identifiziert:
1. Mehrere Repositories nutzen noch `makeId()` mit Zeitstempel-/Zufallssuffix statt konsequenter UUIDv4.
2. Löschungen erfolgen aktuell als physische `DELETE`-Statements (`FamilyRepository`, `WeeklyPlanRepository`, `HistoryRepository`, `PantryRepository`), wodurch gelöschte Sätze beim Re-Sync wieder auftauchen würden.
3. `RecipeRepository.update()` löscht und erzeugt `recipe_ingredients` und `recipe_steps` mit neuen IDs neu.
4. `weekly_plans` (`UNIQUE(week_start_date)`), `weekly_plan_days` (`UNIQUE(plan_id, plan_date)`) und `planned_items` (`UNIQUE(plan_date, slot) WHERE status = 'planned'`) erzwingen Datenbank-Eindeutigkeit, die bei gleichzeitigen Offline-Änderungen kollidieren würde.

## Entscheidung
1. **Mesh-Gossip über Version-Vectors + `sync_oplog`:** Jedes Gerät protokolliert eigene Schreibvorgänge mit streng monotoner `local_seq` und einer **Hybrid Logical Clock (`hlc_ts` = physischer Zeitstempel + logischer Zähler + `device_id`)**. Beim Kontakt tauschen zwei Peers ihren Version-Vector `{ originDeviceId -> maxSeq }` aus und liefern auch transitiv von anderen Familiengeräten gelernte Änderungen nach.
2. **Einheitliche UUIDv4-Erzeugung:** Umstellung sämtlicher neuen Entitäts-IDs in den Repositories auf UUIDv4 (bestehende lokale Daten werden per Migration behalten, nicht neu gewürfelt).
3. **Tombstones (`sync_tombstones`):** Jede synchronisierbare Löschung erzeugt statt stillem Verschwinden einen Tombstone (`entity_type`, `entity_id`, `deleted_hlc`, `origin_device_id`), damit Löschungen zuverlässig auf alle Peers repliziert werden.
4. **Deterministische Konfliktlösung pro Entitätsklasse:**
   - **Rezepte & Zutaten/Schritte:** `RecipeRepository.update()` erhält stabile Zeilen-IDs bzw. synct Rezepte inkl. geordneter Zutaten-/Schrittliste als atomares Rezept-Revisionspaket per `hlc_ts` (Last-Write-Wins auf HLC + deterministischem Tie-Breaker `device_id`, kombiniert mit lokalem Konflikthinweis bei zeitgleicher Bearbeitung).
   - **Wochenpläne & Slots:** Kanonische IDs für Wochen (`week_start_date`) und Tage (`week_start_date + plan_date`), damit zwei offline angelegte Wochenpläne für dieselbe Kalenderwoche verschmolzen werden können. Für `planned_items` auf demselben `(plan_date, slot)` im Status `'planned'` gewinnt deterministisch der höhere `(hlc_ts, origin_device_id)`; verdrängte geplante Gerichte werden im Konfliktlog sichtbar vermerkt. Bereits gekochte `cooking_events` (Append-only) werden **nie** durch Planänderungen gelöscht oder überschrieben.
   - **Vorrat & Historie:** Mengenänderungen oder Verbrauchsbuchungen als operationale Events / eindeutige Einträge nach Möglichkeit additiv/chronologisch zusammenführen statt Blindüberschreibung.
   - **Medien (`media_assets`):** Kanonische `mediaId` (UUID) bleibt beim Geräte-Sync identisch erhalten (im Unterschied zum `.kochbuch`-Backup-Import zwischen fremden Kochbüchern), und Bildbytes werden nach Bedarf chunked über mTLS nachgeladen.
5. **Gerätelokale Einstellungen:** Anzeige-/Darstellungs- und rein lokale Präferenzen (`display-settings`) bleiben gerätebezogen und werden nicht zwischen Geräten überschrieben.

## Betrachtete Alternativen
- **Reines Tabellen-Snapshots-Kopieren („DB-Datei überschreiben“):** Verworfen wegen sofortigem Datenverlust bei paralleler Offline-Nutzung zweier Smartphones.
- **Vollautomatische Text-CRDTs auf Wortebene für Rezeptschritte:** Verworfen als überkomplex mit Risiko unlesbarer Satzmischungen bei Kochschritten; atomare Rezeptrevision mit Konflikthinweis ist verständlicher.

## Konsequenzen
- **Positiv:** Deterministischer Gleichstand auf allen Geräten unabhängig von der Sync-Reihenfolge; keine Geister-Wiederauferstehungen gelöschter Einträge; Schutz der Kochhistorie.
- **Negativ / Aufwand:** Schema-Migration v12+ und Anpassung aller schreibenden Repositories an `sync_oplog` und Tombstones erforderlich (für Phase 4+).
