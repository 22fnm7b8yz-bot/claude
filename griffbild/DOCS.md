# Griffbild

Akkorde anzeigen und transponieren, direkt in Home Assistant. Lieder werden auf deinem
Home Assistant gespeichert und sind auf jedem Gerät verfügbar, mit dem du Home Assistant öffnest.

## Benutzung

Nach dem Start erscheint **Griffbild** in der Seitenleiste von Home Assistant (falls nicht: in den
Add-on-Einstellungen „In Seitenleiste anzeigen“ einschalten), auch für Benutzer ohne Administratorrechte.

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

## Hinweise

- Akkordblätter findest du über die Links zur Websuche neben dem Feld „Lied“.
- Die App funktioniert ohne Internet, nur die Schriftarten werden dann durch Systemschriften ersetzt.
  Die PDF-Erstellung ist im Add-on enthalten.
- In der Home-Assistant-App auf dem Handy können Downloads (PDF) je nach Gerät eingeschränkt sein.
  Im Browser funktioniert der Download immer.

## Optional: direkter Zugriff ohne Home Assistant

Unter **Netzwerk** in den Add-on-Einstellungen kann Port `8099` freigegeben werden. Dann ist die App im Heimnetz
auch unter `http://homeassistant.local:8099` erreichbar (ohne Anmeldung – nur im eigenen Netz verwenden).
