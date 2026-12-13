# BonScan 🧾

Web-App (PWA) zum **Scannen von Kassenbons und Rechnungen**, um **Preise** zwischen Händlern
und **Inhaltsstoffe** von Produkten zu vergleichen. Läuft im Browser auf Handy und PC, lässt sich
wie eine App auf dem Startbildschirm installieren und speichert alle Daten nur lokal auf dem Gerät.

## Funktionen

**📷 Scannen**
- Bon fotografieren oder Bild aus der Galerie wählen; Texterkennung (Tesseract, Deutsch) läuft direkt auf dem Gerät
- Erkennt automatisch Händler (REWE, LIDL, ALDI, EDEKA, dm, …), Datum, Summe und Positionen
- Versteht Mengenzeilen (`2 Stk x 0,99`), Gewichtsartikel (`1,234 kg x 1,99 EUR/kg`), Rabatte und Pfand
- Prüft, ob die Positionen die Bonsumme ergeben, alles ist vor dem Speichern editierbar
- Alternativ: Text einfügen (z. B. aus E-Mail-Rechnungen oder digitalen Bons)

**€ Preise vergleichen**
- Gruppiert Artikel über einen *Vergleichsnamen* (z. B. „Vollmilch 3,5% 1L“ und „MILCH 1L“ → `milch`)
- Grundpreis pro kg / l / Stück wird aus der Packungsgröße im Namen berechnet
- Zeigt günstigsten Händler, Preisspanne, Sparpotenzial und Preisverlauf je Artikel
- Ranking „Wer ist am günstigsten?“ und Ausgaben pro Händler

**🥫 Inhaltsstoffe vergleichen**
- Barcode (EAN) mit der Kamera scannen, eintippen oder nach Namen suchen
- Daten aus [Open Food Facts](https://world.openfoodfacts.org): Zutaten, Nährwerte, Allergene, Zusatzstoffe, Nutri-Score, NOVA, Siegel
- Mehrere Produkte nebeneinander vergleichen – bessere Werte grün, schlechtere rot markiert
- Zutatenvergleich: gemeinsame Zutaten und Zutaten, die nur in einem Produkt vorkommen
- Produkte lassen sich mit den Preisen aus den Belegen verknüpfen (Preis pro 100 g im Vergleich)

**💾 Daten**
- Speicherung lokal im Browser, Export/Import als JSON-Sicherung, Export der Positionen als CSV (Excel)

## Starten

Es gibt keinen Build-Schritt – es sind reine HTML/CSS/JS-Dateien.

```bash
npm start          # startet http://localhost:8080
npm test           # Tests für die Bon-Erkennung
```

Für die Kamera am Handy braucht die App **HTTPS**. Am einfachsten über GitHub Pages:

1. Branch nach `main` mergen
2. Im Repository unter *Settings → Pages* als Quelle **GitHub Actions** wählen
3. Der Workflow `.github/workflows/pages.yml` testet und veröffentlicht die App automatisch
4. Die Seite am Handy öffnen und *Zum Startbildschirm hinzufügen*

## Aufbau

| Datei | Inhalt |
| --- | --- |
| `js/parser.js` | Bon-Erkennung: Händler, Datum, Summe, Positionen, Mengen, Grundpreise |
| `js/ocr.js` | Bildaufbereitung (Graustufen, Kontrast) und Texterkennung mit Tesseract.js |
| `js/barcode.js` | Barcode-Scanner (BarcodeDetector, Fallback ZXing für iPhone) |
| `js/off.js` | Anbindung an Open Food Facts, Zutaten zerlegen |
| `js/db.js` | Lokale Datenhaltung, Export/Import |
| `js/app.js` | Oberfläche und Navigation |
| `sw.js` | Offline-Cache (App und Texterkennungs-Bibliotheken) |

## Tipps für gute Scans

- Bon glatt streichen, auf dunklen Untergrund legen und gerade von oben fotografieren
- Gutes Licht, keine Schatten; lange Bons lieber in zwei Fotos aufteilen
- Beim ersten Scan werden die Texterkennungsdaten (ca. 5 MB) geladen, danach geht es auch offline

---

# Tierstimmen 🐾

Zweite kleine Web-App im Ordner `tierstimmen/`: **Tier in einer beliebigen Sprache eingeben**
(„Hund“, „chat“, „lion“, „vaca“, „лягушка“, „ネコ“ …), ein **Bild** dazu sehen und per Knopfdruck
den **Ruf bzw. Schrei des Tiers anhören**.

- Sprache der Eingabe wählbar oder automatisch (erkennt auch kyrillische, griechische, arabische, chinesische, japanische und koreanische Schrift)
- Daten aus [Wikidata](https://www.wikidata.org) (Namen, Bild, Tonaufnahme), [Wikimedia Commons](https://commons.wikimedia.org) (Bilder und Tierlaute) und Wikipedia (Kurzbeschreibung)
- Mehrere Aufnahmen pro Tier („Andere Aufnahme“), Aussprache-Aufnahmen werden aussortiert
- Zeigt den Namen des Tiers in vielen Sprachen und bietet Alternativen an, falls der erste Treffer nicht passt
- MP3-Fassung wird bevorzugt, damit die Laute auch auf dem iPhone laufen
- Teilbare Links: `tierstimmen/?tier=Kuh&sprache=de`

Lokal starten mit `npm start` und dann <http://localhost:8080/tierstimmen/> öffnen.
Nach dem Merge nach `main` ist die App über GitHub Pages unter `…/tierstimmen/` erreichbar.

| Datei | Inhalt |
| --- | --- |
| `tierstimmen/lib.js` | Sprach-Erkennung, Bewertung der Treffer, Auswahl der Tonquellen |
| `tierstimmen/api.js` | Anfragen an Wikidata, Commons und Wikipedia |
| `tierstimmen/app.js` | Oberfläche und Abspielen |
| `test/tierstimmen.test.js` | Tests (mit simulierten Server-Antworten) |

---

# SportAmpel 🚦

Dritte Web-App im Ordner `sport/`: fragt nach, **ob du Sport gemacht hast oder noch machst**, und zeigt
eine **Ampel** nach den Tagen seit dem letzten Training:

| Tage ohne Sport | Ampel |
| --- | --- |
| 0–3 | grün |
| 4 | orange |
| ab 5 | rot |

- **Nachfragen:** Sobald der letzte Sport 2 Tage her ist (einstellbar: jeden Tag / ab 2 / ab 3 Tagen), fragt die App
  zu jeder Erinnerungszeit (Standard 10:00, 17:00, 20:00): *✅ Gemacht* · *⏰ Mach ich noch* · *Heute nicht*.
  Nach „Mach ich noch“ fragt sie zur nächsten Zeit wieder, am nächsten Tag ggf. „Hat's gestern geklappt?“
- **Eintragen:** Datum (auch nachträglich), Dauer, Sportart, Notiz
- **Übersicht:** Monatskalender mit Ampelfarbe und Minuten je Tag, Liste aller Trainings (bearbeiten/löschen)
- **Statistik:** Woche / Monat / Jahr – Trainings, Gesamtzeit, Ø Dauer, Sporttage pro Woche, längste Pause,
  Balkendiagramm über die letzten 12 Wochen/Monate bzw. 5 Jahre, Sportarten, Wochentage, Tabelle
- **Erinnerungen:** Benachrichtigungen mit Antwort-Knöpfen (solange die App offen ist; installiert auf Android
  zusätzlich im Hintergrund) und als zuverlässige Alternative eine **Kalenderdatei (.ics)** mit Terminen alle 2 Tage
- **Daten** nur lokal auf dem Gerät, Sicherung als JSON, Export als CSV (Excel)

Lokal: `npm start`, dann <http://localhost:8080/sport/>. Nach dem Merge nach `main` unter `…/sport/` erreichbar;
am Handy öffnen und *Zum Startbildschirm hinzufügen*.

| Datei | Inhalt |
| --- | --- |
| `sport/lib.js` | Ampel, Fragetage, Statistik, CSV- und Kalender-Export (ohne DOM, getestet) |
| `sport/app.js` | Oberfläche, Eintragen, Diagramme, Erinnerungen |
| `sport/sw.js` | Offline-Cache, Hintergrund-Erinnerung, Antworten aus der Benachrichtigung |
| `test/sport.test.js` | Tests |

---

# Wohnungssuche 🏠

Vierte App im Ordner `wohnungen/`: **Wohnungen und Häuser zum Mieten und Kaufen** suchen. Die Daten werden
live von den Portalen abgefragt und in einer gemeinsamen Liste angezeigt.

| Portal | Wie |
| --- | --- |
| **ImmoScout24** | Such-Schnittstelle der ImmoScout24-App (JSON, bis 50 Treffer pro Seite, mit Koordinaten) |
| **Kleinanzeigen** | Trefferseiten der Webseite (eingebettete Anzeigendaten, Ersatzweg über die Anzeigen-Karten) |
| Immowelt, Ohne-Makler, WG-Gesucht | nur als Link – Immowelt blockt automatische Abfragen, die anderen laden Treffer per JavaScript |

**Funktionen**
- Ort oder PLZ mit Umkreis (2–50 km), Mieten/Kaufen, Wohnung/Haus
- Filter: Preis von/bis, Fläche, Zimmer, Wörter, die vorkommen müssen bzw. nicht vorkommen dürfen, nur private Anbieter
- Tauschwohnungen (bei ImmoScout24 sehr häufig) werden ausgeblendet, lassen sich aber einblenden
- Sortieren nach neu, Preis, €/m², Fläche, Zimmer; Treffer durchsuchen
- €/m² je Angebot, Median der Suche; deutlich günstigere Angebote werden grün markiert
- **Doppelte Angebote** (gleiche PLZ, Preis, Fläche, Zimmer auf beiden Portalen) werden zusammengefasst („auch bei …“)
- **„NEU“-Markierung** für Angebote, die seit der letzten Suche dazugekommen sind
- **Gemeinsame Merkliste** mit Notizen (für alle Benutzer und Geräte gleich, mit Namen), Angebote ausblenden, **Suchen speichern**
- **Auswählen** (wie in der iPhone-Fotos-App): mehrere Angebote antippen oder „Alle auswählen“, dann auf einmal
  **teilen** (Teilen-Menü des Handys bzw. WhatsApp/E-Mail/SMS/Kopieren), als **Excel-Liste** mit allen Daten herunterladen,
  **merken**, **ausblenden** oder aus der Merkliste **entfernen**
- **Automatisch aktualisieren** alle 10 Minuten mit Browser-Benachrichtigung bei neuen Angeboten (solange die Seite offen ist)
- Suche steckt in der Adresszeile → als Lesezeichen speichern oder teilen

## Starten

Die Portale lassen sich nicht direkt aus dem Browser abfragen (CORS). Deshalb gehört ein kleiner Server dazu –
ohne Abhängigkeiten, nur **Node.js 18 oder neuer** wird gebraucht:

```bash
npm run wohnungen        # startet http://localhost:8090
```

Dann <http://localhost:8090> im Browser öffnen. Im Heimnetz vom Handy aus: `HOST=0.0.0.0 npm run wohnungen` und
`http://<IP-des-Rechners>:8090` öffnen. Über GitHub Pages läuft diese App **nicht** (dort gibt es keinen Server).

Die Merkliste liegt auf dem Server (`wohnungen/data/merkliste.json`, im Add-on unter `/data`) und ist für alle gemeinsam.
Gespeicherte Suchen, ausgeblendete Angebote und „gesehen“-Markierungen liegen ebenfalls auf dem Server, pro Benutzer
(`data/benutzer/<id>.json`, Benutzer-ID kommt von Home Assistant; ohne Home Assistant gibt es einen gemeinsamen Benutzer).

### Als Home-Assistant-Add-on (z. B. auf dem Raspberry Pi)

Der Ordner `wohnungen/` ist gleichzeitig ein Home-Assistant-Add-on. Die App läuft dann dauerhaft auf dem Pi und
erscheint in der Seitenleiste von Home Assistant – auch in der Home-Assistant-App am Handy, von unterwegs.

1. In Home Assistant: **Einstellungen → Add-ons → Add-on-Store**
2. Oben rechts **⋮ → Repositories**, diese Adresse eintragen und hinzufügen:
   `https://github.com/22fnm7b8yz-bot/claude`
3. Seite neu laden, unten erscheint **Wohnungssuche** → **Installieren** (das Bauen dauert auf dem Pi ein paar Minuten)
4. **Starten** und „In Seitenleiste anzeigen“ einschalten

Updates: nach einer Änderung hier im Repository `version` in `wohnungen/config.yaml` erhöhen, dann bietet
Home Assistant das Update an. Läuft auf Raspberry Pi 3/4/5 (`aarch64`, `armv7`) und PCs (`amd64`).
Ohne Home Assistant geht es auch als normaler Container: `docker build -t wohnungssuche wohnungen/` und
`docker run -p 8090:8090 wohnungssuche`.

**Hinweis:** Die App ist für die private Suche gedacht. Sie fragt pro Suche nur wenige Seiten ab und merkt sich
Ergebnisse 5 Minuten. Portale ändern ihre Seiten gelegentlich – fällt ein Portal aus, zeigt die App das an, die
anderen laufen weiter. Die Nutzungsbedingungen der Portale gelten weiterhin.

| Datei | Inhalt |
| --- | --- |
| `wohnungen/server.js` | Server: Portale parallel abfragen, Ergebnisse zusammenführen, Oberfläche ausliefern |
| `wohnungen/lib/immoscout.js` | ImmoScout24: Such-URL und Auswertung |
| `wohnungen/lib/kleinanzeigen.js` | Kleinanzeigen: Ort-ID, Such-URL und Auswertung der Trefferseite |
| `wohnungen/lib/geo.js` | Ort/PLZ → Koordinaten (OpenStreetMap Nominatim) |
| `wohnungen/lib/benutzer.js` | Gespeicherte Suchen, ausgeblendete und gesehene Angebote pro Benutzer |
| `wohnungen/lib/merkliste.js` | Gemeinsame Merkliste: Speichern als JSON-Datei, Daten prüfen |
| `wohnungen/lib/common.js` | Zahlen/Daten lesen, Filter, Sortierung, Dubletten, Text zum Teilen (Server und Browser) |
| `wohnungen/lib/export.js`, `xlsx.js` | Excel-Liste der ausgewählten Angebote (eigener .xlsx-Schreiber ohne Abhängigkeiten) |
| `wohnungen/app.js` | Oberfläche, Merkliste, gespeicherte Suchen, Benachrichtigungen |
| `wohnungen/config.yaml`, `Dockerfile`, `DOCS.md` | Home-Assistant-Add-on (Ingress, Seitenleiste) |
| `test/wohnungen.test.js` | Tests (mit simulierten Portal-Antworten) |

---

# ZählerStand ⚡🔥💧

Fünfte Web-App im Ordner `zaehler/`: **Zählerstände für Strom, Gas und Wasser** fotografieren, prüfen und speichern,
**Verträge** mit Laufzeit, Preisen und Abschlag hinterlegen und den **Verbrauch** auswerten.

**📷 Erfassen**
- Foto vom Zähler machen (oder aus der Galerie), Rahmen über die Ziffern ziehen → der Zählerstand wird direkt auf dem
  Gerät erkannt (Tesseract). Ziffern werden freigestellt, Rollen-Zwischenräume und Rahmen entfernt.
- Erkannter Wert steht im Eingabefeld und lässt sich korrigieren; andere Lesarten zum Antippen
- **Prüfung beim Tippen:** Verbrauch seit dem letzten Stand (bei Gas auch in kWh), Warnung bei kleinerem Stand
  (Zahlendreher), ungewöhnlich hohem oder niedrigem Verbrauch; „Zählerwechsel“ für einen neuen Zähler
- Foto wird mit dem Stand gespeichert und lässt sich später ansehen, Stände bearbeiten oder löschen

**Einheiten:** Strom in **kWh**, Wasser in **m³**, Gas in **m³** mit Umrechnung in kWh:
**kWh = m³ × Brennwert × Zustandszahl**. Die Werte gehören zur Abrechnung und stehen deshalb im **Vertrag**. Jeder
Zeitraum wird mit dem Faktor des Vertrags gerechnet, der dann gilt (über Vertragsgrenzen hinweg anteilig). Ohne
passenden Vertrag wird **geschätzt** (Wert des zeitlich nächsten Vertrags, sonst 10,5). Der Faktor steht überall mit
einer Notiz, woher er kommt (Erfassen, Stände, Verbrauch inkl. Tabelle und Tooltip, Vertragskarte); geschätzte Werte
sind markiert (gelber Hinweis, gestrichelte Balken).

**📄 Verträge**
- Anbieter, Tarif, Kundennummer, Laufzeit **von – bis** (oder Anzahl Monate), Kündigungsfrist
- Arbeitspreis (ct/kWh bzw. €/m³), Grundpreis und **Abschlag** pro Monat; Eingaben wie `150/12` werden ausgerechnet
- Auswertung je Vertrag: Verbrauch und Kosten bisher, Abschläge bisher, **Prognose** bis Vertragsende
  (Vorjahreszeitraum, sonst Durchschnitt), voraussichtliches **Guthaben oder Nachzahlung**, passender Abschlag,
  Folgevertrag mit einem Tipp anlegen
- **🔔 Erinnerung vor Vertragsende** je Vertrag: Tage vorher einstellbar; auf dem Raspberry Pi prüft das Add-on
  einmal täglich (Uhrzeit einstellbar, Standard 09:00) und schickt sie über Home Assistant an die Companion App –
  einmal, auch bei geschlossener App, mit Test-Knopf

**📊 Verbrauch**
- Tatsächlicher Verbrauch aus den Zählerständen (zwischen zwei Ablesungen gleichmäßig verteilt)
- Balkendiagramme je **Monat** und je **Jahr**, Verlauf des Zählerstands, Tabellenansicht
- Umschalten zwischen m³, kWh (Gas) und € (mit den Vertragspreisen); 12/24 Monate oder alles
- Kennzahlen: letzte 12 Monate, Ø pro Tag/Monat, laufendes Jahr im Vergleich zum Vorjahreszeitraum

**⚙️ Zähler & Daten:** mehrere Zähler je Art möglich (z. B. Haushalt + Wärmepumpe), Nachkommastellen je Zähler;
alle Daten und Fotos nur lokal auf dem Gerät, Sicherung als JSON (mit oder ohne Fotos), Export als CSV (Excel).

**🔔 Benachrichtigung testen** (Tab *Zähler*): Gerät wählen, Datum und Uhrzeit einstellen → das Add-on schickt zur
eingestellten Zeit eine Benachrichtigung über Home Assistant an die **Companion App** (`notify.mobile_app_…`).
Mit Verlauf und Fehlermeldung, falls Home Assistant das Senden ablehnt.

## Auf dem Raspberry Pi (Home-Assistant-Add-on)

Der Ordner `zaehler/` ist ein Home-Assistant-Add-on – im selben Repository wie die Wohnungssuche:

1. Falls noch nicht geschehen: **Einstellungen → Add-ons → Add-on-Store → ⋮ → Repositories**,
   `https://github.com/22fnm7b8yz-bot/claude` hinzufügen (der Branch muss nach `main` gemergt sein)
2. Seite neu laden → **ZählerStand** → **Installieren**, **Starten**, „In Seitenleiste anzeigen“
3. In der Home-Assistant-App am Handy erscheint *Zählerstand* in der Seitenleiste

Dann liegen Zählerstände, Verträge und Fotos auf dem Pi (`/data`, im HA-Backup enthalten) und sind auf allen
Geräten gleich. Benachrichtigungen laufen über die Home-Assistant-API (`homeassistant_api: true`).
Updates: `version` in `zaehler/config.yaml` erhöhen.

Ohne Home Assistant: `npm run zaehler` (Port 8091, Daten in `zaehler/data/`) bzw. als Container
`docker build -t zaehlerstand zaehler/`. Benachrichtigungen dann mit `HA_URL=http://homeassistant.local:8123/api`
und einem langlebigen Zugriffstoken in `HA_TOKEN`.

Ohne Server (GitHub Pages, `npm start` → <http://localhost:8080/zaehler/>) läuft die App weiter, speichert dann aber
nur im Browser des jeweiligen Geräts.

| Datei | Inhalt |
| --- | --- |
| `zaehler/lib.js` | Verbrauchskurve, Monats-/Jahreswerte, Vertragsauswertung, Prüfung, Lesen erkannter Ziffern (ohne DOM, getestet) |
| `zaehler/ocr.js` | Bildaufbereitung und Ziffernerkennung mit Tesseract.js |
| `zaehler/photos.js` | Fotos in IndexedDB |
| `zaehler/app.js` | Oberfläche, Diagramme, Verträge, Sicherung, Benachrichtigungstest |
| `zaehler/store.js` | Speicherort: Server auf dem Pi oder Browser |
| `zaehler/server.js` | Server: Oberfläche, Daten, Fotos, Benachrichtigungen (ohne Abhängigkeiten) |
| `zaehler/notify.js` | Home-Assistant-API, geplante Benachrichtigungen |
| `zaehler/config.yaml`, `Dockerfile`, `DOCS.md` | Home-Assistant-Add-on (Ingress, Seitenleiste) |
| `test/zaehler.test.js` | Tests (inkl. Server mit simuliertem Home Assistant) |

---

# Griffbild 🎸

Home-Assistant-Add-on im Ordner `griffbild/`.

Akkorde anzeigen und transponieren, als Add-on mit eigenem Eintrag in der Home-Assistant-Seitenleiste (Ingress).
Lieder werden in `/data/songs.json` auf dem Home Assistant gespeichert und sind in dessen Backups enthalten.

- Akkordfolge oder ganzes Lied (Akkordzeilen über dem Text) eingeben; **+ / −** transponiert alle Akkorde gleichzeitig, Liedtext bleibt unverändert und Akkorde bleiben über der richtigen Silbe
- Griffbilder für Gitarre (offene Griffe, Barré, Slash-Akkorde) oder Klavier, mit Tönen und Intervallen; ▶ spielt den Akkord ab
- Deutsche (H/B, Fis, Es …) oder internationale Schreibweise, Vorzeichen automatisch, ♯ oder ♭; Kapo-Hinweis
- **Meine Lieder:** speichern (Titel, Akkorde, Transposition), Übersicht, Suche in Titeln und Akkorden, Öffnen, Löschen
- **Griffbrett:** alle Töne eines Akkords bis zum 15. Bund, als Tonnamen oder Intervalle, mit markiertem Griff
- **Tonleitern:** 18 gängige Tonleitern in jeder Tonart mit Klaviatur, Griffbrett, Schrittfolge und leitereigenen Akkorden
- **Metronom:** 30–250 BPM, Taktarten 2/4 bis 12/8, Unterteilungen, Tempo tippen
- **PDF:** transponierte Fassung mit Griffbildern (jsPDF liegt bei, funktioniert ohne Internet)
- Links zur Websuche nach Akkordblättern (Ultimate Guitar, Google)

## Installation

*Einstellungen → Add-ons → Add-on-Store → ⋮ → Repositories* und `https://github.com/22fnm7b8yz-bot/claude`
hinzufügen (falls schon für die anderen Add-ons eingetragen, nur „Nach Updates suchen“), dann **Griffbild** installieren, starten und „In Seitenleiste anzeigen“ einschalten.

## Aufbau

| Datei | Inhalt |
| --- | --- |
| `griffbild/config.yaml` | Add-on-Konfiguration (Ingress, Seitenleiste); bei Änderungen `version` erhöhen |
| `griffbild/server.py` | Kleiner Server (nur Python-Standardbibliothek): liefert die App aus, speichert Lieder in `/data/songs.json` |
| `griffbild/app/chords.js` | Akkorde erkennen, transponieren, Töne, Gitarrengriffe, Tonleitern (getestet in `test/chords.test.js`) |
| `griffbild/app/app.js` | Oberfläche, Griffbilder, Ton, Metronom, PDF, Liederspeicher |

Lokal ausprobieren: `GRIFFBILD_DATA=/tmp/griffbild GRIFFBILD_PORT=8099 python3 griffbild/server.py`, dann http://localhost:8099/

---

# Autosuche 🚗

Home-Assistant-Add-on im Ordner `autos/`: **Gebrauchtwagen auf mehreren Portalen gleichzeitig suchen**, ausgewählte
Anzeigen **nebeneinander vergleichen** und als **Excel-Liste** herunterladen.

| Portal | Wie |
| --- | --- |
| **AutoScout24** | Trefferseiten der Webseite (eingebettete Next.js-Daten, 20 Autos pro Seite, mit Preisbewertung) |
| **Kleinanzeigen** | Trefferseiten der Kategorie Autos (eingebettete Anzeigendaten, 25 pro Seite) |
| **mobile.de** | Versuch über die Trefferseite (eingebettete Daten, tolerant gelesen, Marke/Modell werden geprüft). mobile.de blockt automatische Abfragen meistens (aus Rechenzentren immer) – dann Hinweis mit Link samt Filtern |
| Autohero, pkw.de | nur als Link |

**Funktionen**
- **Mehrere Fahrzeuge** auf einmal (bis 8, auch markenübergreifend; Modell-Chips je Marke, BMW-/Mercedes-Baureihen
  zusammengefasst), jedes wird je Portal einzeln abgefragt; Marktpreis-Schätzung je Fahrzeug; **Ausschlüsse** von
  Marken und Modellen; Suche ohne Marke nur mit Filtern
- Marke (Liste) und Modell (Freitext mit Vorschlägen); „Golf“ findet auch Golf Plus/Sportsvan, „3er“ alle 3xx-Modelle,
  „C-Klasse“ alle C 180, C 200 …; Ort/PLZ mit Umkreis oder ganz Deutschland
- Filter: Preis, Erstzulassung, km, PS, Kraftstoff, Getriebe, Karosserie, nur privat, Wörter mit/ohne – werden an die
  Portale weitergegeben und in der App noch einmal einheitlich angewendet
- Sortieren nach neuesten Inseraten, Preis, km, Erstzulassung, PS, Entfernung, Preisbewertung
- **Dubletten** (gleicher Preis, km und Erstzulassung auf beiden Portalen) werden zusammengefasst
- **Vergleich** bis 8 Autos: Details werden aus den Anzeigen nachgeladen (Vorbesitzer, HU, Scheckheft, Unfallfreiheit,
  Farbe, Ausstattung, Beschreibung), beste Werte grün, schlechteste rot, „nur Unterschiede“, Ausstattung „hat zusätzlich“,
  berechnet: Alter, km pro Jahr, Preis pro PS
- **Auswählen** (wie in der iPhone-Fotos-App): Autos antippen → **Excel**, **Vergleichen**, **Teilen**, **Merken**
- **Excel**: Blatt *Autos* (47 Spalten, Links klickbar, Filter) und ab zwei Autos Blatt *Vergleich* (nebeneinander, farbig)
- **Gemeinsame Merkliste** mit Notizen auf dem Server; Suche steckt in der Adresszeile (Lesezeichen/teilen)
- **Bewertung 0–100 Punkte** je Inserat: Preis im Marktvergleich 35 % (eigene Marktpreis-Schätzung per Regression über
  alle Treffer: ln Preis ~ Alter + Alter² + km + ln PS, plus Preisbewertung des Portals), Laufleistung 20 %, Alter 15 %,
  Zustand & Historie 15 % (Signale aus Daten und Text), Inserat & Anbieter 10 %, Entfernung 5 %; sortierbar, Aufschlüsselung
  pro Auto, Erklärtext aus denselben Tabellen wie die Rechnung, im Vergleich und in Excel
- **Gespeicherte Suchen** pro Home-Assistant-Benutzer (Reiter *Gespeichert*): alle auf einmal prüfen, Anzahl neuer
  Angebote, neue Autos in der Liste mit **NEU** markiert
- Design im Stil eines Fahrzeugportals: Filterspalte links, Trefferkarten im Querformat mit Eckdaten-Symbolen und Preis
  rechts; am Handy Karten hochkant, Filter nach der Suche eingeklappt, Tab-Leiste unten; Dunkelmodus

## Starten

```bash
npm run autos        # startet http://localhost:8092 (Node.js 18+, keine Abhängigkeiten)
```

Als Add-on: *Einstellungen → Add-ons → Add-on-Store → ⋮ → Repositories*, `https://github.com/22fnm7b8yz-bot/claude`
(falls schon eingetragen: „Nach Updates suchen“), dann **Autosuche** installieren, starten, „In Seitenleiste anzeigen“.
Updates: `version` in `autos/config.yaml` erhöhen. Ohne Home Assistant: `docker build -t autosuche autos/`,
`docker run -p 8092:8092 autosuche`.

| Datei | Inhalt |
| --- | --- |
| `autos/server.js` | Server: Portale parallel abfragen, mischen, Dubletten, Details, Export, Merkliste, Oberfläche |
| `autos/lib/autoscout.js` | AutoScout24: Such-URL, Trefferliste, Detailseite |
| `autos/lib/kleinanzeigen.js` | Kleinanzeigen: Ort-ID, Modelle, Such-URL, Trefferliste, Detailseite |
| `autos/lib/mobile.js` | mobile.de: Such-URL, Trefferliste (tolerant), Sperre erkennen, Marken-/Modellprüfung |
| `autos/lib/bewertung.js` | Bewertung (Punkte-Kurven, Gewichte, Marktpreis-Regression, Erklärtext) – Server und Browser |
| `autos/lib/benutzer.js` | Gespeicherte Suchen und „gesehen“-Listen pro Benutzer |
| `autos/lib/common.js` | Zahlen/Daten lesen, Filter, Sortierung, Dubletten, Vergleich, Text zum Teilen (Server und Browser) |
| `autos/lib/export.js`, `xlsx.js` | Excel mit Blatt „Autos“ und „Vergleich“ (eigener .xlsx-Schreiber, mehrere Blätter, Farben) |
| `autos/lib/merkliste.js`, `geo.js` | Gemeinsame Merkliste; Ort → Koordinaten (OpenStreetMap) |
| `autos/app.js`, `index.html`, `style.css` | Oberfläche |
| `autos/config.yaml`, `Dockerfile`, `DOCS.md` | Home-Assistant-Add-on (Ingress, Seitenleiste) |
| `test/autos.test.js` | Tests (mit nachgebauten Portal-Antworten) |

