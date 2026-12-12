#!/bin/sh
# Kopiert die App aus akkorde/ in das Home-Assistant-Add-on (dort baut Docker nur mit dem Add-on-Ordner).
set -e
cd "$(dirname "$0")/.."
cp akkorde/index.html akkorde/app.js akkorde/chords.js homeassistant-griffbild/app/
echo "App nach homeassistant-griffbild/app/ kopiert"
