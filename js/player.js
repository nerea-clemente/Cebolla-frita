// MODO JUGADORA · móvil
import {
  makeClient, configured, rpc, watchState, eventIdFromUrl, $, $$, esc, icon, brandMark, ICONS, ROUNDS, burstSVG, STAR4,
  toast, download, confetti, timerRemaining, quizTypeLabel, LETTERS, joinNames, CFError, setOnline,
} from "./core.js";
import { newRecoveryCode, sealCapsule } from "./capsule-crypto.js";

const EV = eventIdFromUrl();
const LS = (k) => `cf-${EV}-${k}`;
const app = $("#app");
const client = makeClient("cf-player-auth-" + EV);

let view = null;          // última respuesta de player_view
let serverOffset = 0;     // ms (servidor - local)
let tab = "now";          // now | y2027
let busy = false;
let stepIdx = {};         // paso actual de cada votación
let reviewMode = {};      // pantalla de revisión
let quizPick = null;      // opción seleccionada antes de enviar
let lastRevealSeen = null;
let tick = null;
let lastQid = null;
let lastSig = null;

// ---------- invitación ----------
function readInvite() {
  const h = new URLSearchParams(location.hash.slice(1));
  const q = new URLSearchParams(location.search);
  const code = h.get("i") || q.get("i");
  if (code) {
    localStorage.setItem(LS("invite"), code.trim().toUpperCase());
    // quitamos el código de la barra de direcciones (por si alguien hace captura)
    const url = new URL(location.href); url.hash = ""; url.searchParams.delete("i");
    history.replaceState(null, "", url.toString());
  }
  return localStorage.getItem(LS("invite"));
}

// ---------- arranque ----------
async function boot() {
  if (!configured) {
    app.innerHTML = shell(`<div class="pad center"><h1 class="h-xl">Falta configurar</h1><p class="lead">La app todavía no está conectada a Supabase. Revisa <code>config.js</code>.</p></div>`);
    return;
  }
  const invite = readInvite();
  if (!invite) return renderNoInvite();

  const { data: { session } } = await client.auth.getSession();
  if (!session) {
    const { error } = await client.auth.signInAnonymously();
    if (error) {
      app.innerHTML = shell(`<div class="pad"><h1 class="h-xl">Ups</h1><p class="lead">No se ha podido iniciar la sesión: ${esc(error.message)}</p><button class="btn block" onclick="location.reload()">Reintentar</button></div>`);
      return;
    }
  }
  await refresh();
  watchState(client, EV, () => refresh());
}

async function refresh() {
  if (busy) { refresh.again = true; return; }
  busy = true;
  try {
    const t0 = Date.now();
    const v = await rpc(client, "player_view", { p_event: EV });
    serverOffset = new Date(v.now).getTime() - (t0 + Date.now()) / 2;
    const sig = JSON.stringify([v.me, v.state, v.content, v.mine]);
    view = v;
    setOnline(true);
    if (sig !== lastSig || refresh.force) { lastSig = sig; refresh.force = false; render(); }
  } catch (e) {
    if (e.code === "NO_SESSION") { view = null; lastSig = null; await renderPicker(); }
    else if (e.code === "BAD_INVITE") { renderNoInvite(true); }
    else { setOnline(false); if (!view) app.innerHTML = shell(`<div class="pad"><h1 class="h-xl">Conectando…</h1><p class="lead">Comprueba tu conexión. Reintentamos solas.</p></div>`); }
  } finally {
    busy = false;
    if (refresh.again) { refresh.again = false; refresh(); }
  }
}

// ---------- plantilla ----------
function shell(inner, { header = true, tone = "" } = {}) {
  const testBadge = EV === "test" ? `<div class="test-badge">MODO PRUEBA</div>` : "";
  const tabs = view && has2027() ? `
    <nav class="tabs">
      <button class="${tab === "now" ? "on" : ""}" data-tab="now">Ahora</button>
      <button class="${tab === "y2027" ? "on" : ""}" data-tab="y2027">Mi 2027</button>
    </nav>` : "";
  return `${testBadge}<div class="phone ${tone}">
    ${header ? `<header class="ph-head">${brandMark()}${view ? `<span class="me-chip">${esc(view.me.name)}</span>` : ""}</header>` : ""}
    <main class="ph-main">${inner}</main>
    ${tabs}
  </div><div class="offline-pill">Sin conexión · reintentando…</div>`;
}

function bindTabs() {
  $$("[data-tab]").forEach((b) => b.onclick = () => { tab = b.dataset.tab; render(); window.scrollTo(0, 0); });
}

function has2027() {
  const s = view.state;
  return s.rounds.forecast === "revealed" || view.mine.submitted.includes("capsule") || !!localStorage.getItem(LS("capsule-code"));
}

// Portada «Live Show»
function coverHTML() {
  return `<div class="cover rise">
    <span class="cover-onion">${ICONS.onion}</span>
    <div class="display cover-brand">Cebolla Frita</div>
    <h1 class="display cover-title">The Annual<br>Girls Forecast</h1>
    <span class="tape cover-year">2026/27</span>
    <span class="star4 s1">${STAR4}</span>
  </div><div class="checker cream"></div>`;
}

// ---------- sin invitación ----------
function renderNoInvite(bad = false) {
  app.innerHTML = shell(`
    ${coverHTML()}
    <div class="pad">
      <h2 class="kicker center rise">¡Bienvenida a Cebolla Frita!</h2>
      <p class="lead center rise d1">${bad ? "Ese código de invitación no funciona." : "Para entrar necesitas la invitación."} Escanea el QR de la pantalla o escribe el código que te dé Nerea.</p>
      <form id="inv" class="stack rise d2">
        <input class="input code-input" name="code" placeholder="Código de invitación" autocomplete="off" autocapitalize="characters" required>
        <button class="btn block">Entrar</button>
      </form>
    </div>`);
  $("#inv").onsubmit = (e) => {
    e.preventDefault();
    localStorage.setItem(LS("invite"), new FormData(e.target).get("code").trim().toUpperCase());
    location.reload();
  };
}

// ---------- elegir nombre ----------
async function renderPicker() {
  let lobby;
  try {
    lobby = await rpc(client, "event_lobby", { p_event: EV, p_code: localStorage.getItem(LS("invite")) });
  } catch (e) {
    if (e.code === "BAD_INVITE") return renderNoInvite(true);
    app.innerHTML = shell(`<div class="pad"><h1 class="h-xl">Conectando…</h1><p class="lead">${esc(e.message)}</p></div>`);
    setTimeout(refresh, 4000);
    return;
  }
  app.innerHTML = shell(`
    ${coverHTML()}
    <div class="pad picker">
      <p class="welcome-line rise d1">¡Bienvenida a Cebolla Frita!</p>
      <h2 class="kicker rise d1">¿Cuál es tu nombre?</h2>
      <div class="names">
        ${lobby.participants.map((p, i) => `
          <button class="name-btn rise d${Math.min(4, i)}" data-pid="${p.id}" ${p.taken ? "disabled" : ""}>
            <span class="n">0${i + 1}</span><span class="nm">${esc(p.name)}</span>
            ${p.taken ? `<span class="tag">en otro móvil</span>` : `<span class="arrow">→</span>`}
          </button>`).join("")}
      </div>
      <p class="fine">¿Tu nombre aparece «en otro móvil» y eres tú? Pide a Nerea que lo libere.</p>
    </div>`, { header: false });
  $$(".name-btn").forEach((b) => b.onclick = async () => {
    const name = b.querySelector(".nm").textContent;
    if (!confirm(`¿Eres ${name}?`)) return;
    b.disabled = true;
    try {
      await rpc(client, "join_event", { p_event: EV, p_code: localStorage.getItem(LS("invite")), p_pid: b.dataset.pid });
      await refresh();
    } catch (e) { toast(e.message, "error"); b.disabled = false; renderPicker(); }
  });
}

// ---------- render principal ----------
function render() {
  if (!view) return;
  clearInterval(tick); tick = null;
  if (tab === "y2027" && has2027()) return render2027();
  tab = "now";
  const s = view.state;
  const a = s.activity;
  if (s.paused) return paint(waitScreen("Estamos en una pausa", "Rellenad las copas. Seguimos enseguida.", "glasses"));
  switch (a) {
    case "awards": case "forecast": return renderVoteRound(a);
    case "quiz": return renderQuiz();
    case "wrapped": return paint(lookScreen("wrapped", "Mira la pantalla", "Friendship Wrapped 2026 se vive en grande. Deja el móvil un ratito."));
    case "capsule": return renderCapsule();
    case "finale": return paint(lookScreen("finale", "And the winners are…", "Ojos a la pantalla. Esto se pone serio."));
    default: return paint(lobbyScreen());
  }
}

function paint(html, opts) {
  app.innerHTML = shell(html, opts);
  bindTabs();
  $$("[data-action]").forEach((el) => el.onclick = actions[el.dataset.action]?.bind(null, el));
}

function nextRound() {
  const s = view.state;
  const k = (s.order || []).find((r) => ROUNDS[r] && s.rounds[r] === "pending");
  return k ? ROUNDS[k] : null;
}

function lobbyScreen() {
  const nx = nextRound();
  return `<div class="pad center lobby">
    <div class="illus rise">${ICONS.glasses}</div>
    <h1 class="h-xl rise d1">¡Estás dentro, ${esc(view.me.name)}!</h1>
    <p class="lead rise d2">Ponte cómoda. Esto está a punto de empezar.</p>
    ${nx ? `<div class="upnext rise d3"><span class="eyebrow">A continuación</span><div>${icon(nx.icon)}<b>${esc(nx.title)}</b></div></div>` : ""}
    <button class="linkbtn notme" data-action="notMe">¿No eres ${esc(view.me.name)}?</button>
  </div>`;
}

function waitScreen(title, text, ill = "glasses") {
  return `<div class="pad center"><div class="illus rise">${ICONS[ill] || icon(ill)}</div>
    <h1 class="h-xl rise d1">${esc(title)}</h1><p class="lead rise d2">${esc(text)}</p></div>`;
}

function lookScreen(round, title, text) {
  const r = ROUNDS[round];
  return `<div class="pad center look tone-${round}">
    <span class="eyebrow rise">${r.num} · ${esc(r.title)}</span>
    <div class="tv rise d1"><div class="tv-screen">${icon(r.icon)}</div><div class="tv-foot"></div></div>
    <h1 class="h-xl rise d2">${esc(title)}</h1><p class="lead rise d3">${esc(text)}</p></div>`;
}

function introHTML(round, note) {
  const r = ROUNDS[round];
  return `<div class="pad center intro">
    <span class="round-lbl rise">Round ${r.num}</span>
    <h1 class="display titlecard intro-title rise d1">${esc(r.title)}</h1>
    <span class="intro-ico rise d2">${icon(r.icon)}</span>
    <p class="lead rise d2">${esc(r.desc)}</p>
    <p class="fine rise d3">${esc(note)}</p>
    <span class="star4 s2">${STAR4}</span></div>`;
}

function roundHead(round, sub = "") {
  const r = ROUNDS[round];
  return `<div class="round-head">${icon(r.icon)}<span>${r.num}. ${esc(r.title)}</span></div>${sub}`;
}

// ---------- AWARDS / FORECAST ----------
function draftKey(round) { return LS("draft-" + round); }
function getDraft(round) { try { return JSON.parse(localStorage.getItem(draftKey(round))) || {}; } catch { return {}; } }
function setDraft(round, d) { localStorage.setItem(draftKey(round), JSON.stringify(d)); }

function renderVoteRound(round) {
  const s = view.state, status = s.rounds[round], r = ROUNDS[round];
  if (status === "pending") {
    return paint(introHTML(round, "Nerea abrirá la votación en un momento."), { tone: "curtain-bg" });
  }
  if (view.mine.submitted.includes(round)) {
    if (round === "forecast" && status === "revealed") return renderForecastSummaryNow();
    return paint(`<div class="pad center done">
      <div class="stamp rise">${icon("onion")}</div>
      <h1 class="h-xl rise d1">¡Votos<br>enviados!</h1>
      <p class="lead rise d2">${round === "awards" ? "Tus votos son secretos. Los resultados, en la Grand Finale (o cuando Nerea quiera)." : "Tus predicciones están guardadas hasta diciembre de 2027."}</p>
      <p class="fine rise d3">Espera a que las demás terminen.</p></div>`);
  }
  if (status !== "open") {
    if (round === "forecast" && status === "revealed") return renderForecastSummaryNow();
    return paint(waitScreen("Votación cerrada", "Esta votación ya se ha cerrado. Espera instrucciones de Nerea."));
  }
  const items = view.content[round] || [];
  const draft = getDraft(round);
  if (reviewMode[round]) return renderReview(round, items, draft);
  let i = stepIdx[round] ?? items.findIndex((it) => !(it.id in draft));
  if (i < 0) { reviewMode[round] = true; return renderReview(round, items, draft); }
  i = Math.min(i, items.length - 1);
  stepIdx[round] = i;
  const it = items[i];
  const label = round === "awards" ? "Premio" : "Predicción";
  const sel = draft[it.id];
  paint(`<div class="pad vote">
    ${roundHead(round, `<div class="step-row"><span>${label} ${i + 1} de ${items.length}</span></div>
      <div class="progress"><i style="width:${((i + 1) / items.length) * 100}%"></i></div>`)}
    <div class="vote-card ${round}">
      ${round === "awards" ? `<span class="award-num">${String(i + 1).padStart(2, "0")}</span>` : ""}
      <h2 class="h-lg">${esc(it.title)}</h2>
      ${it.description ? `<p class="desc">${esc(it.description)}</p>` : ""}
    </div>
    <div class="options" role="radiogroup" aria-label="${esc(it.title)}">
      ${view.participants.map((p) => `
        <button class="opt ${sel === p.id ? "on" : ""}" role="radio" aria-checked="${sel === p.id}" data-pick="${p.id}">
          <span class="radio"></span><span>${esc(p.name)}</span></button>`).join("")}
      <button class="opt abst ${sel === null ? "on" : ""}" role="radio" aria-checked="${sel === null}" data-pick="__none">
        <span class="radio"></span><span>Me abstengo</span></button>
    </div>
    <div class="nav-row">
      <button class="btn ghost" data-nav="-1" ${i === 0 ? "disabled" : ""}>Anterior</button>
      <button class="btn" data-nav="1" ${it.id in draft ? "" : "disabled"}>${i === items.length - 1 ? "Revisar" : "Siguiente"}</button>
    </div>
  </div>`);
  $$("[data-pick]").forEach((b) => b.onclick = () => {
    const d = getDraft(round); d[it.id] = b.dataset.pick === "__none" ? null : b.dataset.pick; setDraft(round, d);
    render();
  });
  $$("[data-nav]").forEach((b) => b.onclick = () => {
    const n = i + Number(b.dataset.nav);
    if (n >= items.length) reviewMode[round] = true; else stepIdx[round] = Math.max(0, n);
    render(); window.scrollTo(0, 0);
  });
}

function renderReview(round, items, draft) {
  const nm = (id) => id === null ? "Abstención" : (view.participants.find((p) => p.id === id) || {}).name || "—";
  const missing = items.filter((it) => !(it.id in draft));
  paint(`<div class="pad review">
    ${roundHead(round)}
    <h1 class="h-lg">Revisa tus votos</h1>
    <p class="fine">Toca cualquiera para cambiarlo. Cuando envíes, ya no se puede modificar.</p>
    <ol class="review-list">
      ${items.map((it, i) => `<li><button data-edit="${i}"><span class="t">${esc(it.title)}</span><b>${it.id in draft ? esc(nm(draft[it.id])) : "<em>Sin votar</em>"}</b></button></li>`).join("")}
    </ol>
    <button class="btn block" id="send" ${missing.length ? "disabled" : ""}>Enviar votos</button>
  </div>`);
  $$("[data-edit]").forEach((b) => b.onclick = () => { reviewMode[round] = false; stepIdx[round] = Number(b.dataset.edit); render(); window.scrollTo(0, 0); });
  $("#send").onclick = async (e) => {
    e.target.disabled = true; e.target.textContent = "Enviando…";
    try {
      await rpc(client, "submit_votes", { p_event: EV, p_round: round, p_votes: draft });
      localStorage.removeItem(draftKey(round));
      if (navigator.vibrate) navigator.vibrate(30);
      await refresh();
    } catch (err) {
      toast(err.message, "error");
      if (err.code === "ALREADY_SUBMITTED") { localStorage.removeItem(draftKey(round)); }
      await refresh();
    }
  };
}

// ---------- FORECAST (resultados en el móvil) ----------
let forecastCache = null;
async function loadForecast() {
  if (!forecastCache) forecastCache = await rpc(client, "forecast_summary", { p_event: EV });
  return forecastCache;
}
function forecastListHTML(fc) {
  return `<ol class="fc-list">${fc.items.map((it) => `
    <li><span class="q">${esc(it.title)}</span>
      <b>${it.winners.length ? esc(joinNames(it.winners.map((w) => fc.participants[w]))) : "Sin votos"}</b>
      ${it.tie ? `<span class="tag">empate</span>` : ""}</li>`).join("")}</ol>`;
}
function forecastText(fc) {
  return "CEBOLLA FRITA · THE 2027 FORECAST\nPredicciones colectivas para 2027 (a revisar en diciembre de 2027)\n\n" +
    fc.items.map((it, i) => `${i + 1}. ${it.title}\n   → ${it.winners.length ? joinNames(it.winners.map((w) => fc.participants[w])) : "Sin votos"}` +
      `${it.tie ? " (empate)" : ""}  ·  ${Object.entries(it.counts).map(([k, v]) => `${fc.participants[k]} ${v}`).join(", ")}`).join("\n\n") + "\n";
}
async function renderForecastSummaryNow() {
  paint(`<div class="pad">${roundHead("forecast")}<h1 class="h-lg">Las predicciones para 2027</h1><div id="fc">Cargando…</div></div>`);
  try {
    const fc = await loadForecast();
    $("#fc").innerHTML = forecastListHTML(fc) + `<button class="btn block" id="fcdl">Descargar predicciones</button>`;
    $("#fcdl").onclick = () => download("cebolla-frita-predicciones-2027.txt", forecastText(fc), "text/plain");
  } catch (e) { $("#fc").textContent = e.message; }
}

// ---------- QUIZ ----------
function renderQuiz() {
  const s = view.state, q = s.quiz || {};
  if (!q.qid || !q.question) {
    const r = ROUNDS.quiz;
    return paint(introHTML("quiz", "1 punto por acierto. Sin prisas: no hay bonus por velocidad."), { tone: "curtain-bg" });
  }
  if (q.qid !== lastQid) { quizPick = null; lastQid = q.qid; }
  const qq = q.question;
  const my = view.mine.quiz_answer;
  const head = roundHead("quiz", `<div class="step-row"><span>Pregunta ${q.idx + 1} de ${q.total}</span><span id="timer" class="timer"></span></div>
    <div class="progress"><i style="width:${((q.idx + 1) / q.total) * 100}%"></i></div>`);

  if (q.phase === "revealed" && q.reveal) {
    const rv = q.reveal;
    const ok = my === rv.answer;
    if (my !== null && my !== undefined && ok && lastRevealSeen !== q.qid) { confetti(1600); }
    lastRevealSeen = q.qid;
    return paint(`<div class="pad quiz-res">
      ${head}
      ${ok ? `<div class="burst verdict-burst">${burstSVG("#85896B", 20, .8)}<span class="serif">¡Correcto!</span></div>`
        : `<div class="verdict ${my === null || my === undefined ? "none" : "ko"} rise">${my === null || my === undefined ? "No has respondido" : "Esta vez no"}</div>`}
      <p class="q-prompt small">${esc(qq.prompt)}</p>
      <div class="answer-big rise d1"><span class="eyebrow">Respuesta correcta</span><b>${esc(rv.answer_text)}</b></div>
      ${ok ? `<div class="points rise d2">+1 punto</div>` : ""}
      ${rv.context ? `<p class="context rise d2">${esc(rv.context)}${rv.date ? ` <span>· ${esc(rv.date)}</span>` : ""}</p>` : ""}
      <p class="score-line rise d3">Llevas <b>${view.mine.quiz_score}</b> ${view.mine.quiz_score === 1 ? "punto" : "puntos"}</p>
    </div>`);
  }
  if (my !== null && my !== undefined) {
    return paint(`<div class="pad quiz-wait">${head}
      <p class="q-prompt small">${esc(qq.prompt)}</p>
      <div class="sent rise"><span class="eyebrow">Tu respuesta</span><b>${LETTERS[my]}. ${esc(qq.options[my])}</b></div>
      <h1 class="h-lg center rise d1">¡Enviada!</h1><p class="lead center rise d2">Espera a que Nerea revele la respuesta.</p></div>`);
  }
  const closed = q.phase !== "open" || s.paused;
  paint(`<div class="pad quiz-q">${head}
    <span class="qtype">${esc(quizTypeLabel(qq.type))}</span>
    <h2 class="q-prompt">${esc(qq.prompt)}</h2>
    <div class="options" role="radiogroup">
      ${qq.options.map((o, i) => `<button class="opt letter ${quizPick === i ? "on" : ""}" data-q="${i}" ${closed ? "disabled" : ""}>
        <span class="lt">${LETTERS[i]}</span><span>${esc(o)}</span></button>`).join("")}
    </div>
    ${closed ? `<p class="fine center">Respuestas cerradas.</p>` :
      `<button class="btn block" id="qsend" ${quizPick === null ? "disabled" : ""}>Enviar respuesta</button>`}
  </div>`);
  $$("[data-q]").forEach((b) => b.onclick = () => { quizPick = Number(b.dataset.q); render(); });
  const send = $("#qsend");
  if (send) send.onclick = async () => {
    send.disabled = true; send.textContent = "Enviando…";
    try {
      await rpc(client, "submit_quiz_answer", { p_event: EV, p_qid: q.qid, p_choice: quizPick });
      if (navigator.vibrate) navigator.vibrate(30);
    } catch (e) { toast(e.message, "error"); }
    quizPick = null;
    await refresh();
  };
  startTimer();
}

function startTimer() {
  const q = view.state.quiz;
  const el = $("#timer");
  if (!el || !q.timer) return;
  const upd = () => {
    const r = timerRemaining(q.timer, serverOffset);
    el.textContent = r === null ? "" : `${Math.ceil(r)} s`;
    el.classList.toggle("low", r !== null && r <= 5);
    if (r === 0) { el.textContent = "¡Tiempo!"; }
  };
  upd(); tick = setInterval(upd, 250);
}

// ---------- CÁPSULA ----------
function capDraft() { try { return JSON.parse(localStorage.getItem(LS("capsule-draft"))) || {}; } catch { return {}; } }

function renderCapsule() {
  const s = view.state, status = s.rounds.capsule, r = ROUNDS.capsule;
  if (view.mine.submitted.includes("capsule")) return paint(capsuleDoneHTML(false));
  if (status !== "open") {
    return paint(introHTML("capsule", status === "pending" ? "Un momento tranquilo. Nerea la abrirá enseguida." : "La cápsula está cerrada ahora mismo."), { tone: "curtain-bg" });
  }
  const qs = view.content.capsule || [];
  const d = capDraft();
  const friends = view.participants.filter((p) => p.id !== view.me.id);
  paint(`<div class="pad capsule">
    ${roundHead("capsule")}
    <h1 class="h-lg">Un mensaje para nuestro yo del futuro</h1>
    <p class="fine">Todo es opcional: salta lo que no te apetezca. Se cifra en tu móvil antes de enviarse. Nadie podrá leerlo, ni siquiera Nerea, hasta diciembre de 2027.</p>
    <form id="capf" class="cap-form">
      ${qs.map((q, i) => q.per_friend ? `
        <fieldset class="cap-q"><legend><span class="n">${i + 1}</span>${esc(q.q)}</legend>
          ${friends.map((f) => `<label class="sub">${esc(f.name)}<textarea class="input" rows="2" name="${q.id}.${f.id}" maxlength="1500">${esc(d[q.id + "." + f.id] || "")}</textarea></label>`).join("")}
        </fieldset>` : `
        <label class="cap-q"><span class="legend"><span class="n">${i + 1}</span>${esc(q.q)}</span>
          <textarea class="input" rows="3" name="${q.id}" maxlength="3000" placeholder="Querida yo del futuro…">${esc(d[q.id] || "")}</textarea></label>`).join("")}
      <button class="btn block" type="submit">${icon("lock")} Guardar en la cápsula</button>
    </form>
  </div>`);
  const f = $("#capf");
  f.oninput = () => localStorage.setItem(LS("capsule-draft"), JSON.stringify(Object.fromEntries(new FormData(f))));
  f.onsubmit = async (e) => {
    e.preventDefault();
    const btn = f.querySelector("button[type=submit]");
    const raw = Object.fromEntries(new FormData(f));
    const answers = qs.map((q) => q.per_friend
      ? { id: q.id, q: q.q, per_friend: Object.fromEntries(friends.map((fr) => [fr.name, (raw[q.id + "." + fr.id] || "").trim()]).filter(([, v]) => v)) }
      : { id: q.id, q: q.q, a: (raw[q.id] || "").trim() });
    if (!confirm("¿Cerramos la cápsula? Después no se puede editar.\n\nTe daremos un código de recuperación: guárdalo, sin él no se puede abrir.")) return;
    btn.disabled = true; btn.textContent = "Cifrando…";
    try {
      const code = newRecoveryCode();
      const sealed = await sealCapsule(code, { app: "cebolla-frita", name: view.me.name, created_at: new Date().toISOString(), answers });
      await rpc(client, "submit_capsule", { p_event: EV, p_lookup: sealed.lookup, p_cipher: sealed.ciphertext, p_iv: sealed.iv, p_salt: sealed.salt });
      const backup = { app: "cebolla-frita-capsula", version: 1, name: view.me.name, event: EV, created_at: new Date().toISOString(), unlock: "2027-12-01", ...sealed };
      localStorage.setItem(LS("capsule-code"), code);
      localStorage.setItem(LS("capsule-backup"), JSON.stringify(backup));
      localStorage.removeItem(LS("capsule-draft"));
      await refresh();
      paint(capsuleDoneHTML(true));
    } catch (err) {
      toast(err.message || "No se ha podido guardar", "error");
      btn.disabled = false; btn.innerHTML = `${icon("lock")} Guardar en la cápsula`;
      if (err.code === "ALREADY_SUBMITTED") refresh();
    }
  };
}

function capsuleDoneHTML(animate) {
  const code = localStorage.getItem(LS("capsule-code"));
  return `<div class="pad center capsule-done">
    <div class="envelope ${animate ? "closing" : "closed"}">${ICONS.envelope}</div>
    <h1 class="h-xl rise d2">Hasta diciembre de 2027.</h1>
    <p class="lead rise d3">Tu cápsula del tiempo está guardada.</p>
    ${code ? `<div class="code-box rise d4">
        <span class="eyebrow">Tu código de recuperación</span>
        <code>${esc(code)}</code>
        <p class="fine">Guárdalo (captura, notas, donde quieras). Sin este código nadie puede abrir tu cápsula, tampoco tú.</p>
        <div class="nav-row">
          <button class="btn ghost small" data-action="copyCode">Copiar código</button>
          <button class="btn ghost small" data-action="dlBackup">Descargar copia cifrada</button>
        </div>
      </div>` : `<p class="fine">Esta cápsula se guardó desde otro móvil: usa el código que apuntaste entonces.</p>`}
    <a class="linkbtn" href="capsula.html">¿Cómo se abre en diciembre de 2027?</a>
  </div>`;
}

// ---------- MI 2027 ----------
async function render2027() {
  const s = view.state;
  let html = `<div class="pad y2027"><span class="eyebrow">Cebolla Frita</span><h1 class="h-xl">Mi 2027</h1></div>`;
  if (s.rounds.forecast === "revealed") html += `<div class="pad">${roundHead("forecast")}<h2 class="h-lg">Las predicciones</h2><div id="fc">Cargando…</div></div>`;
  if (view.mine.submitted.includes("capsule") || localStorage.getItem(LS("capsule-code"))) html += capsuleDoneHTML(false);
  paint(html);
  if (s.rounds.forecast === "revealed") {
    try {
      const fc = await loadForecast();
      $("#fc").innerHTML = forecastListHTML(fc) + `<button class="btn ghost block" id="fcdl">Descargar predicciones</button>`;
      $("#fcdl").onclick = () => download("cebolla-frita-predicciones-2027.txt", forecastText(fc), "text/plain");
    } catch (e) { $("#fc").textContent = e.message; }
  }
}

// ---------- acciones ----------
const actions = {
  async notMe() {
    if (!confirm("¿Quieres elegir otro nombre? (Solo es posible si aún no has respondido nada)")) return;
    try { await rpc(client, "leave_event", { p_event: EV }); view = null; await renderPicker(); }
    catch (e) { toast(e.message, "error"); }
  },
  copyCode() {
    const code = localStorage.getItem(LS("capsule-code"));
    navigator.clipboard?.writeText(code).then(() => toast("Código copiado", "ok"), () => toast(code));
  },
  dlBackup() {
    const b = localStorage.getItem(LS("capsule-backup"));
    if (b) download(`cebolla-frita-capsula-${(view?.me?.name || "yo").toLowerCase()}.json`, b);
  },
};

boot().catch((e) => {
  console.error(e);
  app.innerHTML = `<div class="phone"><main class="ph-main"><div class="pad"><h1 class="h-xl">Ups</h1><p class="lead">${esc(e.message || e)}</p><button class="btn block" onclick="location.reload()">Reintentar</button></div></main></div>`;
});
