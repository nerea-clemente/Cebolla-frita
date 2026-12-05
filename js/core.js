// Núcleo compartido: conexión con Supabase, sincronización y utilidades.

export const PEOPLE = [
  { id: "andrea", name: "Andrea" }, { id: "cristina", name: "Cristina" },
  { id: "fatima", name: "Fátima" }, { id: "laura", name: "Laura" },
  { id: "nerea", name: "Nerea" }, { id: "elia", name: "Elia" }, { id: "anita", name: "Anita" },
];

export const ROUNDS = {
  awards:   { num: "01", title: "The 2026 Awards", icon: "trophy", tagline: "8 categorías. 7 nominadas. Voto secreto.", desc: "Ocho premios, voto anónimo. Sí, puedes votarte a ti misma." },
  forecast: { num: "02", title: "The 2027 Forecast", icon: "binoculars", tagline: "10 predicciones para el año que viene.", desc: "Diez predicciones para 2027. Las guardamos para comprobarlas en diciembre." },
  quiz:     { num: "03", title: "The WhatsApp Archives", icon: "chat", tagline: "25 preguntas. 1 punto cada una. Cero piedad.", desc: "Tres años de chat. ¿Cuánto os acordáis de verdad?" },
  wrapped:  { num: "04", title: "Friendship Wrapped 2026", icon: "bars", tagline: "Vuestro año, en datos.", desc: "Lo que dicen los números del grupo. Sin móviles: mirad la pantalla." },
  capsule:  { num: "05", title: "The 2027 Time Capsule", icon: "lock", tagline: "Hasta diciembre de 2027.", desc: "Un momento tranquilo. Escribe para tu yo del año que viene." },
  finale:   { num: "06", title: "The Grand Finale", icon: "star", tagline: "And the winners are…", desc: "Rankings, podio y los ocho premios del año." },
};

export const cfg = window.CF_CONFIG || {};
export const configured = !!(cfg.supabaseUrl && cfg.supabaseAnonKey);

export function makeClient(storageKey) {
  if (!configured) return null;
  return window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
    auth: { persistSession: true, autoRefreshToken: true, storageKey, detectSessionInUrl: false },
    realtime: { params: { eventsPerSecond: 10 } },
  });
}

const FRIENDLY = {
  BAD_INVITE: "Ese enlace de invitación no es válido. Pide el enlace o el QR a Nerea.",
  TAKEN: "Ese nombre ya está en uso en otro móvil. Si eres tú, pide a Nerea que lo libere.",
  ALREADY_PLAYING: "Ya has respondido con tu nombre actual, así que no puedes cambiarlo. Habla con Nerea.",
  NO_SESSION: "Tu sesión ya no está activa. Vuelve a elegir tu nombre.",
  ROUND_CLOSED: "Esta ronda no está abierta ahora mismo.",
  ALREADY_SUBMITTED: "Ya lo habías enviado. ¡Está guardado!",
  ALREADY_ANSWERED: "Ya habías respondido a esta pregunta.",
  QUESTION_CLOSED: "Esta pregunta ya está cerrada.",
  TIME_UP: "¡Se acabó el tiempo para esta pregunta!",
  PAUSED: "El juego está en pausa.",
  NOT_FOUND: "No hay ninguna cápsula con ese código. Revísalo con calma.",
};

export class CFError extends Error {
  constructor(code, msg) { super(msg); this.code = code; }
}

export async function rpc(client, fn, args = {}) {
  const { data, error } = await client.rpc(fn, args);
  if (error) {
    const raw = error.message || String(error);
    const code = Object.keys(FRIENDLY).find((k) => raw.includes(k));
    throw new CFError(code || "ERROR", code ? FRIENDLY[code] : raw);
  }
  return data;
}

// Suscripción robusta al estado del evento: Realtime + sondeo de respaldo.
// onChange se llama cuando cambia la versión (y al volver la conexión).
export function watchState(client, eventId, onChange, { pollMs = 4000 } = {}) {
  let lastVersion = null, stopped = false, timer = null, channel = null;
  const fire = (why) => { if (!stopped) onChange(why); };
  const poll = async () => {
    if (stopped) return;
    try {
      const { data, error } = await client.from("event_state").select("version").eq("event_id", eventId).maybeSingle();
      if (!error && data && data.version !== lastVersion) { lastVersion = data.version; fire("poll"); }
      setOnline(!error);
    } catch { setOnline(false); }
    timer = setTimeout(poll, document.hidden ? pollMs * 3 : pollMs);
  };
  channel = client.channel("state-" + eventId)
    .on("postgres_changes", { event: "*", schema: "public", table: "event_state", filter: `event_id=eq.${eventId}` },
      (p) => { if (p.new && p.new.version) lastVersion = p.new.version; fire("realtime"); })
    .subscribe((status) => { if (status === "SUBSCRIBED") fire("subscribed"); });
  poll();
  const vis = () => { if (!document.hidden) fire("visible"); };
  document.addEventListener("visibilitychange", vis);
  window.addEventListener("online", () => fire("online"));
  return () => { stopped = true; clearTimeout(timer); document.removeEventListener("visibilitychange", vis); client.removeChannel(channel); };
}

// Indicador de conexión
let onlineState = true;
export function setOnline(v) {
  if (v === onlineState) return;
  onlineState = v;
  document.body.classList.toggle("is-offline", !v);
}

// Evento activo: ?evento=test → modo prueba
export function eventIdFromUrl() {
  const p = new URLSearchParams(location.search);
  return p.get("evento") === "test" ? "test" : "live";
}

// ---------- utilidades DOM ----------
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
export function fmt(n) {
  if (n === null || n === undefined || n === "") return "—";
  const v = Number(n);
  if (!Number.isFinite(v)) return esc(n);
  const [i, d] = Math.abs(v).toFixed(Number.isInteger(v) ? 0 : 1).split(".");
  return (v < 0 ? "-" : "") + i.replace(/\B(?=(\d{3})+(?!\d))/g, ".") + (d ? "," + d : "");
}
export function nameOf(id, list = PEOPLE) {
  return (list.find((p) => p.id === id) || {}).name || id;
}
export function joinNames(names) {
  if (names.length <= 1) return names.join("");
  return names.slice(0, -1).join(", ") + " y " + names[names.length - 1];
}
export function toast(msg, kind = "") {
  let box = $("#toasts");
  if (!box) { box = document.createElement("div"); box.id = "toasts"; document.body.appendChild(box); }
  const t = document.createElement("div");
  t.className = "toast " + kind; t.textContent = msg;
  box.appendChild(t);
  setTimeout(() => t.classList.add("out"), 3800);
  setTimeout(() => t.remove(), 4400);
}
export function download(filename, text, type = "application/json") {
  const blob = new Blob([text], { type });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
export const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// ---------- ilustraciones (SVG planas, trazo a mano) ----------
export const ICONS = {
  onion: `<svg viewBox="0 0 100 100" class="ico-onion" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round">
    <path d="M50 24c-14 10-30 22-29 42 1 15 14 25 29 25s28-10 29-25c1-20-15-32-29-42z"/>
    <path d="M50 26c-9 14-12 40 0 64"/><path d="M50 26c9 14 12 40 0 64"/>
    <path d="M50 24V10"/><path d="M50 16c-4-6-9-8-13-8"/><path d="M50 13c3-5 7-7 11-7"/>
    <path d="M44 91l-3 6"/><path d="M50 91v7"/><path d="M56 91l3 6"/></svg>`,
  trophy: `<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 8h18v9a9 9 0 0 1-18 0z"/><path d="M15 11H9c0 6 3 9 7 9"/><path d="M33 11h6c0 6-3 9-7 9"/><path d="M24 26v8"/><path d="M17 40h14l-2-6H19z"/></svg>`,
  binoculars: `<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="13" cy="30" r="8"/><circle cx="35" cy="30" r="8"/><path d="M21 30h6"/><path d="M8 24l5-13h6l2 13"/><path d="M40 24l-5-13h-6l-2 13"/></svg>`,
  chat: `<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M24 9c10 0 18 6 18 14s-8 14-18 14c-2 0-4 0-6-1l-9 4 3-7c-4-3-6-6-6-10 0-8 8-14 18-14z"/></svg>`,
  bars: `<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 38V24"/><path d="M20 38V14"/><path d="M28 38V20"/><path d="M36 38V9"/></svg>`,
  grid: `<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><rect x="8" y="8" width="32" height="32"/><path d="M8 18.7h32M8 29.3h32M18.7 8v32M29.3 8v32"/></svg>`,
  lock: `<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="11" y="21" width="26" height="19" rx="2"/><path d="M16 21v-5a8 8 0 0 1 16 0v5"/><path d="M24 29v4"/></svg>`,
  star: `<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" aria-hidden="true"><path d="M24 6l5 12 13 1-10 8 3 13-11-7-11 7 3-13-10-8 13-1z"/></svg>`,
  asterisk: `<svg viewBox="0 0 40 40" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M20 4v32M6 12l28 16M6 28l28-16"/></svg>`,
  sparkle: `<svg viewBox="0 0 40 40" aria-hidden="true" fill="currentColor"><path d="M20 2c1.5 10 4 13 18 18-14 5-16.5 8-18 18-1.5-10-4-13-18-18 14-5 16.5-8 18-18z"/></svg>`,
  glasses: `<svg viewBox="0 0 120 100" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
    <path d="M22 20h30l-15 26z"/><path d="M37 46v34"/><path d="M27 82h20"/><path d="M27 26h20"/>
    <path d="M68 20h30L83 46z"/><path d="M83 46v34"/><path d="M73 82h20"/><circle cx="86" cy="28" r="3.5"/><path d="M86 28l9-14"/>
    <path d="M57 10l2-5M62 13l5-3M52 12l-4-4"/></svg>`,
  envelope: `<svg viewBox="0 0 160 120" aria-hidden="true" class="envelope-svg">
    <rect x="10" y="30" width="140" height="84" fill="#F3EBDD" stroke="#781E36" stroke-width="2.5"/>
    <path class="env-letter" d="M28 34h104v66H28z" fill="#fff" stroke="#781E36" stroke-width="1.5"/>
    <path d="M10 114l58-44M150 114l-58-44" stroke="#781E36" stroke-width="2.5" fill="none"/>
    <path class="env-flap" d="M10 30l70 52 70-52z" fill="#EADFCB" stroke="#781E36" stroke-width="2.5" stroke-linejoin="round"/>
    <circle class="env-seal" cx="80" cy="80" r="13" fill="#781E36"/>
    <path class="env-seal" d="M80 72c-4 3-7 6-6.5 10 .4 3 3 4.6 6.5 4.6s6.1-1.6 6.5-4.6c.5-4-2.5-7-6.5-10zM80 72v-4" fill="none" stroke="#F3EBDD" stroke-width="1.6" stroke-linecap="round"/></svg>`,
};

// Starburst (estrella de picos) en SVG
export function burstSVG(fill = "#85896B", spikes = 18, inner = 0.78) {
  const pts = [];
  for (let i = 0; i < spikes * 2; i++) {
    const r = i % 2 ? 50 * inner : 50, a = (Math.PI * i) / spikes - Math.PI / 2;
    pts.push(`${(50 + r * Math.cos(a)).toFixed(1)},${(50 + r * Math.sin(a)).toFixed(1)}`);
  }
  return `<svg viewBox="0 0 100 100" aria-hidden="true"><polygon points="${pts.join(" ")}" fill="${fill}"/></svg>`;
}
export const STAR4 = `<svg viewBox="0 0 40 40" aria-hidden="true" fill="currentColor"><path d="M20 0c1.8 12 6 16.5 20 20-14 3.5-18.2 8-20 20-1.8-12-6-16.5-20-20 14-3.5 18.2-8 20-20z"/></svg>`;

export function icon(name, cls = "") {
  return `<span class="ico ${cls}">${ICONS[name] || ""}</span>`;
}

export function brandMark(extra = "") {
  return `<div class="brand ${extra}">${icon("onion", "brand-onion")}<span class="display">Cebolla Frita</span></div>`;
}

// Confeti discreto (canvas), respetando reduced-motion.
export function confetti(durationMs = 2600) {
  if (reducedMotion()) return;
  const c = document.createElement("canvas");
  c.className = "confetti-canvas";
  document.body.appendChild(c);
  const ctx = c.getContext("2d");
  const W = (c.width = innerWidth * devicePixelRatio), H = (c.height = innerHeight * devicePixelRatio);
  const colors = ["#781E36", "#E8CF85", "#85896B", "#8EA7B0", "#F3EBDD", "#252421"];
  const parts = Array.from({ length: 140 }, () => ({
    x: Math.random() * W, y: -Math.random() * H * 0.5, w: 6 + Math.random() * 10, h: 3 + Math.random() * 6,
    vy: (2 + Math.random() * 4) * devicePixelRatio, vx: (Math.random() - 0.5) * 2 * devicePixelRatio,
    r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.2, col: colors[(Math.random() * colors.length) | 0],
  }));
  const t0 = performance.now();
  (function frame(t) {
    ctx.clearRect(0, 0, W, H);
    for (const p of parts) {
      p.x += p.vx; p.y += p.vy; p.r += p.vr;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillStyle = p.col;
      ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); ctx.restore();
    }
    if (t - t0 < durationMs) requestAnimationFrame(frame);
    else { c.style.opacity = 0; setTimeout(() => c.remove(), 600); }
  })(t0);
}

// Cuenta atrás compartida (usa la diferencia de reloj con el servidor).
export function timerRemaining(timer, serverOffsetMs) {
  if (!timer || typeof timer !== "object") return null;
  if (!timer.running) return Math.max(0, Number(timer.remaining) || 0);
  const ends = new Date(timer.ends_at).getTime();
  return Math.max(0, (ends - (Date.now() + serverOffsetMs)) / 1000);
}

export function quizTypeLabel(t) {
  return { who: "¿Quién dijo…?", history: "Historia del grupo", finish: "Termina la frase", context: "Adivina el contexto" }[t] || "Pregunta";
}
export const LETTERS = ["A", "B", "C", "D", "E", "F"];
