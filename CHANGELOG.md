# Historial de cambios de Timonel OS

## v0.4 – Temas del escritorio
- Selector de temas en Ajustes → Apariencia con 15 estilos: Timonel oscuro, Timonel claro,
  Terminal hacker, Neón cyberpunk, Mosaico ámbar, Náutico, Minimal, Retro 95, Drácula, Nórdico,
  Solarizado, Synthwave, Bosque, Papel y Alto contraste.
- Cada tema cambia colores, tipografía, esquinas, bordes y sombras al momento, sin reiniciar.
- Color de acento opcional encima de cualquier tema (o el color propio del tema).
- El botón de la barra superior alterna entre Timonel claro y oscuro.
- Añadida la fuente JetBrains Mono.

## v0.3 – Instalador al disco
- Instalador gráfico (Calamares) con la marca Timonel OS: idioma, zona horaria, teclado, disco y usuario.
- Pantalla de bienvenida al arrancar: **Probar Timonel** (modo live) o **Instalar Timonel**.
- Aviso de "Modo live" en el escritorio y botón **Instalar** en Ajustes → Sistema.
- Paquetes de arranque GRUB para BIOS y UEFI en la imagen.
- Una vez instalado se guardan archivos, API keys, ajustes y modelos de Ollama.

## v0.2 – Permisos de la IA y Ajustes
- La IA puede actuar en el sistema con 4 niveles: Solo chat, Lectura, Actuar con permiso y Control total.
- Control total: se confirma una vez por sesión; las acciones catastróficas siempre piden confirmación.
- Registro de todas las acciones de la IA (`~/.config/timonel/acciones.log`).
- Nueva app de **Ajustes**: apariencia (tema, color de acento, tamaño de texto), IA, pantalla,
  teclado, red, fecha y hora, privacidad, sistema y acerca de.
- Arreglados los fallos gráficos en máquinas virtuales (escritorio sin aceleración por GPU).
- El instalador de Ollama elige un modelo que quepa en el espacio libre.

## v0.1 – Primera versión
- Distro live basada en Debian 13 (trixie) con Openbox.
- Escritorio IA estilo macOS con modo oscuro y claro.
- Proveedores: Claude, OpenAI, Gemini y Mistral con la API key de cada usuario, y Ollama sin conexión.
- Atajos rápidos, panel de CPU y RAM, y dock con Archivos, Firefox, LibreOffice, Terminal y Apagar.
- Compilación automática de la ISO con GitHub Actions.
- Correcciones: arranque del escritorio sin depender de archivos ocultos; creación del usuario
  live y paquetes de la sesión gráfica.
