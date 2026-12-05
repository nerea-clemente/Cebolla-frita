// PANEL DE ANFITRIONA · escritorio
import {
  makeClient, configured, rpc, watchState, $, $$, esc, fmt, icon, ROUNDS, toast, download,
  joinNames, timerRemaining, quizTypeLabel, LETTERS, setOnline, STAR4,
} from "./core.js";
import { wrappedSlides } from "./wrapped.js";

const client = makeClient("cf-host-auth");
const app = $("#app");
let EV = localStorage.getItem("cf-host-ev") === "test" ? "test" : "live";
let ov = null, serverOffset = 0, section = localStorage.getItem("cf-host-section") || "live";
let sel = localStorage.getItem("cf-host-sel") || "awards";
if (!ROUNDS[sel]) sel = "awards";
let results = {}, showResults = {}, quizScores = null, quizBank = null, finaleSteps = null;
let stopWatch = null, busy = false, tick = null, pollT = null;

// ---------- utilidades ----------
const S = () => ov.state;
const people = () => ov.participants;
const nm = (id) => (people().find((p) => p.id === id) || {}).name || id;
async function call(fn, args, okMsg) {
  try { const r = await rpc(client, fn, args); if (okMsg) toast(okMsg, "ok"); await refresh(); return r; }
  catch (e) { toast(e.message, "error"); throw e; }
}
const setState = (patch, msg) => call("host_set_state", { p_event: EV, p_patch: patch }, msg);
const setRound = (r, status, extra = {}) => setState({ rounds: { ...S().rounds, [r]: status }, ...extra });
const STATUS = { pending: "Sin empezar", open: "En curso", closed: "Cerrada", revealed: "Revelada" };

// ---------- login ----------
async function boot() {
  if (!configured) {
    app.innerHTML = `<div class="login"><h1 class="display">Falta configurar</h1><p>Rellena <code>config.js</code> con la URL y la anon key de Supabase (ver docs/INSTRUCCIONES.md).</p></div>`;
    return;
  }
  const { data: { session } } = await client.auth.getSession();
  if (!session || session.user.is_anonymous) return renderLogin();
  const who = await rpc(client, "host_whoami").catch(() => ({ host: false }));
  if (!who.host) return renderLogin("Esta cuenta no está registrada como anfitriona. Revisa el paso «Crear la cuenta de anfitriona» en las instrucciones.");
  start();
}

function renderLogin(msg = "") {
  app.innerHTML = `<div class="login curtain">
    <form id="lf" class="login-card">
      <span class="login-onion">${icon("onion")}</span>
      <h1 class="display">Cebolla Frita</h1><p class="sub">Panel de anfitriona</p>
      ${msg ? `<p class="err">${esc(msg)}</p>` : ""}
      <label>Email<input class="input" name="email" type="email" autocomplete="username" required></label>
      <label>Contraseña<input class="input" name="password" type="password" autocomplete="current-password" required></label>
      <button class="btn block">Entrar</button>
    </form></div>`;
  $("#lf").onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const { error } = await client.auth.signInWithPassword({ email: f.get("email"), password: f.get("password") });
    if (error) return toast("No se ha podido entrar: " + error.message, "error");
    boot();
  };
}

function start() {
  if (stopWatch) stopWatch();
  ov = null; results = {}; quizScores = null; finaleSteps = null; quizBank = null;
  refresh();
  stopWatch = watchState(client, EV, () => refresh(), { pollMs: 3000 });
  clearInterval(pollT); pollT = setInterval(() => refresh(), 10000); // presencia
}

async function refresh() {
  if (busy) { refresh.again = true; return; }
  busy = true;
  try {
    const t0 = Date.now();
    const prev = ov && ov.state.rounds;
    ov = await rpc(client, "host_overview", { p_event: EV });
    if (prev) for (const r of ["awards", "forecast"]) {
      const now = ov.state.rounds[r];
      if (now !== prev[r] && (now === "open" || now === "pending")) { delete results[r]; finaleSteps = null; }
    }
    serverOffset = new Date(ov.now).getTime() - (t0 + Date.now()) / 2;
    setOnline(true);
    render();
  } catch (e) {
    setOnline(false);
    if (!ov) app.innerHTML = `<div class="login"><p>${esc(e.message)}</p></div>`;
  } finally {
    busy = false;
    if (refresh.again) { refresh.again = false; refresh(); }
  }
}

// ---------- estructura ----------
function render() {
  // no repintar mientras se escribe en un formulario de contenido
  const ae = document.activeElement;
  if (ae && ae.closest && ae.closest("[data-keep]") && ["TEXTAREA", "INPUT", "SELECT"].includes(ae.tagName)) { renderTopOnly(); return; }
  const scrollY = $(".main") ? $(".main").scrollTop : 0;
  clearInterval(tick); tick = null;
  const s = S();
  const online = people().filter((p) => p.online).length;
  app.innerHTML = `
    ${EV === "test" ? `<div class="test-banner">MODO PRUEBA · los datos de aquí no se mezclan con el evento real</div>` : ""}
    <header class="topbar">
      <div class="tb-brand">${icon("onion")}<span class="display">Cebolla Frita</span><span class="yr">2026/27</span></div>
      <div class="tb-right">
        <span class="tb-label">${icon("bars")} Panel de anfitriona</span>
        <div class="seg" role="group" aria-label="Evento">
          <button class="${EV === "live" ? "on" : ""}" data-ev="live">Evento real</button>
          <button class="${EV === "test" ? "on" : ""}" data-ev="test">Prueba</button>
        </div>
        <a class="btn small ghost" href="screen.html${EV === "test" ? "?evento=test" : ""}" target="_blank" rel="noopener">Abrir presentación ↗</a>
        <span class="live-pill ${s.paused ? "paused" : ""}" id="livepill">${s.paused ? "En pausa" : "Live"}</span>
        <button class="linkbtn" id="logout">Salir</button>
      </div>
    </header>
    <div class="layout">
      <nav class="side">
        ${[["live", "Evento en directo", "chat"], ["people", `Participantes (${online}/${people().length})`, "star"], ["results", "Resultados", "bars"],
           ["content", "Contenido", "grid"], ["invite", "Invitación y QR", "onion"], ["settings", "Ajustes", "lock"]]
          .map(([k, t, i]) => `<button class="${section === k ? "on" : ""}" data-sec="${k}">${icon(i)}<span>${t}</span></button>`).join("")}
        <div class="side-foot"><span class="star4">${STAR4}</span><p>La web acompaña.<br>Tú diriges el show.</p></div>
      </nav>
      <main class="main">${SECTIONS[section]()}</main>
    </div>
    <div class="offline-pill">Sin conexión · reintentando…</div>`;
  $(".main").scrollTop = scrollY;
  bindCommon();
  BIND[section]?.();
}

function renderTopOnly() {
  const pill = $("#livepill"); if (pill) { pill.textContent = S().paused ? "En pausa" : "Live"; pill.classList.toggle("paused", !!S().paused); }
}

function bindCommon() {
  $$("[data-sec]").forEach((b) => b.onclick = () => { section = b.dataset.sec; localStorage.setItem("cf-host-section", section); render(); });
  $$("[data-ev]").forEach((b) => b.onclick = () => {
    if (b.dataset.ev === EV) return;
    EV = b.dataset.ev; localStorage.setItem("cf-host-ev", EV); start();
  });
  $("#logout").onclick = async () => { await client.auth.signOut(); location.reload(); };
  $$("[data-do]").forEach((b) => b.onclick = async () => {
    const fn = DO[b.dataset.do];
    if (!fn) return;
    b.disabled = true;
    try { await fn(b.dataset.arg, b); } catch (e) { console.error(e); } finally { b.disabled = false; }
  });
}

// ---------- estado de participantes ----------
function pStatus(p, round) {
  if (round && p.submitted.includes(round)) return ["done", "Completado"];
  if (round === "quiz" && p.quiz_answered) return ["done", "Respondida"];
  if (!p.joined) return ["absent", p.remote ? "A distancia · sin conectar" : "Sin conectar"];
  if (!p.online) return ["away", "Desconectada"];
  return ["live", round ? "Respondiendo…" : "Conectada"];
}
function chips() {
  return `<div class="chips">${people().map((p) => {
    const [k] = pStatus(p);
    return `<span class="chip ${k} ${p.active ? "" : "inactive"}" title="${esc(p.name)} · ${p.active ? "juega" : "no juega activamente"}">${esc(p.name[0])}<i></i></span>`;
  }).join("")}</div>`;
}

const SCREEN_LABEL = {
  welcome: "Bienvenida + QR", break: "Pausa / descanso", intro: "Intro de ronda", progress: "Progreso de votación",
  quiz_question: "Pregunta del quiz", quiz_reveal: "Respuesta del quiz", ranking: "Ranking", podium: "Podio",
  finale_intro: "And the winners are…", award_title: "Categoría de premio", award_winner: "Ganadora de premio",
  forecast_item: "Predicción", forecast_summary: "Resumen de predicciones", wrapped: "Wrapped", closing: "Cierre",
};

// ---------- SECCIÓN: EN DIRECTO ----------
const SECTIONS = {};
const BIND = {};

SECTIONS.live = () => {
  const s = S();
  const h = new Date().getHours();
  const greet = h < 6 || h >= 20 ? "¡Buenas noches!" : h < 14 ? "¡Buenos días!" : "¡Buenas tardes!";
  const order = (s.order || Object.keys(ROUNDS)).filter((r) => ROUNDS[r]);
  return `
  <section class="hero">
    <div>
      <h1 class="display">${greet}</h1>
      <p class="muted">Tú controlas el ritmo: abres rondas, cierras votaciones y revelas resultados. Nada avanza solo.</p>
    </div>
    <div class="hero-box">
      <div class="hb-row"><b>Participantes</b><span>${people().filter((p) => p.online).length} / ${people().length} conectadas</span></div>
      ${chips()}
    </div>
  </section>
  <section class="nowbar">
    <div><span class="eyebrow">En pantalla ahora</span><b>${esc(SCREEN_LABEL[s.screen?.type] || s.screen?.type || "—")}${s.screen?.round ? " · " + esc(ROUNDS[s.screen.round]?.title || "") : ""}</b></div>
    <div class="nb-actions">
      <button class="btn small ghost" data-do="screen" data-arg="welcome">Bienvenida + QR</button>
      <button class="btn small ghost" data-do="screen" data-arg="break">Descanso</button>
      <button class="btn small ${s.paused ? "olive" : "ink"}" data-do="pause">${s.paused ? "▶ Reanudar" : "❚❚ Pausar todo"}</button>
    </div>
  </section>
  <div class="live-grid">
    <ol class="rounds">
      ${order.map((r, i) => {
        const R = ROUNDS[r], st = s.rounds[r] || "pending";
        return `<li class="round-row ${sel === r ? "sel" : ""} ${s.activity === r ? "active" : ""}" data-sel="${r}">
          <span class="ri">${icon(R.icon)}</span>
          <span class="rt"><b>${R.num}. ${esc(R.title)}</b><small>${roundSub(r)}</small></span>
          <span class="badge ${st}">${s.activity === r ? "ACTIVA" : STATUS[st]}</span>
          <span class="reorder"><button title="Subir" data-move="${i}:-1" ${i === 0 ? "disabled" : ""}>↑</button><button title="Bajar" data-move="${i}:1" ${i === order.length - 1 ? "disabled" : ""}>↓</button></span>
        </li>`;
      }).join("")}
    </ol>
    <section class="panel">${PANELS[sel] ? PANELS[sel]() : ""}</section>
  </div>`;
};

function roundSub(r) {
  const c = ov.content;
  return {
    awards: `${(c.awards || []).length} categorías · voto anónimo`, forecast: `${(c.forecast || []).length} predicciones`,
    quiz: `${ov.quiz_meta.ready} preguntas listas de ${ov.quiz_meta.total}`, wrapped: `${wrappedSlides(c.wrapped).length} diapositivas`,
    capsule: `${(c.capsule || []).length} preguntas · privada`,
    finale: "Ranking, podio y premios",
  }[r];
}

BIND.live = () => {
  $$("[data-sel]").forEach((li) => li.onclick = (e) => {
    if (e.target.closest("[data-move]")) return;
    sel = li.dataset.sel; localStorage.setItem("cf-host-sel", sel); render();
  });
  $$("[data-move]").forEach((b) => b.onclick = (e) => {
    e.stopPropagation();
    const [i, d] = b.dataset.move.split(":").map(Number);
    const order = (S().order || Object.keys(ROUNDS)).filter((r) => ROUNDS[r]);
    [order[i], order[i + d]] = [order[i + d], order[i]];
    setState({ order });
  });
  PBIND[sel]?.();
};

const notes = (r) => ov.content.notes?.[r] ? `<details class="notes" open><summary>Notas para presentar</summary><p>${esc(ov.content.notes[r])}</p></details>` : "";

function panelHead(r) {
  const R = ROUNDS[r], st = S().rounds[r];
  return `<div class="ph"><span class="ph-ico">${icon(R.icon)}</span><div><span class="eyebrow">Round ${R.num}</span><h2 class="display">${esc(R.title)}</h2></div>
    <span class="badge ${st}">${STATUS[st]}</span></div>${notes(r)}`;
}

function progressList(round) {
  const act = people().filter((p) => p.active), rest = people().filter((p) => !p.active);
  const row = (p) => { const [k, t] = pStatus(p, round); return `<li class="${k}"><span class="dot"></span><b>${esc(p.name)}</b><span>${t}</span></li>`; };
  const done = act.filter((p) => pStatus(p, round)[0] === "done").length;
  return `<div class="prog"><div class="prog-h"><b>${done} de ${act.length}</b> participantes activas han terminado</div>
    <div class="progress"><i style="width:${act.length ? (done / act.length) * 100 : 0}%"></i></div>
    <ul class="plist">${act.map(row).join("")}</ul>
    ${rest.length ? `<p class="muted small">No juegan activamente (pueden participar igualmente si entran):</p><ul class="plist dim">${rest.map(row).join("")}</ul>` : ""}</div>`;
}

const PANELS = {}, PBIND = {};

// AWARDS y FORECAST
for (const r of ["awards", "forecast"]) {
  PANELS[r] = () => {
    const st = S().rounds[r];
    let h = panelHead(r) + `<div class="actions">
      <button class="btn ghost" data-do="intro" data-arg="${r}">Presentar en pantalla</button>
      ${st === "pending" ? `<button class="btn" data-do="openVote" data-arg="${r}">Abrir votación</button>` : ""}
      ${st === "open" ? `<button class="btn" data-do="closeVote" data-arg="${r}">Cerrar votación</button>
        <button class="btn ghost" data-do="showProgress" data-arg="${r}">Ver progreso en pantalla</button>` : ""}
      ${["closed", "revealed"].includes(st) ? `<button class="btn ghost" data-do="reopenVote" data-arg="${r}">Reabrir votación</button>` : ""}
      ${EV === "test" && st === "open" ? `<button class="btn butter" data-do="simulate" data-arg="${r}">Simular votos</button>` : ""}
    </div>`;
    if (st !== "pending") h += progressList(r);
    if (["closed", "revealed"].includes(st)) {
      if (!showResults[r]) {
        h += `<div class="hidden-res"><p>Los resultados están calculados pero ocultos para no destriparte nada.${r === "awards" ? " Puedes revelarlos ahora o guardarlos para la Grand Finale." : ""}</p>
          <button class="btn ink" data-do="toggleRes" data-arg="${r}">Ver resultados aquí</button></div>`;
      } else h += resultsBlock(r);
    }
    return h;
  };
  PBIND[r] = () => { if (showResults[r] && !results[r] && ["closed", "revealed"].includes(S().rounds[r])) loadResults(r); };
}

async function loadResults(r) {
  try { results[r] = await rpc(client, "host_results", { p_event: EV, p_round: r }); render(); }
  catch (e) { toast(e.message, "error"); }
}

function countsLine(it) {
  const e = Object.entries(it.counts).sort((a, b) => b[1] - a[1]);
  return e.map(([k, v]) => `${esc(nm(k))} ${v}`).join(" · ") + (it.abstentions ? ` · ${it.abstentions} abst.` : "");
}

function resultsBlock(r) {
  const res = results[r];
  if (!res) return `<p class="muted">Calculando…</p>`;
  return `<div class="res">
    <div class="res-h"><b>Resultados</b><button class="linkbtn" data-do="toggleRes" data-arg="${r}">Ocultar</button>
      ${r === "forecast" ? `<button class="btn small" data-do="forecastSummary">Resumen en pantalla</button>
        <button class="btn small ${S().rounds.forecast === "revealed" ? "olive" : "ghost"}" data-do="publishForecast">${S().rounds.forecast === "revealed" ? "✓ Publicado en móviles" : "Publicar en los móviles"}</button>` : ""}</div>
    <table class="tbl"><thead><tr><th>#</th><th>${r === "awards" ? "Premio" : "Predicción"}</th><th>Ganadora</th><th>Votos</th><th></th></tr></thead><tbody>
    ${res.map((it, i) => `<tr><td>${String(i + 1).padStart(2, "0")}</td><td>${esc(it.title)}</td>
      <td><b>${it.winners.length ? esc(joinNames(it.winners.map(nm))) : "—"}</b>${it.tie ? ` <span class="badge tie">empate</span>` : ""}</td>
      <td class="small">${countsLine(it)}</td>
      <td class="nowrap">${r === "awards"
        ? `<button class="btn small ghost" data-do="awardTitle" data-arg="${i}">Categoría</button> <button class="btn small" data-do="awardWinner" data-arg="${i}">Ganadora</button>`
        : `<button class="btn small" data-do="forecastItem" data-arg="${i}">Mostrar</button>`}</td></tr>`).join("")}
    </tbody></table></div>`;
}

// QUIZ
PANELS.quiz = () => {
  const s = S(), q = s.quiz || {}, m = ov.quiz_meta;
  const timerOn = localStorage.getItem("cf-timer-on") === "1", secs = localStorage.getItem("cf-timer-secs") || "25";
  let h = panelHead("quiz");
  if (!m.ready || m.total - m.ready > 0) {
    h += `<div class="warn">${icon("star")}<div><b>Revisa el banco de preguntas.</b> Hay ${m.ready} preguntas verificadas${m.total - m.ready ? ` y ${m.total - m.ready} pendientes, que no se juegan` : ""}.
      Carga el banco verificado en <a href="#" data-sec-link="content">Contenido</a>. No se inventa ninguna pregunta.</div></div>`;
  }
  h += `<div class="actions">
    <button class="btn ghost" data-do="intro" data-arg="quiz">Presentar en pantalla</button>
    <label class="timer-set" data-keep><input type="checkbox" id="tOn" ${timerOn ? "checked" : ""}> Temporizador
      <input type="number" id="tSecs" min="5" max="120" value="${esc(secs)}"> s</label>
  </div>`;
  if (!q.qid) {
    h += `<div class="qbox empty"><p>Ninguna pregunta abierta todavía.</p>
      <button class="btn" data-do="quizOpen" data-arg="0" ${m.ready ? "" : "disabled"}>Abrir pregunta 1</button></div>`;
  } else {
    const ppl = people().filter((p) => p.active || p.quiz_answered);
    const answered = ppl.filter((p) => p.quiz_answered).length;
    h += `<div class="qbox">
      <div class="qb-h"><span class="eyebrow">Pregunta ${q.idx + 1} de ${q.total}</span><span class="badge">${esc(quizTypeLabel(q.question?.type))}</span>
        <span class="badge ${q.phase === "open" ? "open" : q.phase === "revealed" ? "revealed" : "closed"}">${{ open: "Respondiendo", locked: "Bloqueada", revealed: "Revelada" }[q.phase] || q.phase}</span>
        <span class="qtimer" id="qtimer"></span></div>
      <p class="qprompt serif">${esc(q.question?.prompt)}</p>
      <ol class="qopts">${(q.question?.options || []).map((o, i) => `<li class="${q.phase === "revealed" && q.reveal?.answer === i ? "ok" : ""}"><b>${LETTERS[i]}</b> ${esc(o)}${q.phase === "revealed" ? ` <span class="small">(${q.reveal.distribution[i]})</span>` : ""}</li>`).join("")}</ol>
      <div class="qcount"><b>${answered}</b> de ${ppl.length} han respondido
        <span class="who">${ppl.map((p) => `<i class="${p.quiz_answered ? "y" : ""}">${esc(p.name)}</i>`).join("")}</span></div>
      ${q.phase === "revealed" && q.reveal ? `<p class="muted">✓ ${q.reveal.correct} aciertos de ${q.reveal.answered}. ${q.reveal.context ? esc(q.reveal.context) : ""}</p>` : ""}
      <div class="actions">
        ${q.phase === "open" ? `<button class="btn ghost" data-do="quizLock">Bloquear respuestas</button>` : ""}
        ${q.phase !== "revealed" ? `<button class="btn" data-do="quizReveal">Revelar respuesta</button>` : ""}
        ${q.phase === "revealed" && q.idx + 1 < q.total ? `<button class="btn" data-do="quizOpen" data-arg="${q.idx + 1}">Siguiente pregunta →</button>` : ""}
        ${q.idx > 0 ? `<button class="btn ghost small" data-do="quizOpen" data-arg="${q.idx - 1}">← Volver a la anterior</button>` : ""}
        ${q.phase === "locked" ? `<button class="btn ghost small" data-do="quizUnlock">Reabrir respuestas</button>` : ""}
        ${q.phase === "revealed" ? `<button class="btn ghost small" data-do="screenType" data-arg="quiz_reveal">Volver a mostrar respuesta</button>` : ""}
        ${EV === "test" && q.phase === "open" ? `<button class="btn butter small" data-do="simulate" data-arg="quiz">Simular respuestas</button>` : ""}
      </div>
      ${q.timer && q.phase === "open" ? `<div class="actions tctl">
        ${q.timer.running ? `<button class="btn small ghost" data-do="timer" data-arg="pause">Pausar tiempo</button>` : `<button class="btn small ghost" data-do="timer" data-arg="resume">Reanudar tiempo</button>`}
        <button class="btn small ghost" data-do="timer" data-arg="add">+10 s</button>
        <button class="btn small ghost" data-do="timer" data-arg="clear">Quitar temporizador</button></div>`
      : q.phase === "open" ? `<div class="actions tctl"><button class="btn small ghost" data-do="timer" data-arg="start">Iniciar temporizador ahora</button></div>` : ""}
    </div>`;
  }
  h += `<div class="ranking-box">
    <div class="res-h"><b>Ranking del quiz</b><button class="btn small ghost" data-do="quizScores">${quizScores ? "Recalcular" : "Calcular ranking"}</button>
      ${quizScores ? `<button class="btn small" data-do="showRanking">Ranking en pantalla</button><button class="btn small" data-do="showPodium">Podio en pantalla</button>` : ""}
      ${s.rounds.quiz !== "closed" && q.qid ? `<button class="btn small ink" data-do="quizEnd">Terminar quiz</button>` : ""}</div>
    ${quizScores ? `<ol class="rank-mini">${quizScores.map((r) => `<li><span>${r.rank}</span><b>${esc(r.name)}</b><em>${r.score} pts</em><small>${r.answered} resp.</small></li>`).join("")}</ol>`
      : `<p class="muted small">Oculto hasta que lo calcules (por si quieres jugar sin spoilers).</p>`}
  </div>`;
  return h;
};
PBIND.quiz = () => {
  const on = $("#tOn"), secs = $("#tSecs");
  if (on) on.onchange = () => localStorage.setItem("cf-timer-on", on.checked ? "1" : "0");
  if (secs) secs.onchange = () => localStorage.setItem("cf-timer-secs", String(Math.max(5, Math.min(120, Number(secs.value) || 25))));
  $$("[data-sec-link]").forEach((a) => a.onclick = (e) => { e.preventDefault(); section = a.dataset.secLink; render(); });
  const el = $("#qtimer"), t = S().quiz?.timer;
  if (el && t) {
    const upd = () => { const r = timerRemaining(S().quiz?.timer, serverOffset); el.textContent = r === null ? "" : `⏱ ${Math.ceil(r)} s${S().quiz.timer?.running ? "" : " (pausa)"}`; };
    upd(); tick = setInterval(upd, 300);
  }
};

// WRAPPED
PANELS.wrapped = () => {
  const slides = wrappedSlides(ov.content.wrapped);
  const cur = S().wrapped?.slide || 0;
  const w = ov.content.wrapped || {};
  return panelHead("wrapped") + `
    ${!w.verified ? `<div class="warn">${icon("star")}<div><b>Datos preliminares.</b> Comprueba las cifras con el análisis final y marca <code>"verified": true</code> en Contenido → wrapped.</div></div>` : ""}
    <div class="actions">
      <button class="btn ghost" data-do="intro" data-arg="wrapped">Presentar en pantalla</button>
      <button class="btn" data-do="wrappedGo" data-arg="${S().activity === "wrapped" && S().screen?.type === "wrapped" ? cur : 0}">${S().activity === "wrapped" && S().screen?.type === "wrapped" ? "Mostrar diapositiva actual" : "Empezar Wrapped"}</button>
      <button class="btn ghost" data-do="wrappedGo" data-arg="${cur - 1}" ${cur <= 0 ? "disabled" : ""}>← Anterior</button>
      <button class="btn" data-do="wrappedGo" data-arg="${cur + 1}" ${cur >= slides.length - 1 ? "disabled" : ""}>Siguiente →</button>
    </div>
    <p class="muted small">Atajo: flechas ← → del teclado mientras estás en esta ronda.</p>
    <ol class="slide-list">${slides.map((sl, i) => `<li class="${i === cur ? "cur" : ""}"><button data-do="wrappedGo" data-arg="${i}"><span>${String(i + 1).padStart(2, "0")}</span>${esc(sl.title)}</button></li>`).join("")}</ol>`;
};
PBIND.wrapped = () => {
  document.onkeydown = (e) => {
    if (section !== "live" || sel !== "wrapped" || ["INPUT", "TEXTAREA"].includes(document.activeElement?.tagName)) return;
    const cur = S().wrapped?.slide || 0, n = wrappedSlides(ov.content.wrapped).length;
    if (e.key === "ArrowRight" && cur < n - 1) DO.wrappedGo(cur + 1);
    if (e.key === "ArrowLeft" && cur > 0) DO.wrappedGo(cur - 1);
  };
};

// CÁPSULA
PANELS.capsule = () => {
  const st = S().rounds.capsule;
  return panelHead("capsule") + `
    <div class="actions">
      <button class="btn ghost" data-do="intro" data-arg="capsule">Presentar en pantalla</button>
      ${st === "pending" || st === "closed" ? `<button class="btn" data-do="openVote" data-arg="capsule">${st === "closed" ? "Reabrir" : "Abrir"} la cápsula</button>` : ""}
      ${st === "open" ? `<button class="btn" data-do="closeVote" data-arg="capsule">Cerrar la cápsula</button>
        <button class="btn ghost" data-do="showProgress" data-arg="capsule">Progreso en pantalla</button>` : ""}
    </div>
    <p class="muted">${icon("lock")} Las cápsulas se cifran en cada móvil. Aquí solo ves quién la ha guardado, nunca el contenido.</p>
    ${st !== "pending" ? progressList("capsule") : ""}`;
};

// GRAND FINALE
PANELS.finale = () => {
  const s = S();
  const ready = ["closed", "revealed"].includes(s.rounds.awards);
  let h = panelHead("finale");
  if (!ready) h += `<div class="warn">${icon("star")}<div>Cierra la votación de <b>The 2026 Awards</b> antes de preparar la Grand Finale.</div></div>`;
  h += `<div class="actions"><button class="btn" data-do="finalePrep" ${ready ? "" : "disabled"}>${finaleSteps ? "Recalcular pasos" : "Preparar la Grand Finale"}</button></div>`;
  if (finaleSteps) {
    const cur = s.finale_step ?? -1;
    h += `<div class="actions">
      <button class="btn ghost" data-do="finaleGo" data-arg="${cur - 1}" ${cur <= 0 ? "disabled" : ""}>← Anterior</button>
      <button class="btn" data-do="finaleGo" data-arg="${cur + 1}" ${cur >= finaleSteps.length - 1 ? "disabled" : ""}>${cur < 0 ? "Empezar" : "Siguiente paso →"}</button></div>
      <ol class="steps">${finaleSteps.map((st, i) => `<li class="${i === cur ? "cur" : i < cur ? "past" : ""}"><button data-do="finaleGo" data-arg="${i}"><span>${String(i + 1).padStart(2, "0")}</span>${esc(st.label)}</button></li>`).join("")}</ol>
      <p class="muted small">Los ganadores solo llegan a la pantalla (y a los móviles) en el paso en que los revelas.</p>`;
  }
  return h;
};

// ---------- acciones ----------
const DO = {
  screen: (type) => setState({ screen: { type }, activity: type === "welcome" ? "lobby" : S().activity }),
  screenType: (type) => setState({ screen: { ...S().screen, type } }),
  pause: () => setState({ paused: !S().paused }),
  intro: (r) => setState({ activity: r, screen: { type: "intro", round: r } }),
  openVote: (r) => setRound(r, "open", { activity: r, screen: { type: "progress", round: r } }, ),
  showProgress: (r) => setState({ activity: r, screen: { type: "progress", round: r } }),
  async closeVote(r) {
    const act = people().filter((p) => p.active);
    const pend = act.filter((p) => !p.submitted.includes(r)).map((p) => p.name);
    if (pend.length && !confirm(`Aún no han terminado: ${joinNames(pend)}.\n¿Cerrar igualmente?`)) return;
    await setRound(r, "closed");
  },
  async reopenVote(r) { if (confirm("¿Reabrir la votación? Quien ya votó no puede volver a votar; quien no, sí.")) await setRound(r, "open"); },
  async simulate(what) { const r = await call("host_simulate", { p_event: EV, p_what: what }); if (r) toast(`Simuladas ${r.count} participantes`, "ok"); },
  toggleRes(r) { showResults[r] = !showResults[r]; render(); },
  awardTitle(i) { const it = results.awards[i]; return setState({ activity: "finale", screen: { type: "award_title", idx: Number(i), title: it.title, description: it.description } }); },
  awardWinner(i) { const it = results.awards[i]; return setState({ activity: "finale", screen: awardWinnerScreen(it, Number(i)) }); },
  forecastItem(i) { const it = results.forecast[i]; return setState({ activity: "forecast", screen: forecastItemScreen(it, Number(i)) }); },
  forecastSummary() { return setState({ activity: "forecast", screen: forecastSummaryScreen(results.forecast) }); },
  async publishForecast() {
    if (S().rounds.forecast === "revealed") return setRound("forecast", "closed");
    await setRound("forecast", "revealed");
  },
  // quiz
  quizOpen(idx) {
    const on = localStorage.getItem("cf-timer-on") === "1";
    const secs = Number(localStorage.getItem("cf-timer-secs") || 25);
    return call("host_quiz_open", { p_event: EV, p_idx: Number(idx), p_timer: on ? secs : null }).then(() => {
      if (S().rounds.quiz === "pending") setRound("quiz", "open");
    });
  },
  quizLock: () => setState({ quiz: { ...S().quiz, phase: "locked" } }),
  quizUnlock: () => setState({ quiz: { ...S().quiz, phase: "open" } }),
  quizReveal: () => call("host_quiz_reveal", { p_event: EV }),
  timer(action) {
    const secs = action === "add" ? 10 : Number(localStorage.getItem("cf-timer-secs") || 25);
    return call("host_quiz_timer", { p_event: EV, p_action: action, p_secs: secs });
  },
  async quizScores() { quizScores = await rpc(client, "host_quiz_scores", { p_event: EV }); render(); },
  showRanking: () => setState({ show_ranking: true, screen: { type: "ranking", title: "The WhatsApp Archives", eyebrow: "Clasificación final", rows: quizScores.map(({ name, score, rank }) => ({ name, score, rank })) } }),
  showPodium: () => setState({ screen: { type: "podium", rows: quizScores.map(({ name, score, rank }) => ({ name, score, rank })) } }),
  async quizEnd() { if (confirm("¿Terminar el quiz? Podrás seguir viendo el ranking.")) await setRound("quiz", "closed"); },
  // wrapped
  wrappedGo(i) {
    const n = wrappedSlides(ov.content.wrapped).length;
    const k = Math.max(0, Math.min(n - 1, Number(i)));
    return setState({ activity: "wrapped", wrapped: { slide: k }, screen: { type: "wrapped" },
      rounds: { ...S().rounds, wrapped: k >= n - 1 ? "closed" : "open" } });
  },
  // finale
  async finalePrep() {
    const aw = await rpc(client, "host_results", { p_event: EV, p_round: "awards" }).catch((e) => { toast(e.message, "error"); return null; });
    if (!aw) return;
    results.awards = aw;
    let fc = null;
    if (["closed", "revealed"].includes(S().rounds.forecast)) fc = results.forecast = await rpc(client, "host_results", { p_event: EV, p_round: "forecast" });
    const sc = await rpc(client, "host_quiz_scores", { p_event: EV }).catch(() => null);
    quizScores = sc;
    const steps = [{ label: "And the winners are…", screen: { type: "finale_intro" } }];
    const hasQuiz = sc && sc.some((r) => r.answered > 0);
    if (hasQuiz) {
      steps.push({ label: "Ranking final del quiz", screen: { type: "ranking", title: "The WhatsApp Archives", eyebrow: "Clasificación final", rows: sc.map(({ name, score, rank }) => ({ name, score, rank })) } });
      steps.push({ label: "Podio del quiz", screen: { type: "podium", rows: sc.map(({ name, score, rank }) => ({ name, score, rank })) } });
    }
    const isLifetime = (it) => it.id === "a08" || /lifetime/i.test(it.title);
    const ordered = [...aw.filter((it) => !isLifetime(it)), ...aw.filter(isLifetime)];
    ordered.forEach((it) => {
      const i = aw.indexOf(it);
      steps.push({ label: `${it.title} · categoría`, screen: { type: "award_title", idx: i, title: it.title, description: it.description } });
      steps.push({ label: `${it.title} · ganadora`, screen: awardWinnerScreen(it, i) });
    });
    if (fc) steps.push({ label: "Predicciones para 2027", screen: forecastSummaryScreen(fc) });
    steps.push({ label: "Cierre · Por otro año de Cebolla Frita", screen: { type: "closing" } });
    finaleSteps = steps;
    render();
  },
  async finaleGo(i) {
    if (!finaleSteps) return;
    const k = Math.max(0, Math.min(finaleSteps.length - 1, Number(i)));
    const patch = { activity: "finale", finale_step: k, screen: finaleSteps[k].screen, rounds: { ...S().rounds, finale: k === finaleSteps.length - 1 ? "closed" : "open" } };
    if (finaleSteps[k].screen.type === "closing" && S().rounds.awards === "closed") patch.rounds.awards = "revealed";
    await setState(patch);
  },
  // participantes
  async active(pid) { const p = people().find((x) => x.id === pid); await call("host_participant", { p_event: EV, p_pid: pid, p_active: !p.active, p_remote: p.remote }); },
  async remote(pid) { const p = people().find((x) => x.id === pid); await call("host_participant", { p_event: EV, p_pid: pid, p_active: p.active, p_remote: !p.remote }); },
  async release(pid) {
    if (confirm(`¿Liberar el móvil de ${nm(pid)}? Podrá entrar desde otro dispositivo. Sus respuestas se conservan.`))
      await call("host_release_session", { p_event: EV, p_pid: pid }, "Sesión liberada");
  },
  async clearResp(pid, btn) {
    const act = btn.parentElement.querySelector("select").value;
    if (!act) return;
    const label = { awards: "sus votos de los Awards", forecast: "sus votos del Forecast", capsule: "su cápsula (se perderá)", quiz_current: "su respuesta a la pregunta actual" }[act];
    if (confirm(`¿Borrar ${label} de ${nm(pid)} para que pueda repetir?`)) await call("host_clear_response", { p_event: EV, p_activity: act, p_pid: pid }, "Respuesta borrada");
  },
};

function awardWinnerScreen(it, i) {
  return { type: "award_winner", idx: i, title: it.title, winners: it.winners.map(nm), max: it.max, total: it.total, tie: it.tie };
}
function forecastItemScreen(it, i) {
  return { type: "forecast_item", idx: i, title: it.title, winners: it.winners.map(nm), tie: it.tie,
    counts: Object.fromEntries(Object.entries(it.counts).map(([k, v]) => [nm(k), v])) };
}
function forecastSummaryScreen(fc) {
  return { type: "forecast_summary", items: fc.map((it) => ({ title: it.title, winners: it.winners.map(nm), tie: it.tie })) };
}

// ---------- SECCIÓN: PARTICIPANTES ----------
SECTIONS.people = () => `
  <h1 class="display sec-title">Participantes</h1>
  <p class="muted">«Juega» = cuenta para el progreso y para cerrar rondas. Elia y Anita siguen siendo nominables aunque no jueguen. Si alguien cambia de móvil, libera su sesión: sus respuestas se conservan.</p>
  <table class="tbl people">
    <thead><tr><th>Nombre</th><th>Juega</th><th>A distancia</th><th>Estado</th><th>Última señal</th><th>Completado</th><th>Recuperación</th></tr></thead>
    <tbody>${people().map((p) => {
      const [k, t] = pStatus(p);
      return `<tr><td><b class="serif big">${esc(p.name)}</b></td>
        <td><button class="toggle ${p.active ? "on" : ""}" data-do="active" data-arg="${p.id}" aria-pressed="${p.active}"><i></i></button></td>
        <td><button class="toggle ${p.remote ? "on" : ""}" data-do="remote" data-arg="${p.id}" aria-pressed="${p.remote}"><i></i></button></td>
        <td><span class="st ${k}"><span class="dot"></span>${t}</span></td>
        <td class="small">${p.last_seen ? new Date(p.last_seen).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" }) : "—"}</td>
        <td class="small">${["awards", "forecast", "capsule"].map((a) => `<span class="mini ${p.submitted.includes(a) ? "y" : ""}">${{ awards: "Awards", forecast: "Forecast", capsule: "Cápsula" }[a]}</span>`).join("")}
          ${p.quiz_answered ? `<span class="mini y">Pregunta actual</span>` : ""}</td>
        <td class="nowrap">${p.joined ? `<button class="btn small ghost" data-do="release" data-arg="${p.id}">Liberar móvil</button>` : ""}
          <span class="clr"><select class="input sm" data-keep><option value="">Borrar respuesta…</option><option value="awards">Awards</option><option value="forecast">Forecast</option><option value="quiz_current">Pregunta actual</option><option value="capsule">Cápsula</option></select>
          <button class="btn small ghost" data-do="clearResp" data-arg="${p.id}">Borrar</button></span></td></tr>`;
    }).join("")}</tbody>
  </table>
  <p class="muted small">Conectada = el móvil ha dado señal en los últimos 45 s. Sin conectar = nunca ha entrado (ausente). Desconectada = entró pero ahora no da señal (móvil bloqueado o sin cobertura).</p>`;

// ---------- SECCIÓN: RESULTADOS ----------
SECTIONS.results = () => {
  const s = S();
  const block = (r) => {
    if (!["closed", "revealed"].includes(s.rounds[r])) return `<p class="muted">Disponible al cerrar la votación.</p>`;
    if (!results[r]) return `<button class="btn small ghost" data-do="loadRes" data-arg="${r}">Ver resultados</button>`;
    return `<table class="tbl"><tbody>${results[r].map((it, i) => `<tr><td>${String(i + 1).padStart(2, "0")}</td><td>${esc(it.title)}</td><td><b>${it.winners.length ? esc(joinNames(it.winners.map(nm))) : "—"}</b>${it.tie ? ` <span class="badge tie">empate</span>` : ""}</td><td class="small">${countsLine(it)}</td></tr>`).join("")}</tbody></table>`;
  };
  return `<h1 class="display sec-title">Resultados</h1>
  <div class="actions">
    <button class="btn" data-do="exportJSON">Exportar todo (JSON)</button>
    <button class="btn ghost" data-do="exportCSV">Exportar resultados (CSV)</button>
    <button class="btn ghost" data-do="exportForecast">Descargar predicciones (TXT)</button>
  </div>
  <p class="muted small">Las exportaciones contienen recuentos, nunca quién votó a quién, ni el contenido de las cápsulas.</p>
  <h2 class="h2">The 2026 Awards</h2>${block("awards")}
  <h2 class="h2">The 2027 Forecast</h2>${block("forecast")}
  <h2 class="h2">The WhatsApp Archives</h2>
  ${quizScores ? `<ol class="rank-mini">${quizScores.map((r) => `<li><span>${r.rank}</span><b>${esc(r.name)}</b><em>${r.score} pts</em><small>${r.answered} resp.</small></li>`).join("")}</ol>` : `<button class="btn small ghost" data-do="quizScores">Calcular ranking</button>`}`;
};
Object.assign(DO, {
  loadRes: (r) => loadResults(r),
  async exportJSON() {
    const data = await rpc(client, "host_export", { p_event: EV });
    data.names = Object.fromEntries(people().map((p) => [p.id, p.name]));
    download(`cebolla-frita-${EV}-export-${new Date().toISOString().slice(0, 16).replace(/:/g, "")}.json`, JSON.stringify(data, null, 2));
  },
  async exportCSV() {
    const d = await rpc(client, "host_export", { p_event: EV });
    const q = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const rows = [["ronda", "item", "ganadora(s)", "empate", ...people().map((p) => p.name), "abstenciones", "total"]];
    for (const r of ["awards", "forecast"]) for (const it of d[r]) rows.push([r, it.title, it.winners.map(nm).join(" / "), it.tie ? "sí" : "no", ...people().map((p) => it.counts[p.id] || 0), it.abstentions, it.total]);
    rows.push([]); rows.push(["quiz", "posición", "nombre", "puntos", "respondidas"]);
    for (const r of d.quiz_ranking) rows.push(["quiz", r.rank, r.name, r.score, r.answered]);
    download(`cebolla-frita-${EV}-resultados.csv`, "﻿" + rows.map((r) => r.map(q).join(";")).join("\n"), "text/csv");
  },
  async exportForecast() {
    const fc = await rpc(client, "forecast_summary", { p_event: EV });
    const txt = "CEBOLLA FRITA · THE 2027 FORECAST\nPredicciones colectivas (para revisar en diciembre de 2027)\n\n" +
      fc.items.map((it, i) => `${i + 1}. ${it.title}\n   → ${it.winners.length ? joinNames(it.winners.map((w) => fc.participants[w])) : "Sin votos"}${it.tie ? " (empate)" : ""}\n   ${Object.entries(it.counts).map(([k, v]) => `${fc.participants[k]}: ${v}`).join(" · ")}`).join("\n\n");
    download("cebolla-frita-predicciones-2027.txt", txt, "text/plain");
  },
});

// ---------- SECCIÓN: CONTENIDO ----------
const CONTENT_KEYS = [
  ["awards", "Premios (The 2026 Awards)", "Lista de {id, title, description}. No se puede cambiar una vez hay votos."],
  ["forecast", "Predicciones (The 2027 Forecast)", "Lista de {id, title}."],
  ["wrapped", "Estadísticas (Friendship Wrapped)", "Objeto con totales, rankings, meses, emojis… Ver docs/CONTENIDO.md."],
  ["capsule", "Preguntas de la cápsula", "Lista de {id, q} (con \"per_friend\": true para la de las amigas)."],
  ["notes", "Notas para presentar", "Objeto {ronda: texto}."],
];
let openKey = null;
SECTIONS.content = () => `
  <h1 class="display sec-title">Contenido</h1>
  <p class="muted">Todo se guarda en Supabase (privado), no en GitHub. Formato JSON; si algo no es válido no se guarda.</p>
  <div class="card">
    <div class="res-h"><h2 class="h2">The WhatsApp Archives · banco de preguntas</h2></div>
    <p>${ov.quiz_meta.ready} verificadas · ${ov.quiz_meta.total - ov.quiz_meta.ready} pendientes · máximo ${ov.quiz_meta.ready} ${ov.quiz_meta.ready === 1 ? "punto" : "puntos"}.
      ${ov.quiz_meta.total ? `<span class="typecount">${["who", "history", "finish", "context"].map((t) => `${quizTypeLabel(t)}: ${ov.quiz_meta.list.filter((q) => q.type === t && q.status === "verificada").length}`).join(" · ")}</span>` : ""}</p>
    ${ov.quiz_meta.list.length ? `<div class="qchips">${ov.quiz_meta.list.map((q, i) => `<span class="mini ${q.status === "verificada" ? "y" : "p"}" title="${esc(q.status)}">${i + 1}</span>`).join("")}</div>` : ""}
    <div class="actions">
      <label class="btn ghost small file">Importar JSON o CSV<input type="file" id="qfile" accept=".json,.csv,text/csv,application/json" hidden></label>
      <button class="btn ghost small" data-do="qTemplate">Plantilla CSV</button>
      <button class="btn ghost small" data-do="qShow">${quizBank ? "Ocultar" : "Ver / editar"} banco (¡contiene respuestas!)</button>
    </div>
    ${quizBank ? `<form class="jsonf" data-key="quiz" data-keep><textarea class="input mono" rows="18" name="json">${esc(JSON.stringify(quizBank, null, 2))}</textarea>
      <div class="actions"><button class="btn small" type="submit">Guardar banco</button></div></form>` : ""}
  </div>
  ${CONTENT_KEYS.map(([k, t, d]) => `<div class="card">
    <div class="res-h"><h2 class="h2">${esc(t)}</h2><button class="linkbtn" data-open="${k}">${openKey === k ? "Cerrar" : "Editar"}</button></div>
    <p class="muted small">${esc(d)}</p>
    ${openKey === k ? `<form class="jsonf" data-key="${k}" data-keep><textarea class="input mono" rows="16" name="json">${esc(JSON.stringify(ov.content[k] ?? null, null, 2))}</textarea>
      <div class="actions"><button class="btn small" type="submit">Guardar</button></div></form>` : ""}
  </div>`).join("")}`;

BIND.content = () => {
  $$("[data-open]").forEach((b) => b.onclick = () => { openKey = openKey === b.dataset.open ? null : b.dataset.open; render(); });
  $$(".jsonf").forEach((f) => f.onsubmit = async (e) => {
    e.preventDefault();
    let data;
    try { data = JSON.parse(f.json.value); } catch (err) { return toast("JSON no válido: " + err.message, "error"); }
    const key = f.dataset.key;
    if (key === "quiz") { const v = validateQuiz(data); if (v) return toast(v, "error"); }
    document.activeElement?.blur();
    await call("host_set_content", { p_event: EV, p_key: key, p_data: data }, "Guardado");
    if (key === "quiz") quizBank = data;
  });
  const qf = $("#qfile");
  if (qf) qf.onchange = async () => {
    const file = qf.files[0]; if (!file) return;
    const text = await file.text();
    let data;
    try { data = file.name.endsWith(".csv") ? csvToQuiz(text) : JSON.parse(text); } catch (e) { return toast("No se ha podido leer: " + e.message, "error"); }
    if (!Array.isArray(data)) data = data.questions || data.preguntas;
    const v = validateQuiz(data); if (v) return toast(v, "error");
    const ok = data.filter((q) => q.status === "verificada").length;
    if (!confirm(`Se importarán ${data.length} preguntas (${ok} verificadas, ${data.length - ok} pendientes) y sustituirán al banco actual. ¿Seguir?`)) return;
    await call("host_set_content", { p_event: EV, p_key: "quiz", p_data: data }, "Banco importado");
    qf.value = "";
  };
};
Object.assign(DO, {
  async qShow() { quizBank = quizBank ? null : await rpc(client, "host_get_content", { p_event: EV, p_key: "quiz" }); render(); },
  qTemplate() {
    download("plantilla-quiz.csv", "﻿id;tipo;pregunta;opcion_a;opcion_b;opcion_c;opcion_d;correcta;contexto;fecha;estado\n" +
      "q01;historia;Pregunta de ejemplo (sustituir);Opción A;Opción B;Opción C;Opción D;C;Contexto opcional;2024;pendiente\n", "text/csv");
  },
});

function validateQuiz(data) {
  if (!Array.isArray(data)) return "El banco debe ser una lista de preguntas";
  const ids = new Set();
  for (const [i, q] of data.entries()) {
    const n = `Pregunta ${i + 1}`;
    if (!q.id) return `${n}: falta id`;
    if (ids.has(q.id)) return `${n}: id repetido (${q.id})`;
    ids.add(q.id);
    if (q.status === "verificada") {
      if (!q.prompt) return `${n}: falta el enunciado`;
      if (!Array.isArray(q.options) || q.options.length < 2 || q.options.length > 6) return `${n}: necesita entre 2 y 6 opciones`;
      if (!Number.isInteger(q.answer) || q.answer < 0 || q.answer >= q.options.length) return `${n}: la respuesta correcta no es válida`;
    }
  }
  return null;
}

function parseCSV(text) {
  const sep = (text.split("\n")[0].match(/;/g) || []).length >= (text.split("\n")[0].match(/,/g) || []).length ? ";" : ",";
  const rows = []; let row = [], cur = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"') q = true;
    else if (c === sep) { row.push(cur); cur = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cur); rows.push(row); row = []; cur = ""; }
    else cur += c;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim()));
}
function csvToQuiz(text) {
  const rows = parseCSV(text.replace(/^﻿/, ""));
  const head = rows.shift().map((h) => h.trim().toLowerCase());
  const col = (r, k) => (r[head.indexOf(k)] ?? "").trim();
  const TYPES = { quien: "who", "quién": "who", who: "who", historia: "history", history: "history", frase: "finish", finish: "finish", contexto: "context", context: "context" };
  return rows.map((r) => {
    const options = ["opcion_a", "opcion_b", "opcion_c", "opcion_d", "opcion_e", "opcion_f"].map((k) => col(r, k)).filter(Boolean);
    const corr = col(r, "correcta").toUpperCase();
    const answer = /^[A-F]$/.test(corr) ? LETTERS.indexOf(corr) : (/^\d+$/.test(corr) ? Number(corr) - 1 : null);
    const st = col(r, "estado").toLowerCase();
    return { id: col(r, "id"), type: TYPES[col(r, "tipo").toLowerCase()] || "history", prompt: col(r, "pregunta"), options, answer,
      context: col(r, "contexto"), date: col(r, "fecha"), status: st.startsWith("verif") ? "verificada" : "pendiente" };
  });
}

// ---------- SECCIÓN: INVITACIÓN ----------
function joinUrl() {
  const u = new URL("index.html", location.href);
  if (EV === "test") u.searchParams.set("evento", "test");
  u.hash = "i=" + ov.event.invite_code;
  return u.toString();
}
SECTIONS.invite = () => `
  <h1 class="display sec-title">Invitación y QR</h1>
  <div class="invite">
    <div class="ticket big"><span class="stub">Nº 000726</span>
      <div><span class="eyebrow">Enlace para participantes</span><p class="mono link">${esc(joinUrl())}</p>
        <p>Código: <b class="code">${esc(ov.event.invite_code)}</b></p>
        <div class="actions"><button class="btn small" data-do="copyLink">Copiar enlace</button><button class="btn small ghost" data-do="dlQR">Descargar QR</button></div></div>
      <span class="ticket-onion">${icon("onion")}</span></div>
    <div class="qr" id="qr"></div>
  </div>
  <p class="muted">El enlace lleva el código de invitación: sin él no se puede entrar. Compártelo solo con el grupo (por ejemplo, por WhatsApp a Elia y Anita). Si se filtra, genera uno nuevo: quien ya está dentro sigue dentro.</p>
  <div class="actions"><button class="btn ghost small" data-do="regen">Generar código nuevo</button></div>
  <h2 class="h2">Otros enlaces</h2>
  <ul class="links">
    <li>Presentación (tele): <a href="screen.html${EV === "test" ? "?evento=test" : ""}" target="_blank">${esc(new URL("screen.html" + (EV === "test" ? "?evento=test" : ""), location.href).href)}</a> · ábrela en este mismo navegador (usa tu sesión).</li>
    <li>Abrir cápsulas (diciembre de 2027): <a href="capsula.html" target="_blank">${esc(new URL("capsula.html", location.href).href)}</a></li>
  </ul>`;
BIND.invite = () => {
  if (window.QRCode) window.QRCode.toCanvas(joinUrl(), { width: 300, margin: 1, color: { dark: "#781E36", light: "#F3EBDD" } }).then((c) => $("#qr")?.appendChild(c));
};
Object.assign(DO, {
  copyLink() { navigator.clipboard.writeText(joinUrl()).then(() => toast("Enlace copiado", "ok")); },
  async dlQR() { const url = await window.QRCode.toDataURL(joinUrl(), { width: 1200, margin: 2, color: { dark: "#781E36", light: "#F3EBDD" } }); const a = document.createElement("a"); a.href = url; a.download = `qr-cebolla-frita${EV === "test" ? "-prueba" : ""}.png`; a.click(); },
  async regen() { if (confirm("¿Generar un código nuevo? El enlace y el QR anteriores dejarán de servir para entrar.")) { const r = await rpc(client, "host_regenerate_invite", { p_event: EV }); toast("Nuevo código: " + r.invite_code, "ok"); refresh(); } },
});

// ---------- SECCIÓN: AJUSTES ----------
SECTIONS.settings = () => `
  <h1 class="display sec-title">Ajustes</h1>
  <div class="card"><h2 class="h2">Modo prueba</h2>
    <p class="muted">El evento de prueba es independiente: tiene su propio código, sus votos y su estado. Úsalo para ensayar con varios móviles o con «Simular votos/respuestas».</p>
    <div class="actions"><button class="btn ghost small" data-do="copyTest">Copiar el contenido real a la prueba</button></div></div>
  <div class="card"><h2 class="h2">Reiniciar una ronda</h2>
    <p class="muted">Borra las respuestas de esa ronda en <b>${EV === "test" ? "el evento de PRUEBA" : "el EVENTO REAL"}</b>.</p>
    <div class="actions" data-keep><select class="input sm" id="rr"><option value="awards">The 2026 Awards</option><option value="forecast">The 2027 Forecast</option><option value="quiz">The WhatsApp Archives</option></select>
      <button class="btn small ink" data-do="resetRound">Reiniciar ronda…</button></div></div>
  <div class="card danger"><h2 class="h2">Reinicio total</h2>
    <p class="muted">Borra votos, respuestas y sesiones, y devuelve el evento al principio. Las cápsulas se conservan salvo que lo marques.</p>
    <label data-keep><input type="checkbox" id="rcaps"> Borrar también las cápsulas del tiempo</label>
    <div class="actions"><button class="btn small" data-do="resetAll">Reiniciar ${EV === "test" ? "la prueba" : "el evento real"}…</button></div></div>
  <div class="card"><h2 class="h2">Cápsulas</h2><p class="muted">Se pueden abrir desde el ${new Date(ov.event.capsule_unlock_at).toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" })} en <code>capsula.html</code> con el código de recuperación de cada una.</p></div>`;
Object.assign(DO, {
  copyTest: () => confirm("¿Sustituir el contenido de la prueba por el del evento real?") && call("host_copy_content_to_test", {}, "Contenido copiado a la prueba"),
  async resetRound() {
    const r = $("#rr").value;
    const t = prompt(`Vas a borrar las respuestas de «${ROUNDS[r].title}» (${EV === "test" ? "prueba" : "EVENTO REAL"}). Escribe REINICIAR para confirmar:`);
    if (t === "REINICIAR") { results = {}; quizScores = null; await call("host_reset_round", { p_event: EV, p_round: r, p_confirm: t }, "Ronda reiniciada"); }
  },
  async resetAll() {
    const word = "BORRAR " + EV.toUpperCase();
    const t = prompt(`Reinicio total de ${EV === "test" ? "la prueba" : "EL EVENTO REAL"}. Escribe ${word} para confirmar:`);
    if (t === word) { results = {}; quizScores = null; finaleSteps = null; await call("host_reset_event", { p_event: EV, p_confirm: t, p_include_capsules: $("#rcaps").checked }, "Evento reiniciado"); }
  },
});

boot().catch((e) => { console.error(e); app.innerHTML = `<div class="login"><p>${esc(e.message)}</p></div>`; });
