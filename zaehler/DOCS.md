# ZählerStand

Zählerstände für **Strom, Gas und Wasser** fotografieren, prüfen und speichern, Verträge mit Laufzeit,
Preisen und Abschlag hinterlegen und den Verbrauch als Diagramm sehen.

## Benutzung

Nach dem Start erscheint **Zählerstand** in der Seitenleiste von Home Assistant (falls nicht: in den
Add-on-Einstellungen „In Seitenleiste anzeigen“ einschalten). Das geht auch in der Home-Assistant-App am Handy –
dort öffnet „📷 Foto vom Zähler“ direkt die Kamera.

- **Daten** (Zählerstände, Verträge, Fotos) liegen auf dem Home-Assistant-Rechner unter `/data`: alle Geräte sehen
  dasselbe, sie bleiben bei Updates erhalten und sind in Home-Assistant-Backups enthalten.
- Wer die App vorher im Browser benutzt hat, wird beim ersten Öffnen gefragt, ob die Daten übernommen werden sollen.
- Die Texterkennung (ca. 4 MB) lädt das Handy beim ersten Mal aus dem Internet.

## Erinnerung vor der Kündigungsfrist

Im Vertrag unter **Bearbeiten → Laufzeit** die **Kündigungsfrist** eintragen (z. B. 3 Monate zum Vertragsende). Daraus
ergibt sich der Kündigungstermin (Vertragsende 31.12. → kündigen bis 30.09.). Direkt darunter: Erinnerung ein/aus und
**wie viele Tage vor Ablauf der Kündigungsfrist** (Schnellwahl 7/14/30/60, Standard 30). Ohne Kündigungsfrist wird
vor dem Vertragsende erinnert. Nach Ablauf der Kündigungsfrist wird keine Erinnerung mehr verschickt.

Tab **Verträge → Knopf „🔔 Erinnerung“**: zeigt die Erinnerung des Vertrags zum gerade gewählten Zähler (Strom, Gas,
Wasser …) zum direkten Ändern, außerdem für alle Verträge das Gerät (z. B. dein Handy mit der Companion App) und die
Uhrzeit der **täglichen Prüfung** (Standard 09:00).

Das Add-on prüft **einmal am Tag** zur eingestellten Uhrzeit und schickt jede Erinnerung einmal – auch wenn die App
geschlossen ist. Zusätzlich wird beim Start des Add-ons geprüft (falls der Pi zur Prüfzeit aus war) und direkt nach
dem Speichern (ein neuer Vertrag, dessen Erinnerungstag schon vorbei ist, meldet sich dann sofort). Die Vertragskarte
zeigt den Termin und „✅ gesendet“. Mit **🧪 Erinnerung jetzt testen** im Vertrag lässt sich die Nachricht vorab ausprobieren.

## Benachrichtigungen testen

Tab **Zähler → 🔔 Benachrichtigung → Testen**: Gerät wählen (alle `notify.mobile_app_…`-Dienste, also Handys mit
der Companion App), Datum und Uhrzeit einstellen und **Planen** – oder **Jetzt senden**. Das Add-on schickt die
Benachrichtigung zur eingestellten Zeit über Home Assistant, auch wenn die Seite geschlossen ist. Im Verlauf steht,
ob das Senden geklappt hat (oder die Fehlermeldung von Home Assistant).

Taucht kein Gerät auf: In der Companion App muss das Handy mit Home Assistant verbunden sein und Benachrichtigungen
erlauben (Einstellungen → Companion App). Unter **Entwicklerwerkzeuge → Aktionen** sollte `notify.mobile_app_…` stehen.

## Optional: direkter Zugriff ohne Home Assistant

Unter **Netzwerk** in den Add-on-Einstellungen kann Port `8091` freigegeben werden. Dann ist die App im Heimnetz
auch unter `http://homeassistant.local:8091` erreichbar (ohne Anmeldung – nur im eigenen Netz verwenden).
Die Kamera-Schaltfläche funktioniert auch über `http`.
