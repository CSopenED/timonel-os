"use strict";
// Timonel OS – lógica del escritorio IA
const TOKEN = document.querySelector('meta[name="timonel-token"]').content;
const $ = (s) => document.querySelector(s);

let providers = [];
let current = null;          // id del proveedor activo
let editing = null;          // id del proveedor en la tarjeta de conexión
let offline = false;
let history = [];            // [{role, content}]

async function api(path, opts = {}) {
  const res = await fetch(path, {
    ...opts,
    headers: { "Content-Type": "application/json", "X-Timonel-Token": TOKEN, ...(opts.headers || {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
  return data;
}

// ---------- apariencia ----------
const SANS = '"Inter", "DejaVu Sans", system-ui, sans-serif';
const SERIF = '"DM Serif Display", "Source Serif 4", "DejaVu Serif", Georgia, serif';
const BODY_SERIF = '"Source Serif 4", "DejaVu Serif", Georgia, serif';
const MONO = '"JetBrains Mono", "DejaVu Sans Mono", monospace';
const RETRO = 'Tahoma, Verdana, "DejaVu Sans", sans-serif';

const THEMES = {
  "timonel-oscuro": { name: "Timonel oscuro", desc: "El de siempre, en oscuro", mode: "dark", v: {
    bg: "#0F1115", bar: "rgba(24,27,33,.9)", line: "#2A2F38", text: "#E5E7EB", card: "#1A1D23", muted: "#AEB6C2", ok: "#34D399",
    border: "#3A404B", input: "#111318", soft: "#262A31", track: "#2A2F38", danger: "#F87171", accent: "#3B82F6", accentText: "#FFFFFF",
    shadow: "0 6px 20px rgba(0,0,0,.35)", shadowBig: "0 24px 60px rgba(0,0,0,.5)", font: SANS, headFont: SANS, r: 14 } },
  "timonel-claro": { name: "Timonel claro", desc: "Estilo macOS, claro", mode: "light", v: {
    bg: "#E8EDF4", bar: "rgba(255,255,255,.78)", line: "#D5DCE6", text: "#111827", card: "#FFFFFF", muted: "#4B5563", ok: "#047857",
    border: "#D1D5DB", input: "#F9FAFB", soft: "#F3F4F6", track: "#E5E7EB", danger: "#B91C1C", accent: "#2563EB", accentText: "#FFFFFF",
    shadow: "0 6px 20px rgba(15,23,42,.08)", shadowBig: "0 24px 60px rgba(15,23,42,.18)", font: SANS, headFont: SANS, r: 14 } },
  "hacker": { name: "Terminal hacker", desc: "Negro y verde terminal", mode: "dark", v: {
    bg: "#070A08", bar: "#0B100D", line: "#1A241E", text: "#DDE7E0", card: "#0E1511", muted: "#8FA397", ok: "#3DDC84",
    border: "#2A3A30", input: "#070A08", soft: "#16301F", track: "#1A241E", danger: "#FF6B6B", accent: "#3DDC84", accentText: "#04140A",
    shadow: "none", shadowBig: "none", font: SANS, headFont: MONO, r: 10, frame: "1px solid #1F3A2A", caps: "uppercase", tracking: ".1em" } },
  "neon": { name: "Neón cyberpunk", desc: "Rosa y cian con brillo", mode: "dark", v: {
    bg: "#0A0614", bar: "#120B22", line: "#3A2E55", text: "#EDE6FF", card: "#100A20", muted: "#B9AED6", ok: "#22E4FF",
    border: "#5A4A80", input: "#0A0614", soft: "#1C1233", track: "#241A3A", danger: "#FF6B8B", accent: "#FF3DCB", accentText: "#1A0614",
    shadow: "0 0 18px rgba(255,61,203,.25)", shadowBig: "0 0 40px rgba(255,61,203,.25)", font: SANS, headFont: SANS, r: 14,
    frame: "1px solid #3A2E55", caps: "uppercase", tracking: ".12em" } },
  "mosaico": { name: "Mosaico ámbar", desc: "Negro y ámbar, sin adornos", mode: "dark", v: {
    bg: "#000000", bar: "#111111", line: "#4A4030", text: "#E8DCC0", card: "#000000", muted: "#B8A98A", ok: "#7CD67C",
    border: "#4A4030", input: "#000000", soft: "#141109", track: "#2A2418", danger: "#FF7B5C", accent: "#FFB000", accentText: "#000000",
    shadow: "none", shadowBig: "none", font: MONO, headFont: MONO, r: 0, frame: "1px solid #4A4030" } },
  "nautico": { name: "Náutico", desc: "Azul marino, arena y dorado", mode: "dark", v: {
    bg: "#0B1F3A", bar: "#0F2747", line: "#24467A", text: "#F3E9D2", card: "#13305A", muted: "#C8BFA9", ok: "#7FD1B9",
    border: "#24467A", input: "#0B1F3A", soft: "#0F2747", track: "#0B1F3A", danger: "#FF9A8A", accent: "#E8D8B5", accentText: "#0B1F3A",
    shadow: "0 8px 24px rgba(0,0,0,.35)", shadowBig: "0 24px 60px rgba(0,0,0,.45)", font: SANS, headFont: SERIF, r: 10 } },
  "minimal": { name: "Minimal", desc: "Blanco y negro, recto", mode: "light", v: {
    bg: "#FFFFFF", bar: "#FFFFFF", line: "#000000", text: "#000000", card: "#FFFFFF", muted: "#555555", ok: "#000000",
    border: "#000000", input: "#FFFFFF", soft: "#F2F2F2", track: "#E5E5E5", danger: "#B00020", accent: "#000000", accentText: "#FFFFFF",
    shadow: "none", shadowBig: "none", font: SANS, headFont: SANS, r: 0, frame: "1px solid #000000", caps: "uppercase", tracking: ".08em" } },
  "retro95": { name: "Retro 95", desc: "Gris en relieve, como antes", mode: "light", v: {
    bg: "#008080", bar: "#C0C0C0", line: "#808080", text: "#000000", card: "#C0C0C0", muted: "#000000", ok: "#006400",
    border: "#808080", input: "#FFFFFF", soft: "#DFDFDF", track: "#FFFFFF", danger: "#800000", accent: "#000080", accentText: "#FFFFFF",
    shadow: "none", shadowBig: "none", font: RETRO, headFont: RETRO, r: 0, frame: "2px outset #DFDFDF" } },
  "dracula": { name: "Drácula", desc: "Oscuro con morado y rosa", mode: "dark", v: {
    bg: "#282A36", bar: "#21222C", line: "#44475A", text: "#F8F8F2", card: "#343746", muted: "#B6BCD6", ok: "#50FA7B",
    border: "#44475A", input: "#21222C", soft: "#21222C", track: "#21222C", danger: "#FF5555", accent: "#BD93F9", accentText: "#21222C",
    shadow: "none", shadowBig: "0 24px 60px rgba(0,0,0,.4)", font: SANS, headFont: SANS, r: 10 } },
  "nord": { name: "Nórdico", desc: "Azul hielo, tranquilo", mode: "dark", v: {
    bg: "#2E3440", bar: "#3B4252", line: "#4C566A", text: "#ECEFF4", card: "#3B4252", muted: "#C3CAD6", ok: "#A3BE8C",
    border: "#4C566A", input: "#2E3440", soft: "#434C5E", track: "#434C5E", danger: "#BF616A", accent: "#88C0D0", accentText: "#2E3440",
    shadow: "none", shadowBig: "0 24px 60px rgba(0,0,0,.35)", font: SANS, headFont: SANS, r: 8 } },
  "solarizado": { name: "Solarizado", desc: "Crema y letra de programador", mode: "light", v: {
    bg: "#EEE8D5", bar: "#FDF6E3", line: "#D9D1B8", text: "#073642", card: "#FDF6E3", muted: "#4F5F63", ok: "#5F7A00",
    border: "#D9D1B8", input: "#FDF6E3", soft: "#EEE8D5", track: "#E4DCC4", danger: "#B53A1E", accent: "#1B6AA5", accentText: "#FFFFFF",
    shadow: "none", shadowBig: "0 20px 50px rgba(7,54,66,.15)", font: MONO, headFont: MONO, r: 6 } },
  "synthwave": { name: "Synthwave", desc: "Noche ochentera", mode: "dark", v: {
    bg: "#160B2E", bar: "#1F1240", line: "#5B2A8C", text: "#FFE7F3", card: "#24124A", muted: "#CDB5E6", ok: "#3DE0FF",
    border: "#5B2A8C", input: "#160B2E", soft: "#1F1240", track: "#160B2E", danger: "#FF6B8B", accent: "#FF9E3D", accentText: "#160B2E",
    shadow: "0 0 22px rgba(255,46,136,.3)", shadowBig: "0 0 50px rgba(255,46,136,.3)", font: SANS, headFont: SANS, r: 4,
    caps: "uppercase", tracking: ".12em" } },
  "bosque": { name: "Bosque", desc: "Verdes y crema, suave", mode: "dark", v: {
    bg: "#1C2620", bar: "#243128", line: "#36493B", text: "#EDE6D6", card: "#26352B", muted: "#B9C2AE", ok: "#A3B18A",
    border: "#36493B", input: "#1C2620", soft: "#1C2620", track: "#1C2620", danger: "#F08A7B", accent: "#A3B18A", accentText: "#1C2620",
    shadow: "0 10px 30px rgba(0,0,0,.3)", shadowBig: "0 24px 60px rgba(0,0,0,.4)", font: SANS, headFont: BODY_SERIF, r: 16 } },
  "papel": { name: "Papel", desc: "Como un cuaderno", mode: "light", v: {
    bg: "#F3EEE3", bar: "#FBF8F1", line: "#E2D9C6", text: "#2B2A27", card: "#FFFDF8", muted: "#5E5A52", ok: "#3F6B3F",
    border: "#E2D9C6", input: "#FFFDF8", soft: "#F3EEE3", track: "#E8E0CF", danger: "#A63D1C", accent: "#A63D1C", accentText: "#FFFFFF",
    shadow: "0 2px 6px rgba(60,40,10,.06)", shadowBig: "0 20px 50px rgba(60,40,10,.15)", font: BODY_SERIF, headFont: SERIF, r: 8 } },
  "alto-contraste": { name: "Alto contraste", desc: "Máxima legibilidad", mode: "dark", v: {
    bg: "#000000", bar: "#000000", line: "#FFFFFF", text: "#FFFFFF", card: "#000000", muted: "#FFFFFF", ok: "#7CFF7C",
    border: "#FFFFFF", input: "#000000", soft: "#1A1A1A", track: "#333333", danger: "#FF8080", accent: "#FFE600", accentText: "#000000",
    shadow: "none", shadowBig: "none", font: SANS, headFont: SANS, r: 6, frame: "2px solid #FFFFFF" } },
};
const ACCENTS = [null, "#3B82F6", "#8B5CF6", "#EC4899", "#F97316", "#10B981", "#64748B"];
let ui = { theme: "timonel-oscuro", accent: null, font_size: 15 };

function themeOf(id) {
  if (id === "dark") return "timonel-oscuro";
  if (id === "light") return "timonel-claro";
  return THEMES[id] ? id : "timonel-oscuro";
}
function applyUI() {
  ui.theme = themeOf(ui.theme);
  const t = THEMES[ui.theme], v = t.v, root = document.documentElement, set = (k, val) => root.style.setProperty(k, val);
  root.dataset.theme = t.mode;
  const map = { bg: "--bg", bar: "--bar", line: "--line", text: "--text", card: "--card", muted: "--muted", ok: "--ok", border: "--border",
    input: "--input", soft: "--soft", track: "--track", danger: "--danger", shadow: "--shadow", shadowBig: "--shadow-big", font: "--font", headFont: "--head-font" };
  for (const [k, css] of Object.entries(map)) set(css, v[k]);
  set("--accent", ui.accent || v.accent);
  set("--accent-text", ui.accent ? "#FFFFFF" : v.accentText);
  const r = v.r;
  set("--r", r + "px"); set("--r-sm", Math.round(r * 0.7) + "px"); set("--r-lg", Math.round(r * 1.3) + "px");
  set("--r-xs", Math.min(4, r) + "px"); set("--r-pill", r === 0 ? "0px" : "99px");
  set("--frame", v.frame || "1px solid transparent"); set("--caps", v.caps || "none"); set("--tracking", v.tracking || "normal");
  set("--font-size", ui.font_size + "px");
  const dark = t.mode === "dark";
  $("#theme-toggle").textContent = dark ? "Modo claro" : "Modo oscuro";
  $("#theme-toggle").setAttribute("aria-pressed", String(dark));
  document.querySelectorAll(".theme-opt").forEach((b) => { const on = b.dataset.theme === ui.theme; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); });
  document.querySelectorAll("#swatches button").forEach((b) => b.classList.toggle("on", (b.dataset.color || null) === (ui.accent || null)));
  const fs = $("#font-size"); if (fs) fs.value = String(ui.font_size);
}
async function setUI(patch) {
  ui = { ...ui, ...patch }; applyUI();
  try { await api("/api/settings/ui", { method: "POST", body: JSON.stringify(patch) }); } catch (_) {}
}
// Botón de la barra: alterna entre el tema claro y el oscuro de Timonel
$("#theme-toggle").addEventListener("click", () =>
  setUI({ theme: THEMES[themeOf(ui.theme)].mode === "dark" ? "timonel-claro" : "timonel-oscuro" }));

(function buildThemeGrid() {
  const grid = $("#theme-grid");
  for (const [id, t] of Object.entries(THEMES)) {
    const b = document.createElement("button");
    b.type = "button"; b.className = "theme-opt"; b.dataset.theme = id; b.setAttribute("role", "listitem");
    const prev = document.createElement("span"); prev.className = "prev"; prev.setAttribute("aria-hidden", "true");
    prev.style.background = t.v.bg; prev.style.border = "1px solid " + t.v.line;
    const a = document.createElement("i"); a.style.cssText = `flex:1;background:${t.v.card};border:1px solid ${t.v.line}`;
    const c = document.createElement("i"); c.style.cssText = `width:28%;background:${t.v.accent}`;
    prev.append(a, c);
    const n = document.createElement("span"); n.className = "name"; n.textContent = t.name;
    const d = document.createElement("span"); d.className = "desc"; d.textContent = t.desc;
    b.append(prev, n, d);
    b.onclick = () => setUI({ theme: id });
    grid.append(b);
  }
})();
applyUI();

// ---------- reloj y red ----------
function tick() {
  $("#clock").textContent = new Date().toLocaleString("es-ES",
    { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}
tick(); setInterval(tick, 15000);

async function checkNet() {
  try {
    const { online } = await api("/api/online");
    $("#net-status").textContent = online ? "● Online" : "○ Sin conexión";
    $("#net-status").classList.toggle("on", online);
  } catch (_) { $("#net-status").textContent = "○ Sin conexión"; }
}
checkNet(); setInterval(checkNet, 30000);

// ---------- proveedores ----------
async function loadProviders() {
  providers = await api("/api/providers");
  renderProviders();
}

function renderProviders() {
  const grid = $("#provider-grid");
  grid.innerHTML = "";
  for (const p of providers) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "provider" + (p.id === editing ? " selected" : "");
    b.setAttribute("role", "listitem");
    const name = document.createElement("strong"); name.textContent = p.name;
    const st = document.createElement("span");
    st.className = "status" + (p.connected ? " on" : "");
    st.textContent = p.connected ? (p.needs_key ? `● ${p.masked}` : "● Activo") : (p.needs_key ? "Sin conectar" : "No iniciado");
    b.append(name, st);
    b.addEventListener("click", () => openConnect(p.id));
    grid.append(b);
  }
  // selector del chat
  const sel = $("#provider-select");
  const usable = providers.filter((p) => p.connected && (offline ? p.id === "ollama" : true));
  sel.innerHTML = "";
  if (!usable.length) {
    const o = document.createElement("option");
    o.textContent = offline ? "Ollama no está activo" : "Conecta una IA primero";
    o.value = ""; sel.append(o); current = null;
  } else {
    for (const p of usable) {
      const o = document.createElement("option");
      o.value = p.id; o.textContent = `${p.name} · ${p.model}`; sel.append(o);
    }
    if (!usable.some((p) => p.id === current)) current = usable[0].id;
    sel.value = current;
  }
  updateModelLabel();
}

function updateModelLabel() {
  const p = providers.find((x) => x.id === current);
  $("#model-label").textContent = p ? `${p.name} · ${p.model}` : "Sin proveedor";
}
$("#provider-select").addEventListener("change", (e) => { current = e.target.value || null; updateModelLabel(); });

function openConnect(id) {
  editing = id;
  const p = providers.find((x) => x.id === id);
  $("#connect-card").hidden = false;
  $("#connect-title").textContent = p.connected ? `${p.name} conectado` : `Conectar ${p.name}`;
  $("#key-block").hidden = !p.needs_key;
  $("#key-input").value = "";
  $("#key-input").placeholder = p.connected ? `Actual: ${p.masked} (pega otra para cambiarla)` : "Pega aquí tu clave";
  $("#model-input").value = p.model;
  $("#disconnect-btn").hidden = !(p.needs_key && p.connected);
  setHint(p.needs_key ? "La clave se guarda solo en este equipo, con permisos privados."
    : "Ollama funciona sin internet. Escribe el nombre de un modelo que tengas descargado.");
  renderProviders();
  (p.needs_key ? $("#key-input") : $("#model-input")).focus();
}

function setHint(text, error = false) {
  $("#connect-hint").textContent = text;
  $("#connect-hint").classList.toggle("error", error);
}

$("#connect-close").addEventListener("click", () => { $("#connect-card").hidden = true; editing = null; renderProviders(); });

$("#connect-card").addEventListener("submit", async (e) => {
  e.preventDefault();
  const p = providers.find((x) => x.id === editing);
  const key = $("#key-input").value.trim();
  const model = $("#model-input").value.trim();
  try {
    if (p.needs_key && key) await api("/api/key", { method: "POST", body: JSON.stringify({ provider: p.id, key }) });
    if (p.needs_key && !key && !p.connected) return setHint("Pega tu API key para conectar.", true);
    if (model) await api("/api/model", { method: "POST", body: JSON.stringify({ provider: p.id, model }) });
    await loadProviders();
    current = p.id; renderProviders();
    setHint("Guardado. Ya puedes chatear.");
    $("#key-input").value = "";
  } catch (err) { setHint(err.message, true); }
});

$("#disconnect-btn").addEventListener("click", async () => {
  if (!editing) return;
  await api(`/api/key/${editing}`, { method: "DELETE" });
  await loadProviders(); openConnect(editing);
  setHint("Clave borrada de este equipo.");
});

// ---------- online / offline ----------
function setMode(off) {
  offline = off;
  $("#mode-offline").classList.toggle("active", off);
  $("#mode-online").classList.toggle("active", !off);
  $("#mode-offline").setAttribute("aria-pressed", String(off));
  $("#mode-online").setAttribute("aria-pressed", String(!off));
  renderProviders();
}
$("#mode-online").addEventListener("click", () => setMode(false));
$("#mode-offline").addEventListener("click", () => setMode(true));

// ---------- chat ----------
function addMessage(role, text, meta) {
  const box = $("#messages");
  box.querySelector(".empty")?.remove();
  const div = document.createElement("div");
  div.className = `msg ${role}`;
  // bloques ``` como <pre>; el resto como texto (sin HTML)
  const parts = String(text).split(/```[a-zA-Z0-9_-]*\n?/);
  parts.forEach((part, i) => {
    if (i % 2 === 1) { const pre = document.createElement("pre"); pre.textContent = part.replace(/\n$/, ""); div.append(pre); }
    else if (part) div.append(document.createTextNode(part));
  });
  if (meta) { const m = document.createElement("span"); m.className = "meta"; m.textContent = meta; div.append(m); }
  box.append(div);
  box.scrollTop = box.scrollHeight;
  return div;
}

const CHANGES = new Set(["abrir_app", "escribir_archivo", "comando", "comando_admin"]);
const ACTION_NAMES = { info_sistema: "Ver el estado del sistema", listar: "Listar carpeta", leer_archivo: "Leer archivo",
  abrir_app: "Abrir aplicación", escribir_archivo: "Escribir archivo", comando: "Ejecutar comando",
  comando_admin: "Comando de administrador (sudo)" };
const MAX_STEPS = 8;
let perm = { level: 0 };
let steps = 0;

function parseAction(text) {
  const m = String(text).match(/```timonel-accion\s*\n?([\s\S]*?)```/);
  if (!m) return { text, action: null };
  let action = null;
  try { action = JSON.parse(m[1].trim()); } catch (_) {}
  return { text: String(text).replace(m[0], "").trim(), action };
}

function describe(a) {
  if (a.comando) return a.comando;
  if (a.tipo === "escribir_archivo") return `${a.ruta}\n---\n${String(a.contenido || "").slice(0, 600)}`;
  if (a.ruta) return a.ruta;
  if (a.app) return a.app;
  return a.tipo;
}

function actionCard(a, { auto = false, danger = false } = {}) {
  $("#messages").querySelector(".empty")?.remove();
  const card = document.createElement("div");
  card.className = "action-card" + (auto ? " auto" : "");
  const tag = document.createElement("span");
  tag.className = "tag" + (danger || a.tipo === "comando_admin" ? " warn" : "");
  tag.textContent = (danger ? "⚠ Acción peligrosa · " : "") + (ACTION_NAMES[a.tipo] || a.tipo) + (auto ? " · automática" : "");
  const pre = document.createElement("pre"); pre.textContent = describe(a);
  card.append(tag, pre);
  if (a.motivo) { const m = document.createElement("span"); m.className = "result"; m.textContent = "Motivo: " + a.motivo; card.append(m); }
  $("#messages").append(card);
  $("#messages").scrollTop = $("#messages").scrollHeight;
  return card;
}

function askApproval(card, a) {
  return new Promise((resolve) => {
    let pw = null;
    if (a.tipo === "comando_admin") {
      const lab = document.createElement("label"); lab.textContent = "Contraseña de sudo (si la pide; en la ISO live déjala vacía)";
      pw = document.createElement("input"); pw.type = "password"; pw.autocomplete = "off";
      const id = "pw-" + Date.now(); pw.id = id; lab.htmlFor = id;
      card.append(lab, pw);
    }
    const row = document.createElement("div"); row.className = "row";
    const yes = document.createElement("button"); yes.type = "button"; yes.className = "primary"; yes.textContent = "Aprobar";
    const no = document.createElement("button"); no.type = "button"; no.className = "ghost"; no.textContent = "Rechazar";
    row.append(yes, no); card.append(row);
    yes.focus();
    yes.onclick = () => { row.remove(); pw?.parentNode && (pw.previousSibling.remove(), pw.remove()); resolve({ approved: true, password: pw?.value || "" }); };
    no.onclick = () => { row.remove(); pw?.parentNode && (pw.previousSibling.remove(), pw.remove()); resolve({ approved: false }); };
  });
}

async function execAction(a) {
  const needsAsk = CHANGES.has(a.tipo) && perm.level < 3;
  let card = actionCard(a, { auto: !needsAsk });
  let decision = { approved: !needsAsk ? undefined : false };
  if (needsAsk) decision = await askApproval(card, a);
  let r = await api("/api/action", { method: "POST", body: JSON.stringify({ action: a, ...decision }) });
  if (r.needs_confirm) {
    card.remove();
    card = actionCard(a, { danger: true });
    decision = await askApproval(card, a);
    r = await api("/api/action", { method: "POST", body: JSON.stringify({ action: a, ...decision }) });
  }
  const res = document.createElement("span"); res.className = "result";
  res.textContent = r.ok ? "✓ Hecho" : (r.result || "No se hizo");
  card.append(res);
  return r.result || "";
}

async function askModel() {
  const p = providers.find((x) => x.id === current);
  const wait = addMessage("assistant thinking", "Pensando…");
  let r;
  try {
    r = await api("/api/chat", { method: "POST",
      body: JSON.stringify({ provider: current, model: p.model, messages: history }) });
  } finally { wait.remove(); }
  history.push({ role: "assistant", content: r.text });
  const { text, action } = parseAction(r.text);
  if (text) addMessage("assistant", text, `${p.name} · ${r.model} · ${r.secs} s`);
  if (!action) return;
  if (perm.level === 0) { addMessage("error", "La IA quería hacer algo en el sistema, pero el nivel es «Solo chat»."); return; }
  if (++steps > MAX_STEPS) { addMessage("error", `Parada de seguridad: más de ${MAX_STEPS} acciones seguidas. Escribe para continuar.`); return; }
  const result = await execAction(action);
  history.push({ role: "user", content: "[Resultado de la acción]\n" + result });
  await askModel();
}

async function send() {
  const ta = $("#prompt");
  const text = ta.value.trim();
  if (!text) return;
  if (!current) { addMessage("error", "Conecta primero una IA en el panel de la izquierda."); return; }
  ta.value = ""; autosize();
  history.push({ role: "user", content: text });
  addMessage("user", text);
  $("#send-btn").disabled = true;
  steps = 0;
  try { await askModel(); }
  catch (err) {
    if (history.length && history[history.length - 1].role === "user" && history[history.length - 1].content === text) history.pop();
    addMessage("error", err.message);
  } finally { $("#send-btn").disabled = false; ta.focus(); }
}

// ---------- permisos ----------
const PERM_HINTS = {
  0: "La IA solo conversa. No toca nada del equipo.",
  1: "Puede mirar archivos y el estado del sistema, sin cambiar nada.",
  2: "Puede abrir apps, escribir archivos y ejecutar comandos, pero te pregunta antes de cada acción.",
  3: "Control total: actúa sola, también con sudo. Solo te pregunta antes de algo catastrófico.",
};
function renderPerm() {
  $("#perm-select").value = String(perm.level);
  $("#perm-hint").textContent = PERM_HINTS[perm.level];
  $("#perm-select2").value = String(perm.level);
  $("#perm-hint2").textContent = PERM_HINTS[perm.level];
  $("#perm-card").classList.toggle("full", perm.level === 3);
}
async function setLevel(level, confirmFull = false) {
  const body = { level };
  if (level === 3) body.confirm = confirmFull ? "CONTROL TOTAL" : "";
  const r = await api("/api/permission", { method: "POST", body: JSON.stringify(body) });
  perm.level = r.level; renderPerm();
}
function askFullControl() {
  return new Promise((resolve) => {
    const d = $("#full-dialog");
    $("#full-yes").onclick = () => { d.close(); resolve(true); };
    $("#full-no").onclick = () => { d.close(); resolve(false); };
    d.oncancel = () => resolve(false);
    d.showModal();
  });
}
async function onPermChange(e) {
  const lvl = Number(e.target.value);
  try {
    if (lvl === 3) {
      if (await askFullControl()) await setLevel(3, true);
      else renderPerm();
    } else await setLevel(lvl);
  } catch (err) { addMessage("error", err.message); renderPerm(); }
}
$("#perm-select").addEventListener("change", onPermChange);
$("#perm-select2").addEventListener("change", onPermChange);
async function loadPerm() {
  const r = await api("/api/permission");
  perm.level = r.level; renderPerm();
  if (r.needs_session_confirm) {
    if (await askFullControl()) await setLevel(3, true);
    else await setLevel(2);
  }
}
async function openLog() {
  const list = $("#log-list"); list.innerHTML = "";
  const items = (await api("/api/actions-log")).reverse();
  if (!items.length) list.textContent = "Todavía no hay acciones.";
  for (const it of items) {
    const d = document.createElement("div");
    const what = it.accion ? `${it.accion.tipo}: ${describe(it.accion)}` : (it.nivel ? `Nivel → ${it.nivel}` : "");
    d.textContent = `${it.fecha} · ${it.evento}\n${what}${it.error ? "\nError: " + it.error : ""}`;
    list.append(d);
  }
  $("#log-dialog").showModal();
}
$("#log-btn").addEventListener("click", openLog);
document.querySelectorAll("[data-open-log]").forEach((b) => b.addEventListener("click", openLog));
$("#log-close").addEventListener("click", () => $("#log-dialog").close());

$("#chat-form").addEventListener("submit", (e) => { e.preventDefault(); send(); });
$("#prompt").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); }
});
function autosize() { const t = $("#prompt"); t.style.height = "auto"; t.style.height = Math.min(t.scrollHeight, 180) + "px"; }
$("#prompt").addEventListener("input", autosize);

$("#new-chat").addEventListener("click", () => {
  history = [];
  $("#messages").innerHTML = '<div class="empty"><h1>Nuevo chat</h1><p>Escribe lo que necesites.</p></div>';
});
document.querySelectorAll(".tile[data-template]").forEach((b) => b.addEventListener("click", () => {
  const ta = $("#prompt"); ta.value = b.dataset.template; ta.focus(); autosize();
}));

// ---------- sistema y Ollama ----------
async function refreshSystem() {
  try {
    const s = await api("/api/system");
    if (s.cpu != null) { $("#cpu-val").textContent = `${s.cpu}%`; $("#cpu-bar").style.width = `${s.cpu}%`; }
    if (s.ram) { $("#ram-val").textContent = `${s.ram.used_gb} / ${s.ram.total_gb} GB`; $("#ram-bar").style.width = `${s.ram.pct}%`; }
  } catch (_) {}
}
refreshSystem(); setInterval(refreshSystem, 3000);

async function refreshOllama() {
  const ul = $("#ollama-list");
  try {
    const o = await api("/api/ollama");
    ul.innerHTML = "";
    const li = (text, code) => {
      const el = document.createElement("li");
      const s = document.createElement("span"); s.textContent = text; el.append(s);
      if (code) { const c = document.createElement("code"); c.textContent = code; el.append(c); }
      ul.append(el);
    };
    if (!o.running) {
      li(o.installed ? "Ollama instalado pero parado." : "Ollama no está instalado.");
      li("Abre la terminal y ejecuta:", o.installed ? "ollama serve" : "timonel-instalar-ollama");
    } else if (!o.models.length) {
      li("Sin modelos. Prueba en la terminal:", "ollama pull llama3.2:3b");
    } else {
      o.models.forEach((m) => li(m.name, `${m.size_gb} GB`));
    }
  } catch (_) {}
}
refreshOllama(); setInterval(refreshOllama, 20000);

// ---------- dock ----------
document.querySelectorAll(".dock button").forEach((b) => b.addEventListener("click", async () => {
  const app = b.dataset.app;
  if (app === "assistant") { $("#prompt").focus(); return; }
  if (app === "settings") { openSettings(); return; }
  if (app === "poweroff" && !confirm("¿Apagar el equipo?")) return;
  try { await api("/api/launch", { method: "POST", body: JSON.stringify({ app }) }); }
  catch (err) { addMessage("error", err.message); }
}));

// ---------- Ajustes ----------
function row(label, value) {
  const d = document.createElement("div");
  const a = document.createElement("span"); a.textContent = label;
  const b = document.createElement("span"); b.className = "muted"; b.textContent = value ?? "–";
  d.append(a, b); return d;
}
function showSection(sec) {
  document.querySelectorAll(".settings-nav button").forEach((b) => b.classList.toggle("active", b.dataset.sec === sec));
  document.querySelectorAll(".settings-content section").forEach((x) => (x.hidden = x.dataset.sec !== sec));
  loadSection(sec);
}
async function loadSection(sec) {
  try {
    if (sec === "ia") {
      const list = $("#set-providers"); list.innerHTML = "";
      for (const p of providers) {
        const b = document.createElement("button"); b.type = "button";
        const a = document.createElement("span"); a.textContent = `${p.name} · ${p.model}`;
        const st = document.createElement("span"); st.className = "muted";
        st.textContent = p.connected ? (p.masked ? `Conectado ${p.masked}` : "Activo") : "Sin conectar";
        b.append(a, st);
        b.onclick = () => { closeSettings(); openConnect(p.id); };
        list.append(b);
      }
      renderPerm();
    }
    if (sec === "pantalla") {
      const box = $("#display-list"); box.innerHTML = "";
      const outs = await api("/api/display");
      if (!outs.length) { box.textContent = "No se detectan pantallas (¿estás fuera del entorno gráfico?)."; return; }
      for (const o of outs) {
        const d = document.createElement("div"); d.className = "setting";
        const l = document.createElement("div"); l.innerHTML = "<strong></strong><p class='hint'>Resolución</p>";
        l.querySelector("strong").textContent = o.name;
        const sel = document.createElement("select"); sel.setAttribute("aria-label", `Resolución de ${o.name}`);
        o.modes.forEach((m) => { const op = document.createElement("option"); op.value = op.textContent = m; sel.append(op); });
        sel.value = o.current || o.modes[0];
        sel.onchange = async () => {
          try { await api("/api/display", { method: "POST", body: JSON.stringify({ output: o.name, mode: sel.value }) }); }
          catch (err) { alert(err.message); }
        };
        d.append(l, sel); box.append(d);
      }
    }
    if (sec === "teclado" || sec === "hora") {
      const st = await api("/api/settings");
      const kb = $("#kb-select"); kb.innerHTML = "";
      Object.entries(st.keyboards).forEach(([k, v]) => { const o = document.createElement("option"); o.value = k; o.textContent = v; kb.append(o); });
      kb.value = st.keyboard;
      const tz = $("#tz-select"); tz.innerHTML = "";
      st.timezone.options.forEach((z) => { const o = document.createElement("option"); o.value = o.textContent = z; tz.append(o); });
      tz.value = st.timezone.current;
      $("#tz-current").textContent = "Actual: " + st.timezone.current;
    }
    if (sec === "red") {
      const n = await api("/api/net"); const box = $("#net-info"); box.innerHTML = "";
      box.append(row("Internet", n.online ? "Conectado" : "Sin conexión"), row("Dirección IP", n.ip || "–"));
      (n.connections.length ? n.connections : ["Ninguna"]).forEach((c) => box.append(row("Conexión activa", c.split(":").slice(0, 2).join(" · "))));
    }
    if (sec === "sistema" || sec === "acerca") {
      const i = await api("/api/sysinfo");
      const box = $("#sys-info"); box.innerHTML = "";
      box.append(row("Timonel OS", i.timonel), row("Base", i.base), row("Kernel", i.kernel), row("Procesador", `${i.cpu} (${i.cores} núcleos)`),
        row("Memoria", i.ram ? `${i.ram.used_gb} / ${i.ram.total_gb} GB` : "–"), row("Disco", `${i.disk.used_gb} / ${i.disk.total_gb} GB`),
        row("Usuario", i.user), row("Encendido", i.uptime));
      $("#install-row").hidden = !i.live;
      const ab = $("#about-info"); ab.innerHTML = "";
      ab.append(row("Versión", "Timonel OS " + i.timonel), row("Basado en", i.base), row("Equipo", i.host));
    }
  } catch (err) { console.error(err); }
}
function openSettings() { $("#settings").hidden = false; showSection(document.querySelector(".settings-nav .active")?.dataset.sec || "apariencia"); }
function closeSettings() { $("#settings").hidden = true; }
$("#settings-close").addEventListener("click", closeSettings);
$("#settings").addEventListener("click", (e) => { if (e.target.id === "settings") closeSettings(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("#settings").hidden) closeSettings(); });
document.querySelectorAll(".settings-nav button").forEach((b) => b.addEventListener("click", () => showSection(b.dataset.sec)));
ACCENTS.forEach((c) => {
  const b = document.createElement("button"); b.type = "button";
  if (c) { b.dataset.color = c; b.style.background = c; b.setAttribute("aria-label", "Color " + c); }
  else { b.className = "auto"; b.setAttribute("aria-label", "Color propio del tema"); }
  b.onclick = () => setUI({ accent: c }); $("#swatches").append(b);
});
applyUI();
$("#font-size").addEventListener("change", (e) => setUI({ font_size: Number(e.target.value) }));
$("#kb-select").addEventListener("change", async (e) => {
  try { await api("/api/keyboard", { method: "POST", body: JSON.stringify({ layout: e.target.value }) }); } catch (err) { alert(err.message); }
});
$("#tz-select").addEventListener("change", async (e) => {
  try { await api("/api/timezone", { method: "POST", body: JSON.stringify({ tz: e.target.value }) }); $("#tz-current").textContent = "Actual: " + e.target.value; tick(); }
  catch (err) { alert(err.message); }
});
document.querySelectorAll("[data-tool]").forEach((b) => b.addEventListener("click", async () => {
  if (b.dataset.tool === "installer" && !confirm("Se abrirá el instalador. Podrás elegir el disco y crear tu usuario. ¿Continuar?")) return;
  try { await api("/api/tool", { method: "POST", body: JSON.stringify({ tool: b.dataset.tool }) }); } catch (err) { alert(err.message); }
}));
document.querySelectorAll("[data-privacy]").forEach((b) => b.addEventListener("click", async () => {
  const what = b.dataset.privacy;
  if (!confirm(what === "keys" ? "¿Borrar todas las API keys de este equipo?" : "¿Borrar el registro de acciones?")) return;
  await api("/api/privacy", { method: "POST", body: JSON.stringify({ what }) });
  if (what === "keys") { await loadProviders(); }
  b.textContent = "Hecho";
}));
$("#clear-chat").addEventListener("click", () => { $("#new-chat").click(); $("#clear-chat").textContent = "Hecho"; });
document.querySelectorAll("[data-power]").forEach((b) => b.addEventListener("click", async () => {
  const app = b.dataset.power;
  if (!confirm(app === "poweroff" ? "¿Apagar el equipo?" : "¿Reiniciar el equipo?")) return;
  await api("/api/launch", { method: "POST", body: JSON.stringify({ app }) });
}));

api("/api/settings").then((st) => { ui = st.ui; applyUI(); }).catch(() => {});
async function launchInstaller() {
  try { await api("/api/tool", { method: "POST", body: JSON.stringify({ tool: "installer" }) }); }
  catch (err) { addMessage("error", "No se pudo abrir el instalador: " + err.message); }
}
api("/api/sysinfo").then((i) => {
  $("#live-banner").hidden = !i.live;
  if (i.live && !i.welcome_shown) {
    const d = $("#welcome-dialog");
    $("#welcome-try").onclick = () => d.close();
    $("#welcome-install").onclick = () => { d.close(); launchInstaller(); };
    d.showModal();
    $("#welcome-install").focus();
    api("/api/welcome-shown", { method: "POST", body: "{}" }).catch(() => {});
  }
}).catch(() => {});
loadPerm().catch(() => {});
loadProviders().catch((e) => addMessage("error", "No se pudo conectar con el servidor local: " + e.message));
