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

// ---------- tema ----------
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  const dark = theme === "dark";
  $("#theme-toggle").textContent = dark ? "Modo claro" : "Modo oscuro";
  $("#theme-toggle").setAttribute("aria-pressed", String(dark));
  try { localStorage.setItem("timonel-theme", theme); } catch (_) {}
}
$("#theme-toggle").addEventListener("click", () =>
  applyTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark"));
try { applyTheme(localStorage.getItem("timonel-theme") || "dark"); } catch (_) { applyTheme("dark"); }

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

async function send() {
  const ta = $("#prompt");
  const text = ta.value.trim();
  if (!text) return;
  if (!current) { addMessage("error", "Conecta primero una IA en el panel de la izquierda."); return; }
  ta.value = ""; autosize();
  history.push({ role: "user", content: text });
  addMessage("user", text);
  const wait = addMessage("assistant thinking", "Pensando…");
  $("#send-btn").disabled = true;
  try {
    const p = providers.find((x) => x.id === current);
    const r = await api("/api/chat", { method: "POST",
      body: JSON.stringify({ provider: current, model: p.model, messages: history }) });
    wait.remove();
    history.push({ role: "assistant", content: r.text });
    addMessage("assistant", r.text || "(respuesta vacía)", `${p.name} · ${r.model} · ${r.secs} s`);
  } catch (err) {
    wait.remove();
    history.pop();
    addMessage("error", err.message);
  } finally { $("#send-btn").disabled = false; ta.focus(); }
}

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
  if (app === "poweroff" && !confirm("¿Apagar el equipo?")) return;
  try { await api("/api/launch", { method: "POST", body: JSON.stringify({ app }) }); }
  catch (err) { addMessage("error", err.message); }
}));

loadProviders().catch((e) => addMessage("error", "No se pudo conectar con el servidor local: " + e.message));
