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


def chat(provider, model, messages, system=""):
    keys = load_keys()
    key = keys.get(provider)
    if PROVIDERS[provider]["needs_key"] and not key:
        raise RuntimeError("Este proveedor no está conectado. Añade tu API key.")
    msgs = [{"role": m["role"], "content": str(m["content"])} for m in messages
            if m.get("role") in ("user", "assistant")]

    if provider == "anthropic":
        body = {"model": model, "max_tokens": 4096, "messages": msgs}
        if system:
            body["system"] = system
        r = _post("https://api.anthropic.com/v1/messages", body,
                  {"x-api-key": key, "anthropic-version": "2023-06-01"})
        return "".join(b.get("text", "") for b in r.get("content", []))

    sys_msgs = [{"role": "system", "content": system}] if system else []

    if provider in ("openai", "mistral"):
        url = {"openai": "https://api.openai.com/v1/chat/completions",
               "mistral": "https://api.mistral.ai/v1/chat/completions"}[provider]
        r = _post(url, {"model": model, "messages": sys_msgs + msgs}, {"Authorization": f"Bearer {key}"})
        return r["choices"][0]["message"]["content"]

    if provider == "gemini":
        contents = [{"role": "model" if m["role"] == "assistant" else "user",
                     "parts": [{"text": m["content"]}]} for m in msgs]
        body = {"contents": contents}
        if system:
            body["systemInstruction"] = {"parts": [{"text": system}]}
        r = _post(f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
                  body, {"x-goog-api-key": key})
        parts = r.get("candidates", [{}])[0].get("content", {}).get("parts", [])
        return "".join(p.get("text", "") for p in parts)

    if provider == "ollama":
        r = _post(f"{OLLAMA_URL}/api/chat", {"model": model, "messages": sys_msgs + msgs, "stream": False}, {},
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



# ---------- acciones de la IA en el sistema ----------
#
# Niveles de permiso (los elige el usuario en el escritorio):
#   0 Solo chat        -> la IA no puede hacer nada en el sistema
#   1 Lectura          -> leer archivos, listar carpetas, ver el sistema
#   2 Actuar           -> además abrir apps, escribir archivos y ejecutar comandos como tu usuario
#   3 Administrador    -> además comandos con sudo (control total)
# Niveles 1-2: toda acción que cambia algo necesita que el usuario pulse "Aprobar".
# Nivel 3 (control total): se confirma UNA vez al empezar la sesión y desde ahí la IA
# actúa sola, salvo comandos catastróficos (borrar /, formatear discos…), que siempre preguntan.
# Todo se apunta en ~/.config/timonel/acciones.log

LEVELS = {0: "Solo chat", 1: "Lectura", 2: "Actuar con permiso", 3: "Administrador (control total)"}
ACTIONS = {
    # tipo: (nivel mínimo, cambia algo)
    "info_sistema": (1, False),
    "listar": (1, False),
    "leer_archivo": (1, False),
    "abrir_app": (2, True),
    "escribir_archivo": (2, True),
    "comando": (2, True),
    "comando_admin": (3, True),
}
LOG_FILE = CONF_DIR / "acciones.log"
MAX_OUT = 8000


SESSION = {"full_confirmed": False, "welcome_shown": False}   # el control total se confirma en cada arranque

DANGER = [r"\brm\s+(-[a-zA-Z]*\s+)*(/|/\*|~|~/|\$HOME)\s*($|;|&)", r"\bmkfs", r"\bdd\b.*\bof=/dev/",
          r"\bwipefs\b", r"\b(fdisk|parted|sfdisk)\b", r":\(\)\s*\{", r">\s*/dev/sd", r"\bchmod\s+-R\s+\S+\s+/\s*$",
          r"\bpasswd\b", r"\buserdel\b", r"\bshutdown\b|\bpoweroff\b|\breboot\b"]


def stored_level():
    return int(load_settings().get("permission_level", 0))


def get_level():
    lvl = stored_level()
    if lvl == 3 and not SESSION["full_confirmed"]:
        return 2
    return lvl


def is_dangerous(action):
    import re
    text = " ".join(str(action.get(k, "")) for k in ("comando", "ruta"))
    return any(re.search(p, text) for p in DANGER)


def log_action(entry):
    _ensure_conf()
    entry = {"fecha": time.strftime("%Y-%m-%d %H:%M:%S"), **entry}
    fd = os.open(LOG_FILE, os.O_WRONLY | os.O_CREAT | os.O_APPEND, 0o600)
    with os.fdopen(fd, "a", encoding="utf-8") as f:
        f.write(json.dumps(entry, ensure_ascii=False) + "\n")


def read_log(n=100):
    try:
        lines = LOG_FILE.read_text("utf-8").splitlines()[-n:]
        return [json.loads(l) for l in lines]
    except FileNotFoundError:
        return []


def _path(p):
    return Path(os.path.expanduser(str(p or "~"))).resolve()


def _cut(text):
    text = text or ""
    return text if len(text) <= MAX_OUT else text[:MAX_OUT] + "\n…(salida recortada)"


def _run(cmd, stdin=None, timeout=120):
    r = subprocess.run(cmd, input=stdin, capture_output=True, text=True, timeout=timeout,
                       cwd=str(Path.home()))
    out = (r.stdout or "") + (("\n[stderr]\n" + r.stderr) if r.stderr.strip() else "")
    return f"(código de salida {r.returncode})\n" + _cut(out.strip())


def run_action(action, approved, password=None):
    tipo = action.get("tipo")
    if tipo not in ACTIONS:
        raise RuntimeError(f"Acción desconocida: {tipo}")
    need, changes = ACTIONS[tipo]
    level = get_level()
    if level < need:
        raise RuntimeError(f"Tu nivel de permiso ({LEVELS[level]}) no permite '{tipo}'. "
                           f"Hace falta: {LEVELS[need]}.")
    if changes and not approved and level < 3:
        raise RuntimeError("Esta acción necesita tu aprobación.")

    if tipo == "info_sistema":
        info = system_info()
        disk = shutil.disk_usage(str(Path.home()))
        result = (f"RAM: {info['ram']}\nCPU: {info['cpu']}%\n"
                  f"Disco (home): {disk.used // 2**30} de {disk.total // 2**30} GB usados\n"
                  f"Usuario: {os.environ.get('USER', '?')}\nCarpeta personal: {Path.home()}")
    elif tipo == "listar":
        p = _path(action.get("ruta"))
        items = sorted(p.iterdir(), key=lambda x: (not x.is_dir(), x.name.lower()))[:300]
        result = "\n".join(("[carpeta] " if i.is_dir() else "") + i.name for i in items) or "(vacía)"
    elif tipo == "leer_archivo":
        p = _path(action.get("ruta"))
        if p.stat().st_size > 1_000_000:
            raise RuntimeError("El archivo pasa de 1 MB; no lo leo entero.")
        result = _cut(p.read_text("utf-8", errors="replace"))
    elif tipo == "abrir_app":
        app = action.get("app", "")
        cmd = APPS.get(app) or (["xdg-open", str(_path(action.get("ruta")))] if app == "abrir" else None)
        if not cmd or app in ("poweroff", "reboot"):
            raise RuntimeError("Aplicación no permitida.")
        subprocess.Popen(cmd, start_new_session=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        result = f"Abierto: {' '.join(cmd)}"
    elif tipo == "escribir_archivo":
        p = _path(action.get("ruta"))
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(str(action.get("contenido", "")), "utf-8")
        result = f"Guardado {p} ({p.stat().st_size} bytes)"
    elif tipo == "comando":
        result = _run(["bash", "-lc", str(action.get("comando", ""))])
    elif tipo == "comando_admin":
        cmd = str(action.get("comando", ""))
        if password:
            result = _run(["sudo", "-S", "-p", "", "bash", "-lc", cmd], stdin=password + "\n")
        else:
            result = _run(["sudo", "-n", "bash", "-lc", cmd])
            if "a password is required" in result or "se necesita una contraseña" in result:
                raise RuntimeError("sudo pide contraseña: escríbela en la tarjeta de aprobación.")
    return result


def system_prompt(level):
    base = ("Eres el asistente de Timonel OS, un sistema Linux basado en Debian 13. "
            "Responde en español, claro y directo.")
    if level == 0:
        return base + (" No puedes ejecutar nada en el sistema: si hace falta un comando, "
                       "escríbelo para que el usuario lo copie.")
    allowed = [t for t, (n, _) in ACTIONS.items() if n <= level]
    return base + f"""

Puedes actuar en el ordenador del usuario. Nivel de permiso actual: {LEVELS[level]}.
Acciones permitidas: {", ".join(allowed)}.
Para pedir una acción, escribe UN solo bloque así, al final de tu mensaje:

```timonel-accion
{{"tipo": "comando", "comando": "ls -la ~/Descargas", "motivo": "ver qué hay en Descargas"}}
```

Formatos:
- {{"tipo":"info_sistema"}}
- {{"tipo":"listar","ruta":"~/Documentos"}}
- {{"tipo":"leer_archivo","ruta":"~/notas.txt"}}
- {{"tipo":"abrir_app","app":"browser|files|terminal|office"}} o {{"tipo":"abrir_app","app":"abrir","ruta":"~/foto.png"}}
- {{"tipo":"escribir_archivo","ruta":"~/nota.txt","contenido":"..."}}
- {{"tipo":"comando","comando":"..."}}  (como el usuario, sin sudo)
- {{"tipo":"comando_admin","comando":"apt install -y htop"}}  (con sudo; solo en nivel Administrador)

Reglas:
- Una sola acción por mensaje. Explica antes, en una frase, qué vas a hacer y por qué (campo "motivo").
- El usuario verá la acción y decidirá si la aprueba. Después recibirás el resultado en un mensaje
  que empieza por [Resultado de la acción]; úsalo para seguir o para responder.
- Nunca borres archivos, formatees discos ni cambies contraseñas sin que el usuario lo haya pedido
  expresamente. Prefiere comandos no destructivos y no interactivos (usa -y cuando toque).
- Si no hace falta ninguna acción, responde normal sin bloque."""



# ---------- ajustes del sistema ----------

TIMONEL_VERSION = "0.4"
UI_DEFAULTS = {"theme": "timonel-oscuro", "accent": None, "font_size": 15}
TERMINAL_TOOLS = {
    "network": ["lxterminal", "--title=Red", "-e", "nmtui"],
    "update": ["lxterminal", "--title=Actualizar", "-e",
               "bash -c 'sudo apt update && sudo apt full-upgrade; echo; read -p \"Pulsa Enter para cerrar\"'"],
    "installer": ["sudo", "-E", "calamares"],
    "ollama": ["lxterminal", "--title=Ollama", "-e", "bash -c 'timonel-instalar-ollama; read -p \"Pulsa Enter\"'"],
}
KEYBOARDS = {"es": "Español (España)", "latam": "Español (Latinoamérica)", "us": "Inglés (EE. UU.)",
             "gb": "Inglés (Reino Unido)", "fr": "Francés", "de": "Alemán", "it": "Italiano", "pt": "Portugués"}
TIMEZONES = ["Atlantic/Canary", "Europe/Madrid", "Europe/London", "America/Bahia", "America/Sao_Paulo",
             "America/Mexico_City", "America/Bogota", "America/Argentina/Buenos_Aires", "America/New_York",
             "UTC"]


def _out(cmd, timeout=10):
    try:
        return subprocess.run(cmd, capture_output=True, text=True, timeout=timeout).stdout.strip()
    except Exception:
        return ""


def ui_settings():
    return {**UI_DEFAULTS, **load_settings().get("ui", {})}


def sysinfo():
    osr = {}
    try:
        for line in Path("/etc/os-release").read_text().splitlines():
            if "=" in line:
                k, v = line.split("=", 1)
                osr[k] = v.strip('"')
    except Exception:
        pass
    disk = shutil.disk_usage("/")
    info = system_info()
    return {"timonel": TIMONEL_VERSION, "base": osr.get("PRETTY_NAME", "?"),
            "kernel": _out(["uname", "-r"]), "host": _out(["hostname"]),
            "cpu": next((l.split(":", 1)[1].strip() for l in Path("/proc/cpuinfo").read_text().splitlines()
                         if l.startswith("model name")), "?") if Path("/proc/cpuinfo").exists() else "?",
            "cores": os.cpu_count(), "ram": info["ram"],
            "disk": {"used_gb": round(disk.used / 2**30, 1), "total_gb": round(disk.total / 2**30, 1)},
            "user": __import__("getpass").getuser(), "uptime": _out(["uptime", "-p"]),
            "live": Path("/run/live/medium").exists(), "welcome_shown": SESSION["welcome_shown"]}


def display_info():
    raw = _out(["xrandr", "--query"])
    outputs, cur = [], None
    for line in raw.splitlines():
        if " connected" in line:
            cur = {"name": line.split()[0], "modes": [], "current": None}
            outputs.append(cur)
        elif cur and line.startswith("   "):
            parts = line.split()
            mode = parts[0]
            if mode not in cur["modes"]:
                cur["modes"].append(mode)
            if "*" in line:
                cur["current"] = mode
    return outputs


def net_info():
    return {"online": online(),
            "connections": _out(["nmcli", "-t", "-f", "NAME,TYPE,DEVICE", "connection", "show", "--active"]).splitlines(),
            "ip": _out(["hostname", "-I"])}


def timezone_info():
    tz = _out(["timedatectl", "show", "-p", "Timezone", "--value"]) or time.tzname[0]
    return {"current": tz, "options": TIMEZONES}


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
            if path == "/api/permission":
                lvl = get_level()
                return self._send(200, {"level": lvl, "name": LEVELS[lvl], "levels": LEVELS,
                                        "needs_session_confirm": stored_level() == 3 and not SESSION["full_confirmed"]})
            if path == "/api/actions-log":
                return self._send(200, read_log())
            if path == "/api/settings":
                return self._send(200, {"ui": ui_settings(), "keyboard": load_settings().get("keyboard", "es"),
                                        "keyboards": KEYBOARDS, "timezone": timezone_info()})
            if path == "/api/sysinfo":
                return self._send(200, sysinfo())
            if path == "/api/display":
                return self._send(200, display_info())
            if path == "/api/net":
                return self._send(200, net_info())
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
                text = chat(pid, model, body.get("messages", []), system_prompt(get_level()))
                return self._send(200, {"text": text, "model": model, "secs": round(time.time() - t0, 1)})
            if path == "/api/permission":
                lvl = int(body.get("level", 0))
                if lvl not in LEVELS:
                    return self._send(400, {"error": "Nivel no válido"})
                if lvl == 3 and body.get("confirm") != "CONTROL TOTAL":
                    return self._send(400, {"error": "Para el control total hay que confirmarlo expresamente."})
                st = load_settings()
                st["permission_level"] = lvl
                _write_private(SETTINGS_FILE, st)
                SESSION["full_confirmed"] = (lvl == 3)
                log_action({"evento": "nivel_permiso", "nivel": LEVELS[lvl]})
                return self._send(200, {"ok": True, "level": lvl, "name": LEVELS[lvl]})
            if path == "/api/action":
                action = body.get("action") or {}
                level = get_level()
                changes = ACTIONS.get(action.get("tipo"), (0, True))[1]
                approved = body.get("approved") is True or level == 3 or not changes
                if level == 3 and is_dangerous(action) and body.get("approved") is not True:
                    return self._send(200, {"ok": False, "needs_confirm": True,
                                            "result": "Acción peligrosa: necesita tu confirmación."})
                if not approved:
                    log_action({"evento": "rechazada", "accion": action})
                    return self._send(200, {"ok": False, "result": "El usuario ha rechazado la acción."})
                try:
                    result = run_action(action, approved, body.get("password") or None)
                    log_action({"evento": "ejecutada", "accion": action, "resultado": result[:500]})
                    return self._send(200, {"ok": True, "result": result})
                except subprocess.TimeoutExpired:
                    log_action({"evento": "error", "accion": action, "error": "tiempo agotado"})
                    return self._send(200, {"ok": False, "result": "La acción tardó demasiado y se detuvo."})
                except Exception as e:  # noqa: BLE001
                    log_action({"evento": "error", "accion": action, "error": str(e)})
                    return self._send(200, {"ok": False, "result": f"Error: {e}"})
            if path == "/api/welcome-shown":
                SESSION["welcome_shown"] = True
                return self._send(200, {"ok": True})
            if path == "/api/settings/ui":
                st = load_settings()
                ui = {**UI_DEFAULTS, **st.get("ui", {})}
                for k in ("theme", "accent", "font_size"):
                    if k in body:
                        ui[k] = body[k]
                st["ui"] = ui
                _write_private(SETTINGS_FILE, st)
                return self._send(200, {"ok": True, "ui": ui})
            if path == "/api/display":
                out, mode = str(body.get("output", "")), str(body.get("mode", ""))
                if out not in [o["name"] for o in display_info()]:
                    return self._send(400, {"error": "Pantalla no válida"})
                r = subprocess.run(["xrandr", "--output", out, "--mode", mode], capture_output=True, text=True)
                return self._send(200 if r.returncode == 0 else 400,
                                  {"ok": r.returncode == 0, "error": r.stderr.strip()})
            if path == "/api/keyboard":
                lay = body.get("layout")
                if lay not in KEYBOARDS:
                    return self._send(400, {"error": "Distribución no válida"})
                subprocess.run(["setxkbmap", lay], capture_output=True)
                st = load_settings(); st["keyboard"] = lay; _write_private(SETTINGS_FILE, st)
                autostart = Path.home() / ".config/openbox/autostart"
                if autostart.exists():
                    txt = autostart.read_text()
                    import re
                    autostart.write_text(re.sub(r"setxkbmap \S+", f"setxkbmap {lay}", txt))
                return self._send(200, {"ok": True})
            if path == "/api/timezone":
                tz = body.get("tz")
                if tz not in TIMEZONES:
                    return self._send(400, {"error": "Zona no válida"})
                r = subprocess.run(["sudo", "-n", "timedatectl", "set-timezone", tz], capture_output=True, text=True)
                if r.returncode != 0:
                    return self._send(400, {"error": "No se pudo cambiar (hace falta sudo): " + r.stderr.strip()})
                return self._send(200, {"ok": True})
            if path == "/api/tool":
                cmd = TERMINAL_TOOLS.get(body.get("tool"))
                if not cmd:
                    return self._send(400, {"error": "Herramienta no válida"})
                subprocess.Popen(cmd, start_new_session=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                return self._send(200, {"ok": True})
            if path == "/api/privacy":
                what = body.get("what")
                if what == "keys":
                    _write_private(KEYS_FILE, {})
                elif what == "log":
                    if LOG_FILE.exists():
                        LOG_FILE.write_text("")
                else:
                    return self._send(400, {"error": "Opción no válida"})
                return self._send(200, {"ok": True})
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
