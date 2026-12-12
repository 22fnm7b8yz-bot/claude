# Griffbild

Akkorde anzeigen und transponieren, direkt in Home Assistant. Lieder werden auf deinem
Home Assistant gespeichert und sind auf jedem Gerät verfügbar, mit dem du Home Assistant öffnest.

## Benutzung

Nach dem Start erscheint **Griffbild** in der Seitenleiste.

1. Akkorde ins Feld **„Deine Akkorde“** tippen oder einfügen, z. B. `C G Am F` oder ein ganzes Lied
   mit Akkordzeilen über dem Text. Akkordblätter findest du über die Links **Ultimate Guitar** und
   **Google** neben dem Feld „Lied“.
2. Mit **+** und **−** alle Akkorde gleichzeitig einen Halbton höher oder tiefer setzen.
3. Oben bei **„Lied“** einen Titel eingeben und **„Lied speichern“** tippen.
4. Unter **„Meine Lieder“** findest du alle gespeicherten Lieder, kannst sie durchsuchen, öffnen und löschen.

Außerdem: Griffbilder für Gitarre und Klavier, Griffbrett, Tonleitern, Metronom und PDF-Export.

## Speicherort und Sicherung

Die Lieder liegen in `/data/songs.json` im Speicherbereich des Add-ons. Dieser Bereich ist in den
Home-Assistant-Backups enthalten. Wer Home Assistant öffnen kann, sieht dieselbe Liederliste.

## Was hier anders ist als in der claude.ai-Version

- **„Akkorde holen“** (Akkorde über Claude suchen) gibt es hier nicht, weil die App nicht in claude.ai läuft.
  Die Links zur Websuche funktionieren.
- Die App funktioniert ohne Internet, nur die Schriftarten werden dann durch Systemschriften ersetzt.
  Die PDF-Erstellung ist im Add-on enthalten.
- In der Home-Assistant-App auf dem Handy können Downloads (PDF) je nach Gerät eingeschränkt sein.
  Im Browser funktioniert der Download immer.
