// MODO PRESENTACIÓN · pantalla 16:9 (tele / proyector). Sin controles.
import {
  makeClient, configured, rpc, watchState, eventIdFromUrl, $, $$, esc, fmt, icon, ICONS, ROUNDS,
  confetti, timerRemaining, quizTypeLabel, LETTERS, joinNames, setOnline, burstSVG, STAR4,
} from "./core.js";
import { wrappedSlides } from "./wrapped.js";

const EV = eventIdFromUrl();
const client = makeClient("cf-host-auth");
const stage = $("#stage");
let ov = null, serverOffset = 0, lastKey = null, tick = null, busy = false;

// Escalado del lienzo 1920×1080 a la ventana
function fit() {
  const s = Math.min(innerWidth / 1920, innerHeight / 1080);
  stage.style.transform = `translate(-50%, -50%) scale(${s})`;
}
addEventListener("resize", fit); fit();

function laurel(side) {
  const leaves = Array.from({ length: 9 }, (_, i) => {
    const t = i / 8, a = -100 + t * 150, r = 120;
    const x = 140 + Math.cos((a * Math.PI) / 180) * r, y = 150 + Math.sin((a * Math.PI) / 180) * r;
    return `<ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="9" ry="22" transform="rotate(${(a + 60).toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)})"/>`;
  }).join("");
  return `<svg class="laurel ${side}" viewBox="0 0 200 300" fill="currentColor" aria-hidden="true">
    <path d="M140 30 A120 120 0 0 0 140 270" fill="none" stroke="currentColor" stroke-width="3"/>${leaves}</svg>`;
}

async function refresh() {
  if (busy) { refresh.again = true; return; }
  busy = true;
  try {
    const t0 = Date.now();
    ov = await rpc(client, "host_overview", { p_event: EV });
    serverOffset = new Date(ov.now).getTime() - (t0 + Date.now()) / 2;
    setOnline(true);
    render();
  } catch (e) {
    setOnline(false);
    if (!ov) stage.innerHTML = frame("cream", `<div class="s-center"><h1 class="s-h1 serif">Conectando…</h1><p class="s-sub">${esc(e.message)}</p></div>`);
  } finally {
    busy = false;
    if (refresh.again) { refresh.again = false; refresh(); }
  }
}

function frame(tone, inner, { brand = true, live = false } = {}) {
  return `<section class="slide tone-${tone}">
    ${brand ? `<div class="s-brand">${icon("onion")}<span class="display">Cebolla Frita</span><span class="yr">2026/27</span></div>` : ""}
    ${EV === "test" ? `<div class="s-test">MODO PRUEBA</div>` : ""}
    ${inner}
  </section>`;
}

function activePeople() {
  return ov.participants.filter((p) => p.active || p.submitted.length || p.quiz_answered);
}

function render() {
  const s = ov.state, sc = s.screen || { type: "welcome" };
  const key = JSON.stringify([sc, s.paused, s.activity, s.wrapped?.slide, s.quiz?.qid, s.quiz?.phase, s.quiz?.reveal?.answer, s.quiz?.timer?.ends_at, s.quiz?.timer?.running, sc.type === "welcome" ? ov.event.invite_code : null]);
  if (key === lastKey) return updateLive();
  lastKey = key;
  clearInterval(tick); tick = null;
  stage.innerHTML = (SCREENS[sc.type] || SCREENS.welcome)(sc, s) + (s.paused ? `<div class="s-paused"><div><span class="s-eyebrow">Pausa</span><h2 class="serif">Volvemos enseguida</h2></div></div>` : "");
  updateLive();
  countUp();
  if (["award_winner", "podium", "closing"].includes(sc.type) && !s.paused) setTimeout(() => confetti(3200), sc.type === "award_winner" ? 1500 : 600);
  const w = $(".qr-holder", stage);
  if (w && window.QRCode) {
    const url = joinUrl();
    window.QRCode.toCanvas(url, { width: 360, margin: 1, color: { dark: "#252421", light: "#F3EBDD" } }).then((c) => w.appendChild(c)).catch(() => {});
  }
}

// Cifras que suben hasta su valor (Wrapped)
function countUp() {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  $$(".count[data-to]", stage).forEach((el) => {
    const to = Number(el.dataset.to); if (!Number.isFinite(to)) return;
    const dec = !Number.isInteger(to); const t0 = performance.now(), D = 1600;
    const step = (t) => { const k = Math.min(1, (t - t0) / D), e = 1 - Math.pow(1 - k, 3);
      el.textContent = fmt(dec ? Math.round(to * e * 10) / 10 : Math.round(to * e)); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  });
}

function joinUrl() {
  const u = new URL("index.html", location.href);
  if (EV === "test") u.searchParams.set("evento", "test");
  u.hash = "i=" + ov.event.invite_code;
  return u.toString();
}

// Partes que cambian sin rehacer la animación (progreso, respuestas, tiempo)
function updateLive() {
  const s = ov.state;
  const prog = $("[data-live=progress]", stage);
  if (prog) {
    const round = prog.dataset.round;
    const ppl = activePeople();
    const done = ppl.filter((p) => p.submitted.includes(round)).length;
    $(".s-count b", stage).textContent = done;
    $(".s-count span", stage).textContent = `de ${ppl.length}`;
    prog.innerHTML = ppl.map((p) => `<li class="${p.submitted.includes(round) ? "done" : ""}"><span class="dot"></span>${esc(p.name)}</li>`).join("");
  }
  const ans = $("[data-live=answered]", stage);
  if (ans) {
    const ppl = activePeople();
    ans.innerHTML = `<b>${ppl.filter((p) => p.quiz_answered).length}</b> de ${ppl.length} han respondido`;
  }
  const tEl = $("[data-live=timer]", stage);
  if (tEl && !tick) {
    const upd = () => {
      const r = timerRemaining(ov.state.quiz?.timer, serverOffset);
      if (r === null) { tEl.style.display = "none"; return; }
      tEl.style.display = "";
      const d = ov.state.quiz.timer.duration || 30;
      tEl.querySelector("b").textContent = Math.ceil(r);
      tEl.style.setProperty("--p", Math.max(0, Math.min(1, r / d)));
      tEl.classList.toggle("low", r <= 5);
      tEl.classList.toggle("paused", !ov.state.quiz.timer.running);
    };
    upd(); tick = setInterval(upd, 200);
  }
}

const longOpts = (qq) => qq.options.some((o) => String(o).length > 28);
const SCREENS = {
  welcome() {
    return frame("curtain", `
      <div class="s-welcome">
        <div class="tvset">
          <div class="tv-body"><div class="tv-glass">
            <span class="tv-onion">${ICONS.onion}</span>
            <div class="display tv-brand">Cebolla Frita</div>
            <div class="tv-rule"></div>
            <h1 class="display tv-title">The Annual<br>Girls Forecast</h1>
            <span class="tape tv-year">2026/27</span>
          </div>
          <div class="tv-knobs"><i></i><i></i><span></span></div></div>
          <div class="tv-legs"><i></i><i></i></div>
          <span class="star4 st-a">${STAR4}</span>
        </div>
        <div class="join">
          <div class="burst live">${burstSVG("#85896B", 16, .74)}<span class="display">Live<br>Show</span></div>
          <div class="qr-card"><div class="qr-holder"></div>
            <p><b>Escanea, elige tu nombre</b><br>y ponte cómoda.</p></div>
        </div>
      </div>
      <div class="checker cream s-floor"></div>`, { brand: false });
  },
  break() {
    return frame("butter", `<div class="s-center"><span class="s-glasses">${ICONS.glasses}</span>
      <h1 class="s-h1 serif">Estamos en una pausa</h1><p class="s-sub">Rellenad las copas. Seguimos enseguida.</p></div>`);
  },
  intro(sc) {
    const r = ROUNDS[sc.round] || ROUNDS.awards;
    const tone = { awards: "curtain", forecast: "blue", quiz: "cream", wrapped: "olive", capsule: "blue", finale: "curtain" }[sc.round] || "curtain";
    return frame(tone, `
      <div class="s-intro">
        <div class="shard a"></div><div class="shard b"></div>
        <span class="s-round">${icon("onion")} Round ${r.num}</span>
        <h1 class="display titlecard s-intro-title">${esc(r.title)}</h1>
        <div class="tape s-intro-tag">${esc(sc.tagline || r.tagline)}</div>
        <span class="s-intro-ico">${icon(r.icon)}</span>
        <span class="star4 st-a">${STAR4}</span><span class="star4 st-b">${STAR4}</span>
      </div>`);
  },
  progress(sc) {
    const r = ROUNDS[sc.round];
    return frame(sc.round === "capsule" ? "butter" : "cream", `
      <div class="s-progress">
        <div class="left"><span class="s-round">Round ${r.num}</span><h1 class="s-h1 serif">${esc(r.title)}</h1>
          <p class="s-sub">${sc.round === "capsule" ? "Escribiendo en privado. Nadie podrá leerlo hasta diciembre de 2027." : "Votación anónima en curso. Coged el móvil."}</p>
          <div class="s-count"><b>0</b><span>de 0</span></div><p class="s-sub small">${sc.round === "capsule" ? "cápsulas guardadas" : "han terminado de votar"}</p></div>
        <ul class="s-people" data-live="progress" data-round="${sc.round}"></ul>
      </div>`);
  },
  quiz_question(sc, s) {
    const q = s.quiz || {}, qq = q.question;
    if (!qq) return SCREENS.intro({ round: "quiz" });
    return frame("cream", `
      <div class="s-quiz">
        <div class="s-qhead"><span class="s-round">Pregunta ${q.idx + 1} de ${q.total}</span><span class="s-qtype">${esc(quizTypeLabel(qq.type))}</span>
          <div class="s-timer" data-live="timer"><b></b><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="44"/></svg></div></div>
        <h1 class="s-qprompt serif${qq.prompt.length > 90 ? " long" : ""}">${esc(qq.prompt)}</h1>
        <div class="s-opts n${qq.options.length}${longOpts(qq) ? " long" : ""}">${qq.options.map((o, i) => `<div class="s-opt rise d${i}"><span class="lt">${LETTERS[i]}</span><span>${esc(o)}</span></div>`).join("")}</div>
        <p class="s-answered" data-live="answered"></p>
      </div>`);
  },
  quiz_reveal(sc, s) {
    const q = s.quiz || {}, qq = q.question, rv = q.reveal;
    if (!qq || !rv) return SCREENS.quiz_question(sc, s);
    const max = Math.max(...rv.distribution, 1);
    const pct = rv.answered ? Math.round((rv.correct / rv.answered) * 100) : 0;
    return frame("cream", `
      <div class="s-quiz reveal">
        <div class="s-qhead"><span class="s-round">Pregunta ${q.idx + 1} de ${q.total}</span><span class="s-qtype">${esc(quizTypeLabel(qq.type))}</span></div>
        <h1 class="s-qprompt serif small${qq.prompt.length > 90 ? " long" : ""}">${esc(qq.prompt)}</h1>
        <div class="s-opts n${qq.options.length}${longOpts(qq) ? " long" : ""}">${qq.options.map((o, i) => `
          <div class="s-opt ${i === rv.answer ? "correct" : "wrong"}"><span class="lt">${LETTERS[i]}</span><span>${esc(o)}</span>
            <span class="dist"><i style="--w:${(rv.distribution[i] / max) * 100}%"></i><b>${rv.distribution[i]}</b></span></div>`).join("")}</div>
        <div class="s-reveal-foot">
          <div class="s-pct"><b class="serif">${rv.correct}</b><span>de ${rv.answered} ${rv.answered === 1 ? "ha" : "han"} acertado${rv.answered ? ` · ${pct}%` : ""}</span></div>
          ${rv.context ? `<p class="s-context">${esc(rv.context)}${rv.date ? `<span> · ${esc(rv.date)}</span>` : ""}</p>` : ""}
        </div>
      </div>`);
  },
  ranking(sc) {
    const rows = sc.rows || [];
    return frame("cream", `
      <div class="s-ranking"><div class="left"><span class="s-round">${esc(sc.eyebrow || "The WhatsApp Archives")}</span><h1 class="display s-h1">${esc(sc.title || "The WhatsApp Archives")}</h1><span class="crown">${icon("star")}</span></div>
        <ol class="s-rank">${rows.map((r, i) => `<li class="rise d${Math.min(i, 4)} ${r.rank <= 3 ? "top" : ""}"><span class="pos">${r.rank}</span><span class="nm serif">${esc(r.name)}</span><span class="pts">${r.score} <small>${r.score === 1 ? "punto" : "puntos"}</small></span></li>`).join("")}</ol></div>`);
  },
  podium(sc) {
    const rows = (sc.rows || []).filter((r) => r.score > 0);
    if (!rows.length) return SCREENS.ranking(sc);
    const by = (k) => rows.filter((r) => r.rank === k);
    const ranks = [...new Set(rows.map((r) => r.rank))].sort((a, b) => a - b).slice(0, 3);
    const steps = ranks.map((k, i) => ({ k, place: i + 1, names: by(k).map((r) => r.name), score: by(k)[0]?.score }));
    const order = [steps[1], steps[0], steps[2]].filter(Boolean);
    return frame("curtain", `
      <div class="s-podium"><span class="s-round">The WhatsApp Archives · Champions</span>
        <h1 class="display s-h1 cream-t">And the winners are…</h1>
        <div class="pod">${order.map((st) => `<div class="step p${st.place}"><div class="who serif">${esc(joinNames(st.names))}</div><div class="pts">${st.score} ${st.score === 1 ? "punto" : "puntos"}</div><div class="block"><span class="serif">${st.place}</span></div></div>`).join("")}</div>
        ${steps[0] && steps[0].names.length > 1 ? `<p class="s-sub">Empate en lo más alto. Nada de sorteos: compartís corona.</p>` : ""}
      </div>`, { brand: true });
  },
  finale_intro() {
    return frame("curtain", `<div class="s-center"><span class="s-round">The Grand Finale</span>
      <h1 class="display s-mega cream-t">And the<br>winners are…</h1>
      <span class="star4 st-a">${STAR4}</span><span class="star4 st-b">${STAR4}</span></div>`);
  },
  award_title(sc) {
    return frame("curtain", `
      <div class="s-center s-award">
        ${laurel("l")}${laurel("r")}
        <span class="s-round">The 2026 Awards · ${String(sc.idx + 1).padStart(2, "0")}</span>
        <h1 class="display titlecard award-title">${esc(sc.title)}</h1>
        <p class="s-sub">${esc(sc.description || "")}</p>
        <p class="s-drum serif">Y el premio es para…</p>
      </div>`);
  },
  award_winner(sc) {
    const names = sc.winners || [];
    return frame("curtain", `
      <div class="s-center s-award winner ${names.length > 1 ? "multi" : ""}">
        ${laurel("l")}${laurel("r")}
        <span class="s-goes">${names.length > 1 ? "And the award goes to… (empate)" : "And the award goes to…"}</span>
        ${names.length ? `<h1 class="display s-winner ${names.length > 2 ? "many" : names.length > 1 ? "two" : ""}">${esc(joinNames(names))}</h1>`
          : `<h1 class="display s-winner">Desierto</h1>`}
        <div class="ribbon display">${esc(sc.title)}</div>
        <p class="s-sub">${names.length > 1 ? `Empate a ${sc.max} ${sc.max === 1 ? "voto" : "votos"}. Premio compartido.` : names.length ? `${sc.max} de ${sc.total} ${sc.total === 1 ? "voto" : "votos"}` : "Nadie ha recibido votos en esta categoría."}</p>
        <span class="star4 st-a">${STAR4}</span><span class="star4 st-b">${STAR4}</span>
      </div>`);
  },
  forecast_item(sc) {
    const entries = Object.entries(sc.counts || {}).sort((a, b) => b[1] - a[1]);
    const max = Math.max(...entries.map((e) => e[1]), 1);
    return frame("blue", `
      <div class="s-forecast">
        <div class="left"><span class="s-round">The 2027 Forecast · ${String(sc.idx + 1).padStart(2, "0")}</span>
          <h1 class="s-h1 serif">${esc(sc.title)}</h1>
          <div class="s-fwin"><span class="s-eyebrow">${sc.winners?.length > 1 ? "Empate" : "La más votada"}</span><b class="serif">${sc.winners?.length ? esc(joinNames(sc.winners)) : "Sin votos"}</b></div></div>
        <ol class="s-bars">${entries.map(([n, v], i) => `<li style="--d:${i * .12}s"><span class="nm">${esc(n)}</span><span class="bar"><i style="--w:${(v / max) * 100}%"></i></span><b>${v}</b></li>`).join("")}</ol>
      </div>`);
  },
  forecast_summary(sc) {
    const items = sc.items || [];
    return frame("blue", `
      <div class="s-fsum"><span class="s-round">The 2027 Forecast</span><h1 class="s-h1 serif">Lo que dijimos que pasaría</h1>
        <ol>${items.map((it, i) => `<li class="rise d${Math.min(i, 4)}"><span class="q">${esc(it.title)}</span><b class="serif">${it.winners?.length ? esc(joinNames(it.winners)) : "—"}</b></li>`).join("")}</ol>
        <p class="s-note">Guardado hasta diciembre de 2027.</p></div>`);
  },
  wrapped(sc, s) {
    const slides = wrappedSlides(ov.content.wrapped);
    const i = Math.max(0, Math.min(slides.length - 1, s.wrapped?.slide || 0));
    const sl = slides[i];
    return frame(sl.tone, `<div class="wrapped-slide k-${esc(sl.key)}">${sl.html}</div>
      <div class="w-dots">${slides.map((_, k) => `<i class="${k === i ? "on" : ""}"></i>`).join("")}</div>`);
  },
  closing() {
    return frame("curtain", `<div class="s-center s-closing">
      <span class="s-onion">${ICONS.onion}</span>
      <h1 class="serif closing-t">Por otro año de<br><b>Cebolla Frita.</b></h1>
      <div class="tape closing-tape">Nos vemos en el Yearly Forecast 2027.</div>
      <span class="star4 st-a">${STAR4}</span><span class="star4 st-b">${STAR4}</span></div>
      <div class="checker cream s-floor"></div>`, { brand: false });
  },
};

// Pantalla completa con un clic / tecla F
document.addEventListener("keydown", (e) => { if (e.key === "f" || e.key === "F") toggleFs(); });
$("#fs").onclick = toggleFs;
function toggleFs() {
  if (!document.fullscreenElement) document.documentElement.requestFullscreen?.(); else document.exitFullscreen?.();
}
document.addEventListener("fullscreenchange", () => $("#fs").hidden = !!document.fullscreenElement);
let hideT; document.addEventListener("mousemove", () => { document.body.classList.remove("idle"); clearTimeout(hideT); hideT = setTimeout(() => document.body.classList.add("idle"), 2500); });

(async () => {
  if (!configured) { stage.innerHTML = frame("cream", `<div class="s-center"><h1 class="s-h1 serif">Falta configurar Supabase</h1></div>`); return; }
  const { data: { session } } = await client.auth.getSession();
  if (!session) {
    stage.innerHTML = frame("cream", `<div class="s-center"><h1 class="s-h1 serif">Inicia sesión primero</h1>
      <p class="s-sub">Abre el panel de anfitriona en este mismo navegador, entra, y vuelve a esta pestaña.</p></div>`);
    setTimeout(() => location.reload(), 5000);
    return;
  }
  await refresh();
  watchState(client, EV, refresh, { pollMs: 1500 });
})();
