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

# Griffbild 🎸 – Home-Assistant-Add-on (`homeassistant-griffbild/`)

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
hinzufügen (vor dem Merge nach `main`: `https://github.com/22fnm7b8yz-bot/claude#claude/gallant-fermi-umsnis`),
dann **Griffbild** installieren, starten und „In Seitenleiste anzeigen“ einschalten.

## Aufbau

| Datei | Inhalt |
| --- | --- |
| `homeassistant-griffbild/config.yaml` | Add-on-Konfiguration (Ingress, Seitenleiste); bei Änderungen `version` erhöhen |
| `homeassistant-griffbild/server.py` | Kleiner Server (nur Python-Standardbibliothek): liefert die App aus, speichert Lieder in `/data/songs.json` |
| `homeassistant-griffbild/app/chords.js` | Akkorde erkennen, transponieren, Töne, Gitarrengriffe, Tonleitern (getestet in `test/chords.test.js`) |
| `homeassistant-griffbild/app/app.js` | Oberfläche, Griffbilder, Ton, Metronom, PDF, Liederspeicher |

Lokal ausprobieren: `GRIFFBILD_DATA=/tmp/griffbild GRIFFBILD_PORT=8099 python3 homeassistant-griffbild/server.py`, dann http://localhost:8099/
