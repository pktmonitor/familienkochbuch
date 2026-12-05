# Rezeptfotos

## Ziel

Rezepte können optional mit einem Foto ergänzt werden. Die Fotofunktion ist
für die lokale Offline-Nutzung unter Android vorgesehen.

## Technischer Aufbau

- `RecipePhotoService` nutzt die Capacitor-Kamera und die Galerie.
- `MediaVaultPlugin` übernimmt das native Speichern, Lesen und Löschen.
- Die native Implementierung verschlüsselt Bilddateien mit AES-GCM und einem
  Android-Keystore-Schlüssel.
- Dateien liegen im privaten App-Verzeichnis `noBackupFilesDir`.
- `media_assets` speichert Metadaten und den relativen Pfad.
- `recipes.main_photo_id` verweist auf die zugehörigen Medienmetadaten.
- `RecipeRepository` speichert Rezeptänderungen und Medienzuordnung innerhalb
  einer Datenbanktransaktion.
- `MediaRepository` prüft, ob ein Medium noch von einem Rezept referenziert
  wird, bevor Metadaten gelöscht werden.

## Ablauf beim Speichern

1. Kamera oder Galerie liefert eine temporäre Quell-URI.
2. Das native Plugin liest und validiert das Bild.
3. Das Plugin verschlüsselt und speichert das Bild im privaten App-Verzeichnis.
4. Der TypeScript-Service liest das gespeicherte Bild zur Vorschau zurück.
5. Beim Speichern des Rezepts werden Medienmetadaten und Rezeptreferenz
   gemeinsam in der SQLCipher-Datenbank gespeichert.

## Ersetzen und Entfernen

- Ein neu ausgewähltes Foto wird zuerst verschlüsselt gespeichert.
- Erst nach erfolgreichem Datenbank-Commit wird das bisherige Foto entfernt.
- Vor der Dateilöschung prüft `MediaRepository`, ob noch eine Rezeptreferenz
  existiert.
- Die Metadaten werden erst nach erfolgreicher Dateilöschung entfernt.
- Scheitert die Bereinigung, wird ein Fehler angezeigt.

## Datenschutz und Grenzen

- Die Fotofunktion ist derzeit auf Android beschränkt.
- Es wird keine entschlüsselte Bilddatei dauerhaft als normale Datei abgelegt.
- Die Vorschau wird als Data-URL im Arbeitsspeicher der WebView gehalten.
- Der native Plugin-Ablauf und die AES-GCM-Verschlüsselung müssen auf einem
  echten Android-Gerät geprüft werden.
- Die Migration der vorhandenen Tablet-Datenbank ist separat zu verifizieren.
- Kamera-Zwischendateien und URI-Berechtigungen müssen im Rahmen der
  Geräteprüfung zusätzlich kontrolliert werden.

## Noch erforderliche Geräteprüfungen

- Foto mit der Kamera aufnehmen und einem neuen Rezept zuordnen.
- Bild aus der Galerie auswählen und einem bestehenden Rezept zuordnen.
- App vollständig schließen und erneut öffnen; das Foto muss lesbar bleiben.
- Foto ersetzen und das neue Bild nach Neustart anzeigen.
- Foto entfernen und prüfen, dass das Rezept weiterhin erhalten bleibt.
- Rezept mit Foto löschen und die Datei-Bereinigung kontrollieren.
- Fehlerfälle für fehlenden Keystore-Schlüssel, beschädigte Datei und
  fehlende Quell-URI prüfen.
- Vorhandene Rezepte und Datenbank nach dem App-Update kontrollieren.

Ein erfolgreicher Unit-Test oder Web-Build ersetzt diese Geräteprüfungen nicht.
