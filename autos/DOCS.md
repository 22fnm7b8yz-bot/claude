# Autosuche

Sucht Gebrauchtwagen auf **AutoScout24** und **Kleinanzeigen** gleichzeitig, zeigt alle Anzeigen in einer
gemeinsamen Liste, vergleicht ausgewählte Autos nebeneinander und speichert sie als **Excel-Liste**.

## Benutzung

Nach dem Start erscheint **Autosuche** in der Seitenleiste von Home Assistant (für alle Benutzer).

1. **Marke** wählen, **Modell** eintippen (Vorschläge erscheinen), optional Ort/PLZ mit Umkreis, Preis,
   Erstzulassung, Kilometer, Kraftstoff, Getriebe. Unter „Weitere Filter“: PS, Karosserie, nur Privat,
   Wörter, die vorkommen müssen oder nicht dürfen, Anzahl Seiten je Portal.
2. **Suchen** – beide Portale werden live abgefragt. Dasselbe Auto auf beiden Portalen wird zusammengefasst
   („auch bei …“). AutoScout24 liefert zusätzlich eine Preisbewertung (Top-Preis … Hoher Preis).
3. **Vergleichen**: bei einem Auto auf „⇄ vergleichen“ tippen, oder **Auswählen** → mehrere Autos antippen →
   **Vergleichen**. Im Reiter *Vergleich* stehen bis zu 8 Autos nebeneinander. Die App lädt dafür die
   Anzeigen-Details nach (Vorbesitzer, HU, Farbe, Scheckheft, Unfallfreiheit, Ausstattung, Beschreibung) und
   markiert je Zeile den **besten Wert grün** und den **schlechtesten rot**. Berechnet werden außerdem Alter,
   km pro Jahr und Preis pro PS. „Nur Unterschiede“ blendet gleiche Zeilen aus.
4. **Excel**: **Auswählen** → Autos antippen → **Excel** (oder im Vergleich auf „Excel“). Die Datei enthält
   das Blatt *Autos* (eine Zeile pro Auto, alle Daten, klickbare Links, Filter in der Kopfzeile) und ab zwei
   Autos das Blatt *Vergleich* (Autos nebeneinander, beste/schlechteste Werte farbig).
5. **Merkliste**: gemeinsam für alle Benutzer, mit Notizen. Liegt auf dem Home-Assistant-Rechner
   (in Backups enthalten). Der Vergleich liegt dagegen im jeweiligen Browser.

**mobile.de** lässt keine automatischen Abfragen zu – unter der Trefferliste gibt es einen Link, der mobile.de
mit Preis, Erstzulassung, Kilometer, Kraftstoff und Getriebe öffnet (bei VW, BMW, Mercedes, Audi, Opel,
Ford und Porsche auch mit Marke).

## Optional: direkter Zugriff ohne Home Assistant

Unter **Netzwerk** in den Add-on-Einstellungen kann Port `8092` freigegeben werden: dann im Heimnetz
`http://homeassistant.local:8092` (ohne Anmeldung – nicht im Router nach außen freigeben).

## Hinweise

- Abfragen gehen von deinem Internetanschluss aus und werden 5 Minuten zwischengespeichert.
- Ändert ein Portal seine Seite, kann es vorübergehend ausfallen – die App zeigt das an, das andere läuft weiter.
- Für die private Autosuche gedacht; die Nutzungsbedingungen der Portale gelten weiterhin.
