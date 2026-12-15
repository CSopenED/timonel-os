# Timonel OS

Distribución Linux ligera basada en **Debian 13 (trixie)** cuyo escritorio es un panel de IA:
conectas tus proveedores con tu propia API key (Claude, OpenAI, Gemini, Mistral) o usas
modelos locales sin conexión con **Ollama**, y chateas directamente desde la pantalla principal.

> Versión 0.1 – primera prueba. Sistema "live" (arranca desde la ISO, sin instalador todavía).

## Qué incluye

| Parte | Qué es |
|---|---|
| Base | Debian 13 mínimo + Openbox (gestor de ventanas muy ligero) |
| Escritorio IA | App web local (`src/timonel-desktop`) a pantalla completa, modo oscuro/claro |
| Proveedores | Claude, OpenAI, Gemini, Mistral (con tu API key) y Ollama (offline) |
| Apps | Firefox ESR, LibreOffice Writer y Calc, PCManFM (archivos), LXTerminal, Mousepad, Ristretto, MuPDF |

## Estructura

```
timonel-os/
├── build.sh                    # genera la ISO
├── src/
│   ├── timonel-desktop/
│   │   ├── server.py           # servidor local (Python, sin dependencias)
│   │   └── web/                # interfaz: index.html, style.css, app.js
│   └── bin/
│       ├── timonel-session     # arranca servidor + ventana del escritorio
│       └── timonel-instalar-ollama
└── live/                       # configuración de live-build
    ├── package-lists/          # paquetes que lleva la ISO
    ├── includes.chroot/        # archivos copiados al sistema (autostart, etc.)
    └── hooks/live/             # scripts que se ejecutan al construir
```

## Construir la ISO con GitHub (sin Debian en tu equipo)

El repositorio trae `.github/workflows/build-iso.yml`. GitHub construye la ISO en sus servidores:

- **Manual:** pestaña **Actions** → *Construir ISO* → **Run workflow**. Al terminar (30-60 min),
  la ISO aparece abajo en *Artifacts* como `timonel-os-iso` (zip para descargar, dura 14 días).
- **Release:** crea una etiqueta y súbela; la ISO queda publicada en **Releases**:
  ```bash
  git tag v0.1 && git push origin v0.1
  ```

## Construir la ISO en local

Necesitas un **Debian 13** (vale una máquina virtual con ~20 GB libres y conexión a internet).

```bash
git clone https://github.com/csopened/timonel-os.git
cd timonel-os
sudo ./build.sh                  # versión ligera
# sudo WITH_OLLAMA=1 ./build.sh  # con Ollama incluido (ISO más grande)
```

La ISO queda en `dist/timonel-os-0.1-amd64.iso` junto con su `.sha256`.
Tarda entre 20 y 60 minutos según tu conexión.

## Probarla en una máquina virtual

1. VirtualBox o QEMU, tipo **Linux / Debian 64-bit**.
2. Mínimo **4 GB de RAM** y 2 CPU (8 GB si vas a usar modelos locales).
3. Monta la ISO y arranca. Entra sola en el escritorio.
   Usuario: `timonel` · contraseña: `live`.

Con QEMU:
```bash
qemu-system-x86_64 -enable-kvm -m 4096 -smp 2 -cdrom dist/timonel-os-0.1-amd64.iso
```

## Usar la IA sin conexión

Abre **Terminal** desde el dock y ejecuta `timonel-instalar-ollama`.
Instala Ollama y, si quieres, descarga `llama3.2:3b` (2 GB). Luego pulsa **Offline** en el chat.

## Seguridad de las API keys

- La ISO **no lleva ninguna clave**: cada persona pone la suya.
- Se guardan en `~/.config/timonel/keys.json` con permisos `600` (solo tu usuario puede leerlas).
  No van cifradas aparte: para eso, cifra el disco al instalar.
- El servidor solo escucha en `127.0.0.1`, comprueba la cabecera `Host` y exige un token
  aleatorio que cambia en cada arranque, para que ninguna web pueda usar tus claves.
- Nunca subas tu carpeta `~/.config/timonel` a GitHub.

## Cambiar el modelo de un proveedor

Pulsa el cuadro del proveedor y edita el campo **Modelo** (por ejemplo, si el proveedor
renombra sus modelos). Se guarda para la próxima vez.

## Próximos pasos

- Logo y pantalla de arranque propios (Plymouth y GRUB)
- Instalador al disco (Calamares)
- Respuestas en streaming y varios chats a la vez
- Modo voz

## Licencias

El código de Timonel OS (todo lo de este repositorio) se publica bajo **licencia MIT** (ver `LICENSE`).
La ISO contiene software de Debian con sus propias licencias (GPL y otras); su código fuente
está disponible en https://sources.debian.org.
Timonel OS no es un producto oficial de Debian ni está afiliado a él.
