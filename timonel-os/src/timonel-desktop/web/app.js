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
let ui = { theme: "dark", accent: "#3B82F6", font_size: 15 };
const ACCENTS = ["#3B82F6", "#8B5CF6", "#EC4899", "#F97316", "#10B981", "#64748B"];

function applyUI() {
  const root = document.documentElement;
  root.dataset.theme = ui.theme;
  root.style.setProperty("--accent", ui.accent);
  root.style.setProperty("--font-size", ui.font_size + "px");
  const dark = ui.theme === "dark";
  $("#theme-toggle").textContent = dark ? "Modo claro" : "Modo oscuro";
  $("#theme-toggle").setAttribute("aria-pressed", String(dark));
  document.querySelectorAll("[data-theme-set]").forEach((b) => b.classList.toggle("active", b.dataset.themeSet === ui.theme));
  document.querySelectorAll("#swatches button").forEach((b) => b.classList.toggle("on", b.dataset.color === ui.accent));
  const fs = $("#font-size"); if (fs) fs.value = String(ui.font_size);
}
async function setUI(patch) {
  ui = { ...ui, ...patch }; applyUI();
  try { await api("/api/settings/ui", { method: "POST", body: JSON.stringify(patch) }); } catch (_) {}
}
$("#theme-toggle").addEventListener("click", () => setUI({ theme: ui.theme === "dark" ? "light" : "dark" }));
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
document.querySelectorAll("[data-theme-set]").forEach((b) => b.addEventListener("click", () => setUI({ theme: b.dataset.themeSet })));
ACCENTS.forEach((c) => {
  const b = document.createElement("button"); b.type = "button"; b.dataset.color = c; b.style.background = c;
  b.setAttribute("aria-label", "Color " + c); b.onclick = () => setUI({ accent: c }); $("#swatches").append(b);
});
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
