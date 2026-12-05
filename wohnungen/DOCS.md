# Wohnungssuche

Sucht Wohnungen und Häuser zum Mieten und Kaufen auf **ImmoScout24** und **Kleinanzeigen**
und zeigt alle Angebote in einer gemeinsamen Liste.

## Benutzung

Nach dem Start erscheint **Wohnungssuche** in der Seitenleiste von Home Assistant
(falls nicht: in den Add-on-Einstellungen „In Seitenleiste anzeigen“ einschalten).
Der Eintrag ist für alle Benutzer sichtbar, nicht nur für Administratoren.
Ort oder PLZ eingeben, Mieten/Kaufen und Wohnung/Haus wählen, Filter setzen, **Suchen**.

- **Merkliste**, **gespeicherte Suchen** und die **NEU-Markierung** werden im Browser des
  jeweiligen Geräts gespeichert (Handy und PC haben also getrennte Merklisten).
- „Alle 10 Min. aktualisieren“ funktioniert, solange die Seite offen ist.
- Funktioniert auch in der Home-Assistant-App am Handy, von unterwegs genauso wie zuhause.

## Optional: direkter Zugriff ohne Home Assistant

Unter **Netzwerk** in den Add-on-Einstellungen kann Port `8090` freigegeben werden. Dann ist die App
im Heimnetz auch unter `http://homeassistant.local:8090` erreichbar (ohne Anmeldung – nur im
eigenen Netz verwenden, nicht im Router nach außen freigeben).

## Hinweise

- Die Abfragen gehen von deinem Internetanschluss aus. Ergebnisse werden 5 Minuten zwischengespeichert.
- Ändert ein Portal seine Seite, kann es vorübergehend ausfallen – die App zeigt das an, das andere
  Portal läuft weiter. Dann hilft ein Update des Add-ons.
- Für die private Wohnungssuche gedacht; die Nutzungsbedingungen der Portale gelten weiterhin.
