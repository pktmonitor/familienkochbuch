# ADR-001: Dezentrale Mesh-P2P-Gerätearchitektur und signiertes Mitgliedschaftsregister

- **Status:** Vorgeschlagen (Phase 3 Architekturplanung)
- **Datum:** 2026-12-10
- **Bezug:** `docs/14_SYNC_TIMER_ARCHITECTURE.md` (Abschnitt 1 & 5)

## Kontext
Jedes Familiengerät soll eine eigene lokale Datenbank besitzen und vollständig offline arbeiten können. Das erste Gerät erstellt die Familiengruppe, darf jedoch nach der Einrichtung nicht als dauerhafter Synchronisierungsserver erforderlich sein. Alle autorisierten Geräte sollen gleichberechtigt direkt miteinander synchronisieren können.

## Entscheidung
Wir verwenden eine **dezentrale Mesh-Peer-to-Peer-Architektur mit lokal repliziertem, kryptografisch signiertem Geräteregister (`sync_devices` / `sync_membership_events`)**:
1. Jedes Gerät erzeugt lokal eine eigene Geräte-ID (UUIDv4) sowie ein nicht exportierbares EC-P-256-Schlüsselpaar im `AndroidKeyStore`.
2. Das erste Gerät initialisiert die `family_group` (`group_id`, `epoch = 1`) und trägt sich selbst als aktives Mitglied ein.
3. Jede erfolgreiche QR-Aufnahme erzeugt einen von dem aufnehmenden Bestandsgerät signierten Mitgliedschaftseintrag (`status = 'active'`, `spkiSha256`, `added_at_hlc`, `added_by_device_id`), der an alle anderen Peers repliziert wird.
4. Sobald zwei Geräte über dasselbe replizierte Register verfügen, authentifizieren sie sich direkt gegenseitig ohne Mitwirkung des ursprünglichen ersten Geräts.

## Betrachtete Alternativen
1. **Zentrales Hauptgerät als lokaler Sync-Server:** Verworfen, weil Sync zwischen Zweit- und Drittgerät ausfällt, sobald das erste Smartphone nicht im WLAN oder ausgeschaltet ist.
2. **Zentrale X.509-Root-CA nur auf dem ersten Gerät:** Teilweise eingeschränkt, da bei Verlust oder dauerhafter Nichterreichbarkeit des ersten Geräts keine neuen Mitglieder aufgenommen oder widerrufen werden könnten. Mit signierten Mitgliedschafts-Events jeder aktiven Peer-Identität (oder delegierbaren Admin-Rechten) bleibt die Gruppe auch bei Ausfall des Gründungsgeräts handlungsfähig.

## Konsequenzen & offene Detailfrage
- **Positiv:** Kein Single Point of Failure; volle Offline-Fähigkeit; direkte P2P-Verbindungen zwischen beliebigen aktiven Geräten.
- **Risiko / Offener Punkt:** Vor Phase 4 festlegen, ob **jedes** aktive Gerät neue Geräte aufnehmen/widerrufen darf (maximale Dezentralität) oder ob mindestens ein weiteres Gerät explizit als „Gruppen-Verwalter“ markiert werden kann, um versehentliche Änderungen durch Kinderprofile zu verhindern.
