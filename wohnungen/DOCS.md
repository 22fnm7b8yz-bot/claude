# Wohnungssuche

Sucht Wohnungen und Häuser zum Mieten und Kaufen auf **ImmoScout24** und **Kleinanzeigen**
und zeigt alle Angebote in einer gemeinsamen Liste.

## Benutzung

Nach dem Start erscheint **Wohnungssuche** in der Seitenleiste von Home Assistant
(falls nicht: in den Add-on-Einstellungen „In Seitenleiste anzeigen“ einschalten).
Der Eintrag ist für alle Benutzer sichtbar, nicht nur für Administratoren.
Ort oder PLZ eingeben, Mieten/Kaufen und Wohnung/Haus wählen, Filter setzen, **Suchen**.

- Die **Merkliste** ist **gemeinsam**: Sie liegt auf dem Home-Assistant-Rechner, alle Benutzer und Geräte
  sehen dieselben Einträge und Notizen (mit Namen, wer etwas gemerkt hat). Sie bleibt bei Updates erhalten
  und ist in Home-Assistant-Backups enthalten.
- **Gespeicherte Suchen**, ausgeblendete Angebote und die **NEU-Markierung** liegen ebenfalls auf dem
  Home-Assistant-Rechner, aber **pro Benutzer**: Jeder sieht seine eigenen – auf allen seinen Geräten,
  zuhause und unterwegs. Sie gehen nicht mehr verloren, wenn das iPhone Website-Daten aufräumt.
- **Auswählen** (über der Ergebnisliste und in der Merkliste): Angebote antippen oder „Alle auswählen“. Danach unten:
  - **Teilen** – alle ausgewählten Angebote als eine Nachricht (mit Preis, Größe, Adresse und Link) über das
    Teilen-Menü des Handys, WhatsApp, E-Mail, SMS oder Kopieren.
  - **Excel** – lädt eine Excel-Liste mit allen vorhandenen Daten: Portal, Titel, Preis, Fläche, Zimmer, €/m², PLZ,
    Adresse, Anbieter, Datum, Merkmale, Beschreibung, Notiz, Link zum Angebot, Bild und Karte (Links klickbar,
    Kopfzeile mit Filter).
  - **Merken** / **Ausblenden** (in der Suche) bzw. **Entfernen** (in der Merkliste) für alle auf einmal.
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
