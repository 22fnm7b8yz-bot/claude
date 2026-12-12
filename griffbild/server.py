#!/usr/bin/env python3
"""Griffbild für Home Assistant: liefert die App aus und speichert Lieder in /data/songs.json.

Nur Python-Standardbibliothek. Home Assistant leitet über Ingress weiter und entfernt dabei
den Pfadanfang, deshalb arbeitet die App ausschließlich mit relativen Adressen.
"""
import json
import mimetypes
import os
import re
import sys
import tempfile
import threading
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

DATA_DIR = Path(os.environ.get("GRIFFBILD_DATA", "/data"))
SONGS_FILE = DATA_DIR / "songs.json"
STATIC_DIR = Path(os.environ.get("GRIFFBILD_STATIC", Path(__file__).with_name("app"))).resolve()
PORT = int(os.environ.get("GRIFFBILD_PORT", "8099"))

ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
MAX_BODY = 512 * 1024
MAX_SONGS = 5000
LOCK = threading.Lock()

mimetypes.add_type("text/javascript", ".js")
mimetypes.add_type("application/manifest+json", ".webmanifest")


def load_songs():
    try:
        with SONGS_FILE.open(encoding="utf-8") as f:
            data = json.load(f)
        return data if isinstance(data, dict) else {}
    except FileNotFoundError:
        return {}
    except (OSError, ValueError) as err:
        print(f"songs.json nicht lesbar: {err}", file=sys.stderr)
        return {}


def store_songs(songs):
    """Atomar schreiben, damit bei Stromausfall keine halbe Datei entsteht."""
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=DATA_DIR, prefix=".songs-", suffix=".json")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(songs, f, ensure_ascii=False, indent=1)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, SONGS_FILE)
    except BaseException:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise


def clean_song(body):
    """Nur bekannte Felder mit sinnvollen Typen übernehmen."""
    if not isinstance(body, dict):
        raise ValueError("Objekt erwartet")
    title = body.get("title")
    text = body.get("text")
    if not isinstance(title, str) or not title.strip() or len(title) > 300:
        raise ValueError("Titel fehlt oder ist zu lang")
    if not isinstance(text, str) or len(text) > 200_000:
        raise ValueError("Text fehlt oder ist zu lang")
    offset = body.get("offset", 0)
    if not isinstance(offset, int) or isinstance(offset, bool) or not -24 <= offset <= 24:
        offset = 0
    notation = body.get("notation") if body.get("notation") in ("de", "int") else "de"
    song = {"title": title.strip(), "text": text, "offset": offset, "notation": notation}
    for key in ("createdAt", "updatedAt"):
        value = body.get(key)
        if isinstance(value, (int, float)) and not isinstance(value, bool) and value > 0:
            song[key] = int(value)
    return song


class Handler(BaseHTTPRequestHandler):
    server_version = "Griffbild/1.0"

    def log_message(self, fmt, *args):  # knappe Logs im Add-on-Protokoll
        if os.environ.get("GRIFFBILD_DEBUG"):
            super().log_message(fmt, *args)

    def send_json(self, status, payload):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def song_id(self):
        m = re.match(r"^/api/songs/([^/?#]+)$", self.path.split("?", 1)[0])
        if not m or not ID_RE.match(m.group(1)):
            return None
        return m.group(1)

    # --- API ---

    def do_GET(self):
        path = self.path.split("?", 1)[0]
        if path == "/api/songs":
            with LOCK:
                songs = load_songs()
            self.send_json(HTTPStatus.OK, [{"id": k, **v} for k, v in songs.items()])
            return
        if path == "/api/health":
            self.send_json(HTTPStatus.OK, {"ok": True})
            return
        self.serve_static(path)

    def do_HEAD(self):
        self.serve_static(self.path.split("?", 1)[0], head=True)

    def do_PUT(self):
        song_id = self.song_id()
        if not song_id:
            self.send_json(HTTPStatus.NOT_FOUND, {"error": "unbekannte Adresse"})
            return
        length = int(self.headers.get("Content-Length") or 0)
        if length <= 0 or length > MAX_BODY:
            self.send_json(HTTPStatus.REQUEST_ENTITY_TOO_LARGE, {"error": "Lied ist zu groß"})
            return
        try:
            song = clean_song(json.loads(self.rfile.read(length).decode("utf-8")))
        except (ValueError, UnicodeDecodeError) as err:
            self.send_json(HTTPStatus.BAD_REQUEST, {"error": str(err)})
            return
        with LOCK:
            songs = load_songs()
            if song_id not in songs and len(songs) >= MAX_SONGS:
                self.send_json(HTTPStatus.INSUFFICIENT_STORAGE, {"error": "zu viele Lieder"})
                return
            songs[song_id] = song
            store_songs(songs)
        self.send_json(HTTPStatus.OK, {"id": song_id, **song})

    def do_DELETE(self):
        song_id = self.song_id()
        if not song_id:
            self.send_json(HTTPStatus.NOT_FOUND, {"error": "unbekannte Adresse"})
            return
        with LOCK:
            songs = load_songs()
            existed = songs.pop(song_id, None) is not None
            if existed:
                store_songs(songs)
        self.send_json(HTTPStatus.OK if existed else HTTPStatus.NOT_FOUND, {"deleted": existed})

    # --- Dateien der App ---

    def serve_static(self, path, head=False):
        rel = path.lstrip("/") or "index.html"
        target = (STATIC_DIR / rel).resolve()
        if target.is_dir():
            target = target / "index.html"
        if STATIC_DIR not in target.parents or not target.is_file():
            self.send_json(HTTPStatus.NOT_FOUND, {"error": "nicht gefunden"})
            return
        data = target.read_bytes()
        ctype = mimetypes.guess_type(target.name)[0] or "application/octet-stream"
        if ctype.startswith("text/") or ctype.endswith("javascript"):
            ctype += "; charset=utf-8"
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-cache")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        if not head:
            self.wfile.write(data)


def main():
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    httpd = ThreadingHTTPServer(("0.0.0.0", PORT), Handler)
    print(f"Griffbild läuft auf Port {PORT}, Lieder in {SONGS_FILE}", flush=True)
    httpd.serve_forever()


if __name__ == "__main__":
    main()
