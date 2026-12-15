#!/usr/bin/env python3
"""Timonel OS – servidor local del escritorio IA.

Sirve la interfaz web del escritorio y hace de puente con los proveedores de IA.
Solo escucha en 127.0.0.1. Las API keys se guardan en ~/.config/timonel/keys.json
con permisos 600 (solo las puede leer el usuario dueño).

Solo usa la biblioteca estándar de Python 3.
"""
import json
import os
import secrets
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HOST = "127.0.0.1"
PORT = int(os.environ.get("TIMONEL_PORT", "8765"))
WEB_DIR = Path(__file__).resolve().parent / "web"
CONF_DIR = Path(os.environ.get("XDG_CONFIG_HOME", Path.home() / ".config")) / "timonel"
KEYS_FILE = CONF_DIR / "keys.json"
SETTINGS_FILE = CONF_DIR / "settings.json"
TOKEN = secrets.token_urlsafe(32)
OLLAMA_URL = os.environ.get("TIMONEL_OLLAMA_URL", "http://127.0.0.1:11434")

PROVIDERS = {
    "anthropic": {"name": "Claude", "model": "claude-sonnet-5-5", "needs_key": True},
    "openai": {"name": "OpenAI", "model": "gpt-5-mini", "needs_key": True},
    "gemini": {"name": "Gemini", "model": "gemini-2.5-flash", "needs_key": True},
    "mistral": {"name": "Mistral", "model": "mistral-small-latest", "needs_key": True},
    "ollama": {"name": "Ollama (local)", "model": "llama3.2:3b", "needs_key": False},
}

# Programas que el dock puede abrir. Nada fuera de esta lista se ejecuta.
APPS = {
    "files": ["pcmanfm"],
    "browser": ["firefox-esr"],
    "terminal": ["lxterminal"],
    "office": ["libreoffice", "--writer"],
    "poweroff": ["systemctl", "poweroff"],
    "reboot": ["systemctl", "reboot"],
}

MIME = {".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
        ".js": "application/javascript; charset=utf-8", ".svg": "image/svg+xml",
        ".png": "image/png", ".woff2": "font/woff2"}


# ---------- almacenamiento ----------

def _ensure_conf():
    CONF_DIR.mkdir(parents=True, exist_ok=True)
    os.chmod(CONF_DIR, 0o700)


def _read_json(path, default):
    try:
        return json.loads(path.read_text("utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        return default


def _write_private(path, data):
    _ensure_conf()
    tmp = path.with_suffix(".tmp")
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2)
    os.replace(tmp, path)
    os.chmod(path, 0o600)


def load_keys():
    return _read_json(KEYS_FILE, {})


def load_settings():
    return _read_json(SETTINGS_FILE, {"models": {}})


def mask(key):
    return "••••" + key[-4:] if key and len(key) > 8 else "••••"


# ---------- proveedores ----------

def _post(url, body, headers, timeout=120):
    req = urllib.request.Request(url, data=json.dumps(body).encode(), method="POST",
                                 headers={"Content-Type": "application/json", **headers})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return json.loads(r.read().decode())
    except urllib.error.HTTPError as e:
        detail = e.read().decode(errors="replace")[:400]
        raise RuntimeError(f"El proveedor respondió {e.code}: {detail}")
    except urllib.error.URLError as e:
        raise RuntimeError(f"No se pudo conectar: {e.reason}")


def chat(provider, model, messages):
    keys = load_keys()
    key = keys.get(provider)
    if PROVIDERS[provider]["needs_key"] and not key:
        raise RuntimeError("Este proveedor no está conectado. Añade tu API key.")
    msgs = [{"role": m["role"], "content": str(m["content"])} for m in messages
            if m.get("role") in ("user", "assistant")]

    if provider == "anthropic":
        r = _post("https://api.anthropic.com/v1/messages",
                  {"model": model, "max_tokens": 4096, "messages": msgs},
                  {"x-api-key": key, "anthropic-version": "2023-06-01"})
        return "".join(b.get("text", "") for b in r.get("content", []))

    if provider in ("openai", "mistral"):
        url = {"openai": "https://api.openai.com/v1/chat/completions",
               "mistral": "https://api.mistral.ai/v1/chat/completions"}[provider]
        r = _post(url, {"model": model, "messages": msgs}, {"Authorization": f"Bearer {key}"})
        return r["choices"][0]["message"]["content"]

    if provider == "gemini":
        contents = [{"role": "model" if m["role"] == "assistant" else "user",
                     "parts": [{"text": m["content"]}]} for m in msgs]
        r = _post(f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
                  {"contents": contents}, {"x-goog-api-key": key})
        parts = r.get("candidates", [{}])[0].get("content", {}).get("parts", [])
        return "".join(p.get("text", "") for p in parts)

    if provider == "ollama":
        r = _post(f"{OLLAMA_URL}/api/chat", {"model": model, "messages": msgs, "stream": False}, {},
                  timeout=600)
        return r.get("message", {}).get("content", "")

    raise RuntimeError("Proveedor desconocido")


def ollama_models():
    try:
        with urllib.request.urlopen(f"{OLLAMA_URL}/api/tags", timeout=2) as r:
            data = json.loads(r.read().decode())
        return {"running": True, "models": [
            {"name": m["name"], "size_gb": round(m.get("size", 0) / 1e9, 1)} for m in data.get("models", [])]}
    except Exception:
        return {"running": False, "installed": bool(shutil.which("ollama")), "models": []}


# ---------- sistema ----------

_last_cpu = None


def system_info():
    global _last_cpu
    mem = {}
    try:
        for line in Path("/proc/meminfo").read_text().splitlines():
            k, v = line.split(":", 1)
            mem[k] = int(v.split()[0])
        total, avail = mem["MemTotal"], mem["MemAvailable"]
        ram = {"used_gb": round((total - avail) / 1048576, 1), "total_gb": round(total / 1048576, 1),
               "pct": round(100 * (total - avail) / total)}
    except Exception:
        ram = None
    cpu = None
    try:
        vals = list(map(int, Path("/proc/stat").read_text().splitlines()[0].split()[1:]))
        idle, total = vals[3] + vals[4], sum(vals)
        if _last_cpu:
            di, dt = idle - _last_cpu[0], total - _last_cpu[1]
            cpu = round(100 * (1 - di / dt)) if dt else 0
        _last_cpu = (idle, total)
    except Exception:
        pass
    return {"ram": ram, "cpu": cpu}


def online():
    try:
        urllib.request.urlopen("https://deb.debian.org", timeout=3)
        return True
    except Exception:
        return False


# ---------- HTTP ----------

class Handler(BaseHTTPRequestHandler):
    server_version = "TimonelDesktop/0.1"

    def log_message(self, fmt, *args):
        sys.stderr.write("[timonel] " + fmt % args + "\n")

    def _host_ok(self):
        return self.headers.get("Host", "") in (f"127.0.0.1:{PORT}", f"localhost:{PORT}")

    def _send(self, code, body, ctype="application/json; charset=utf-8"):
        data = body if isinstance(body, bytes) else json.dumps(body).encode()
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(data)

    def _auth(self):
        if not self._host_ok() or self.headers.get("X-Timonel-Token") != TOKEN:
            self._send(403, {"error": "prohibido"})
            return False
        return True

    def _body(self):
        n = int(self.headers.get("Content-Length", "0") or 0)
        if n > 2_000_000:
            raise RuntimeError("Mensaje demasiado grande")
        return json.loads(self.rfile.read(n) or b"{}")

    # -- GET
    def do_GET(self):
        if not self._host_ok():
            return self._send(403, {"error": "host no permitido"})
        path = self.path.split("?", 1)[0]
        if path.startswith("/api/"):
            if not self._auth():
                return
            if path == "/api/providers":
                keys, st = load_keys(), load_settings()
                out = []
                for pid, p in PROVIDERS.items():
                    out.append({"id": pid, "name": p["name"], "needs_key": p["needs_key"],
                                "connected": (pid in keys) if p["needs_key"] else ollama_models()["running"],
                                "masked": mask(keys[pid]) if pid in keys else None,
                                "model": st["models"].get(pid, p["model"])})
                return self._send(200, out)
            if path == "/api/system":
                return self._send(200, system_info())
            if path == "/api/online":
                return self._send(200, {"online": online()})
            if path == "/api/ollama":
                return self._send(200, ollama_models())
            return self._send(404, {"error": "no existe"})

        rel = "index.html" if path in ("/", "") else path.lstrip("/")
        f = (WEB_DIR / rel).resolve()
        if WEB_DIR not in f.parents or not f.is_file():
            return self._send(404, b"no encontrado", "text/plain")
        data = f.read_bytes()
        if f.name == "index.html":
            data = data.replace(b"__TIMONEL_TOKEN__", TOKEN.encode())
        self._send(200, data, MIME.get(f.suffix, "application/octet-stream"))

    # -- POST / DELETE
    def do_POST(self):
        if not self._auth():
            return
        path = self.path.split("?", 1)[0]
        try:
            body = self._body()
            if path == "/api/key":
                pid, key = body.get("provider"), (body.get("key") or "").strip()
                if pid not in PROVIDERS or not PROVIDERS[pid]["needs_key"] or len(key) < 8:
                    return self._send(400, {"error": "Clave o proveedor no válido"})
                keys = load_keys()
                keys[pid] = key
                _write_private(KEYS_FILE, keys)
                return self._send(200, {"ok": True, "masked": mask(key)})
            if path == "/api/model":
                pid, model = body.get("provider"), (body.get("model") or "").strip()
                if pid not in PROVIDERS or not model:
                    return self._send(400, {"error": "Datos no válidos"})
                st = load_settings()
                st["models"][pid] = model
                _write_private(SETTINGS_FILE, st)
                return self._send(200, {"ok": True})
            if path == "/api/chat":
                pid = body.get("provider")
                if pid not in PROVIDERS:
                    return self._send(400, {"error": "Proveedor no válido"})
                model = body.get("model") or load_settings()["models"].get(pid, PROVIDERS[pid]["model"])
                t0 = time.time()
                text = chat(pid, model, body.get("messages", []))
                return self._send(200, {"text": text, "model": model, "secs": round(time.time() - t0, 1)})
            if path == "/api/launch":
                cmd = APPS.get(body.get("app"))
                if not cmd:
                    return self._send(400, {"error": "Aplicación no permitida"})
                if not shutil.which(cmd[0]):
                    return self._send(404, {"error": f"{cmd[0]} no está instalado"})
                subprocess.Popen(cmd, start_new_session=True,
                                 stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                return self._send(200, {"ok": True})
            return self._send(404, {"error": "no existe"})
        except RuntimeError as e:
            return self._send(502, {"error": str(e)})
        except Exception as e:  # noqa: BLE001
            return self._send(500, {"error": f"Error interno: {e}"})

    def do_DELETE(self):
        if not self._auth():
            return
        parts = self.path.split("?", 1)[0].strip("/").split("/")
        if len(parts) == 3 and parts[:2] == ["api", "key"]:
            keys = load_keys()
            keys.pop(parts[2], None)
            _write_private(KEYS_FILE, keys)
            return self._send(200, {"ok": True})
        self._send(404, {"error": "no existe"})


def main():
    _ensure_conf()
    srv = ThreadingHTTPServer((HOST, PORT), Handler)
    print(f"[timonel] escritorio en http://{HOST}:{PORT}", flush=True)
    srv.serve_forever()


if __name__ == "__main__":
    main()
