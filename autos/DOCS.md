# Autosuche

Sucht Gebrauchtwagen auf **AutoScout24**, **Kleinanzeigen** und – soweit es sich abfragen lässt – **mobile.de** gleichzeitig, zeigt alle Anzeigen in einer
gemeinsamen Liste, vergleicht ausgewählte Autos nebeneinander und speichert sie als **Excel-Liste**.

## Benutzung

Nach dem Start erscheint **Autosuche** in der Seitenleiste von Home Assistant (für alle Benutzer).

1. In der Filterspalte (am Handy oben, nach der Suche eingeklappt – „Filter ändern“) **Marke** wählen,
   **Modell** eintippen (Vorschläge erscheinen), optional Ort/PLZ mit Umkreis, Preis, Erstzulassung,
   Kilometer, PS, Kraftstoff, Getriebe. Unter „Weitere Filter“: Karosserie, nur Privat, Wörter, die
   vorkommen müssen oder nicht dürfen, Anzahl Seiten je Portal, Portale an/aus.
   - **Mehrere Fahrzeuge auf einmal** (bis 8): nach der Marke die beliebten Modelle antippen (BMW als
     1er/3er/5er …, Mercedes als A-/C-/E-Klasse …), oder Modell eintippen und **＋ Weiteres** – dann
     die nächste Marke wählen. Auch „Golf, Polo“ mit Komma geht. Jedes Fahrzeug wird bei jedem Portal
     einzeln abgefragt (ab 4 Fahrzeugen höchstens 2 Seiten je Portal), die Treffer landen in einer Liste.
   - **Ausschließen** (unter „Weitere Filter“): ganze Marken (z. B. Fiat) oder einzelne Modelle
     (z. B. VW Golf GTI). Damit geht auch eine Suche **ohne Marke**, etwa „Kombi, Diesel, bis 15.000 €,
     aber ohne Fiat und Dacia“ – dann muss mindestens ein Filter gesetzt sein; mobile.de wird ohne Marke
     nicht abgefragt.
   - **Ausstattung** („Muss haben“): z. B. Panoramadach, Anhängerkupplung, Sitzheizung, Standheizung,
     Leder, ACC, Rückfahrkamera, LED, Head-up-Display, CarPlay, Allrad, Scheckheft, Nichtraucher.
     AutoScout24 und Kleinanzeigen filtern das direkt (Kleinanzeigen teils über ein Suchwort im
     Anzeigentext); was ein Portal nicht kann, prüft die App im Titel, in der Beschreibung bzw. in der
     Ausstattungsliste. Kleinanzeigen unterscheidet nicht zwischen Schiebe- und Panoramadach.
2. **Angebote suchen** – die Portale werden live abgefragt. Dasselbe Auto auf beiden Portalen wird zusammengefasst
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
6. **Suchen speichern**: unter dem Suchen-Knopf auf **☆ Suche speichern** tippen. Im Reiter *Gespeichert*
   stehen alle gespeicherten Suchen – jeder Home-Assistant-Benutzer hat seine eigenen. **Alle auf neue
   Angebote prüfen** fragt sie nacheinander ab und zählt, was seit dem letzten Anzeigen dazugekommen ist;
   beim Öffnen sind diese Autos mit **NEU** markiert („nur neue zeigen“ blendet den Rest aus).

7. **Bewertung**: Jedes Auto bekommt **0–100 Punkte** (Sehr gut ab 80, Gut ab 65, Okay ab 50, Mäßig ab 35).
   Bewertet werden *Preis im Marktvergleich* (35 %), *Laufleistung* (20 %), *Alter* (15 %),
   *Zustand & Historie* (15 %: unfallfrei, Scheckheft, Vorbesitzer, HU, Hinweise auf Schäden),
   *Inserat & Anbieter* (10 %: Bilder, Händler/privat, Angaben) und *Entfernung* (5 %). Den Marktpreis schätzt
   die App aus allen Treffern der Suche (Alter, km, PS). Sortieren: „Beste Bewertung (Punkte)“. Auf die
   Punkte tippen zeigt die Rechnung für dieses Auto, **ⓘ Bewertung** erklärt das ganze System. Im Vergleich
   und in Excel stehen Gesamt- und Teilpunkte. Nach dem Laden der Details (Vergleich) wird die Bewertung genauer.

**mobile.de** schützt sich stark gegen automatische Abfragen. Die App versucht es bei jeder Suche (Marke nötig);
wird sie abgewiesen, steht in der Zusammenfassung „lässt keine automatische Abfrage zu“ mit einem Link, der
mobile.de mit Marke, Preis, Erstzulassung, Kilometer, PS, Kraftstoff, Getriebe und Ort öffnet (das Modell
dort bitte selbst wählen). Kommt die Abfrage durch, erscheinen die Autos in der Liste (ohne Detail-Vergleich);
Autos, deren Titel nicht zur gewählten Marke bzw. zum Modell passt, werden zur Sicherheit verworfen.
Wer mobile.de gar nicht will, schaltet es unter „Weitere Filter → Portale“ aus.

## Optional: direkter Zugriff ohne Home Assistant

Unter **Netzwerk** in den Add-on-Einstellungen kann Port `8092` freigegeben werden: dann im Heimnetz
`http://homeassistant.local:8092` (ohne Anmeldung – nicht im Router nach außen freigeben).

## Hinweise

- Abfragen gehen von deinem Internetanschluss aus und werden 5 Minuten zwischengespeichert.
- Ändert ein Portal seine Seite, kann es vorübergehend ausfallen – die App zeigt das an, die anderen laufen weiter.
- Für die private Autosuche gedacht; die Nutzungsbedingungen der Portale gelten weiterhin.
