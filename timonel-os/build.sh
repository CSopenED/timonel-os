#!/bin/bash
# Timonel OS – genera la ISO arrancable con live-build.
#
# Uso (en un Debian 13 "trixie", real o en máquina virtual):
#   sudo ./build.sh                 # ISO ligera, sin Ollama
#   sudo WITH_OLLAMA=1 ./build.sh   # incluye Ollama (ISO más grande)
#
# Resultado: dist/timonel-os-<versión>-amd64.iso
set -euo pipefail

VERSION="0.3"
DIST="trixie"
ROOT="$(cd "$(dirname "$0")" && pwd)"
WORK="$ROOT/build"
OUT="$ROOT/dist"

if [ "$(id -u)" -ne 0 ]; then
  echo "Ejecuta este script con sudo: sudo ./build.sh" >&2
  exit 1
fi

if ! command -v lb >/dev/null 2>&1; then
  echo ">> Instalando live-build…"
  apt-get update
  apt-get install -y live-build
fi

echo ">> Preparando carpeta de trabajo en $WORK"
if [ -d "$WORK" ]; then (cd "$WORK" && lb clean --purge >/dev/null 2>&1 || true); fi
rm -rf "$WORK"
mkdir -p "$WORK" "$OUT"
cd "$WORK"

lb config \
  --distribution "$DIST" \
  --architectures amd64 \
  --archive-areas "main contrib non-free-firmware" \
  --binary-images iso-hybrid \
  --debian-installer none \
  --apt-recommends false \
  --iso-application "Timonel OS" \
  --iso-volume "TIMONEL_OS" \
  --iso-publisher "Timonel OS" \
  --bootappend-live "boot=live components quiet splash locales=es_ES.UTF-8 keyboard-layouts=es timezone=Atlantic/Canary hostname=timonel username=timonel"

echo ">> Copiando configuración de Timonel"
cp -r "$ROOT/live/package-lists/." config/package-lists/
cp -r "$ROOT/live/includes.chroot/." config/includes.chroot/
mkdir -p config/hooks/live
cp "$ROOT/live/hooks/live/0100-timonel.hook.chroot" config/hooks/live/
if [ "${WITH_OLLAMA:-0}" = "1" ]; then
  echo ">> Incluyendo Ollama"
  cp "$ROOT/live/hooks/live/0200-ollama.hook.chroot.optional" config/hooks/live/0200-ollama.hook.chroot
fi
chmod +x config/hooks/live/*.hook.chroot

mkdir -p config/includes.chroot/opt/timonel config/includes.chroot/usr/local/bin
cp -r "$ROOT/src/timonel-desktop" config/includes.chroot/opt/timonel/
cp "$ROOT/src/bin/"* config/includes.chroot/usr/local/bin/

echo ">> Construyendo la ISO (puede tardar 20-60 minutos)…"
lb build 2>&1 | tee "$OUT/build.log"

ISO="$(ls -1 "$WORK"/*.iso 2>/dev/null | head -n1 || true)"
if [ -z "$ISO" ]; then
  echo "!! No se generó la ISO. Revisa $OUT/build.log" >&2
  exit 1
fi
FINAL="$OUT/timonel-os-$VERSION-amd64.iso"
mv "$ISO" "$FINAL"
(cd "$OUT" && sha256sum "$(basename "$FINAL")" > "$(basename "$FINAL").sha256")
echo
echo ">> Hecho: $FINAL ($(du -h "$FINAL" | cut -f1))"
echo "   Arráncala en VirtualBox/QEMU con al menos 4 GB de RAM (8 GB si usas Ollama)."
