// FRIENDSHIP WRAPPED 2026 · diapositivas generadas a partir de los datos
// (content.wrapped). Nada se inventa: si falta un dato, la diapositiva no sale.
import { esc, fmt, icon, ICONS, joinNames } from "./core.js";

const MONTHS = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
const MONTHS_LONG = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

const sorted = (obj) => Object.entries(obj || {}).sort((a, b) => b[1] - a[1]);

function rankingHTML(entries, unit) {
  const max = Math.max(...entries.map((e) => e[1]), 1);
  let prev = null, rank = 0;
  return `<ol class="w-rank">${entries.map(([n, v], i) => {
    if (v !== prev) { rank = i + 1; prev = v; }
    return `<li style="--d:${i * 0.18}s"><span class="pos">${rank}</span><span class="nm">${esc(n)}</span>
      <span class="bar"><i style="--w:${(v / max) * 100}%"></i></span><span class="val">${fmt(v)}<small> ${unit}</small></span></li>`;
  }).join("")}</ol>`;
}

function topOf(obj) {
  const e = sorted(obj);
  if (!e.length) return null;
  const top = e.filter((x) => x[1] === e[0][1]).map((x) => x[0]);
  return { names: top, value: e[0][1] };
}

// Devuelve [{key, title, tone, html}]
export function wrappedSlides(w) {
  if (!w || !w.total_messages) {
    return [{ key: "empty", title: "Sin datos", tone: "cream", html: `<div class="w-center"><h2 class="w-h">Faltan los datos de Wrapped</h2><p class="w-sub">Cárgalos desde el panel (Contenido → wrapped).</p></div>` }];
  }
  const S = [];
  const period = w.period || "1 de enero – 5 de diciembre de 2026";
  const add = (key, title, tone, html) => S.push({ key, title, tone, html });

  add("open", "Portada", "burgundy", `
    <div class="w-center">
      <span class="w-eyebrow">Cebolla Frita presenta</span>
      <h1 class="w-mega serif">Friendship<br><em>Wrapped</em> 2026</h1>
      <p class="w-sub">El grupo, en datos. Del ${esc(period.replace(/^del?\s*/i, ""))}.</p>
    </div>`);

  add("total", "Mensajes totales", "cream", `
    <div class="w-center">
      <span class="w-eyebrow">Este año el grupo ha enviado</span>
      <div class="w-giant count" data-to="${w.total_messages}">${fmt(w.total_messages)}</div>
      <p class="w-say serif">mensajes.</p>
      <p class="w-note">${esc(period)}</p>
    </div>`);

  if (w.avg_per_day) add("avg", "Media diaria", "butter", `
    <div class="w-split">
      <div><span class="w-eyebrow">Eso es una media de</span><div class="w-giant count" data-to="${w.avg_per_day}">${fmt(w.avg_per_day)}</div><p class="w-say serif">mensajes al día.</p></div>
      <p class="w-aside">Todos los días. Sin festivos. ${w.days ? `Durante ${fmt(w.days)} días.` : ""}</p>
    </div>`);

  const msg = sorted(w.messages_by_person);
  if (msg.length) add("rank", "Ranking de mensajes", "cream", `
    <div class="w-col"><span class="w-eyebrow">Ranking de mensajes</span><h2 class="w-h serif">¿Quién sostiene el grupo?</h2>${rankingHTML(msg, "mensajes")}</div>`);

  const tm = topOf(w.messages_by_person);
  if (tm) {
    const share = w.total_messages ? Math.round((tm.value / w.total_messages) * 100) : null;
    add("top", "La más activa", "burgundy", `
      <div class="w-center">
        <span class="w-eyebrow">La más activa del grupo</span>
        <h1 class="w-name serif">${esc(joinNames(tm.names))}</h1>
        <p class="w-sub">${fmt(tm.value)} mensajes${share ? ` · el ${share}% de todo lo que se ha dicho aquí` : ""}.</p>
        <span class="w-star">${ICONS.sparkle}</span>
      </div>`);
  }

  const au = sorted(w.audios_by_person);
  if (au.length) add("audios", "Ranking de audios", "blue", `
    <div class="w-col"><span class="w-eyebrow">${w.audios ? `${fmt(w.audios)} audios en total` : "Audios"}</span>
      <h2 class="w-h serif">The Podcast Ranking</h2>${rankingHTML(au, "audios")}</div>`);

  if (w.stickers_top || w.stickers) add("stickers", "Stickers", "butter", `
    <div class="w-split">
      <div><span class="w-eyebrow">Stickers enviados</span><div class="w-giant">${fmt(w.stickers)}</div></div>
      ${w.stickers_top ? `<div class="w-award"><span class="w-eyebrow">Reina de los stickers</span><b class="serif">${esc(w.stickers_top.name)}</b><span>${fmt(w.stickers_top.value)} stickers</span>
        ${w.stickers && w.stickers_top.value ? `<small>${Math.round((w.stickers_top.value / w.stickers) * 100)}% del total</small>` : ""}</div>` : ""}
    </div>`);

  if (w.images || w.videos) add("images", "Fotos y vídeos", "cream", `
    <div class="w-trio">
      ${w.images ? `<div><div class="w-big">${fmt(w.images)}</div><span>imágenes</span></div>` : ""}
      ${w.videos ? `<div><div class="w-big">${fmt(w.videos)}</div><span>vídeos</span></div>` : ""}
      ${w.audios ? `<div><div class="w-big">${fmt(w.audios)}</div><span>audios</span></div>` : ""}
    </div>
    ${w.images_top ? `<p class="w-foot">La que más fotos ha compartido: <b>${esc(w.images_top.name)}</b>, con ${fmt(w.images_top.value)}.</p>` : ""}`);

  if (Array.isArray(w.monthly) && w.monthly.length === 12) {
    const max = Math.max(...w.monthly);
    add("monthly", "Actividad mensual", "cream", `
      <div class="w-col"><span class="w-eyebrow">Mensajes por mes</span><h2 class="w-h serif">Así ha sonado el año</h2>
        <div class="w-chart">${w.monthly.map((v, i) => `<div class="m ${v === max ? "max" : ""}" style="--h:${(v / max) * 100}%;--d:${i * 0.07}s">
          <span class="v">${fmt(v)}</span><i></i><span class="l">${MONTHS[i]}</span></div>`).join("")}</div>
        ${w.monthly_note ? `<p class="w-note">${esc(w.monthly_note)}</p>` : ""}
      </div>`);
  }

  if (w.top_month) {
    const idx = MONTHS_LONG.indexOf(String(w.top_month).toLowerCase());
    const val = idx >= 0 && w.monthly ? w.monthly[idx] : null;
    add("tmonth", "Mes más activo", "olive", `
      <div class="w-center"><span class="w-eyebrow">El mes más intenso</span>
        <h1 class="w-mega serif"><em>${esc(w.top_month)}</em></h1>
        ${val ? `<p class="w-sub">${fmt(val)} mensajes en un solo mes.</p>` : ""}</div>`);
  }

  if (w.top_day) add("tday", "Día más activo", "burgundy", `
    <div class="w-center"><span class="w-eyebrow">El día que el grupo ardió</span>
      <div class="w-date serif">${esc(w.top_day.label)}</div>
      <p class="w-sub">${fmt(w.top_day.value)} mensajes en 24 horas.</p>
      <p class="w-note">¿Alguien se acuerda de qué pasó?</p></div>`);

  if (w.top_hour) add("thour", "Hora más activa", "blue", `
    <div class="w-center"><span class="w-eyebrow">La hora punta</span>
      <div class="w-clock serif">${esc(w.top_hour.label)}</div>
      <p class="w-sub">${fmt(w.top_hour.value)} mensajes enviados a esta hora a lo largo del año.</p></div>`);

  if (w.night || w.morning) add("nightday", "Madrugadoras y trasnochadoras", "ink", `
    <div class="w-duo">
      ${w.morning ? `<div class="sun"><span class="w-eyebrow">La madrugadora</span><b class="serif">${esc(w.morning.name)}</b><span>${fmt(w.morning.value)} mensajes ${esc(w.morning.label || "entre las 05:00 y las 09:00")}</span></div>` : ""}
      ${w.night ? `<div class="moon"><span class="w-eyebrow">La trasnochadora</span><b class="serif">${esc(w.night.name)}</b><span>${fmt(w.night.value)} mensajes ${esc(w.night.label || "entre medianoche y las 05:00")}</span></div>` : ""}
    </div>`);

  if (Array.isArray(w.emojis) && w.emojis.length) add("emojis", "Emojis", "cream", `
    <div class="w-col"><span class="w-eyebrow">Los emojis del año</span>
      <div class="w-emojis">${w.emojis.slice(0, 8).map((e, i) => `<div class="e ${i === 0 ? "first" : ""}" style="--d:${i * 0.12}s"><span class="em">${esc(e.e)}</span><span class="n">${fmt(e.n)}</span></div>`).join("")}</div></div>`);

  // Destacados individuales: solo datos reales del archivo.
  const people = msg.map(([n]) => n);
  const rankIn = (obj, n) => { const e = sorted(obj); const i = e.findIndex((x) => x[0] === n); return i < 0 ? null : e.filter((x) => x[1] > e[i][1]).length + 1; };
  for (const n of people) {
    const facts = [];
    const m = w.messages_by_person?.[n];
    if (m != null) facts.push([fmt(m), "mensajes", `nº ${rankIn(w.messages_by_person, n)} del grupo`]);
    const a = w.audios_by_person?.[n];
    if (a != null) facts.push([fmt(a), "audios", `nº ${rankIn(w.audios_by_person, n)} en audios`]);
    const badges = [];
    if (tm && tm.names.includes(n)) badges.push("La más activa");
    const ta = topOf(w.audios_by_person); if (ta && ta.names.includes(n)) badges.push("Reina del audio");
    if (w.stickers_top?.name === n) badges.push(`${fmt(w.stickers_top.value)} stickers`);
    if (w.images_top?.name === n) badges.push(`${fmt(w.images_top.value)} imágenes`);
    if (w.morning?.name === n) badges.push("Madrugadora oficial");
    if (w.night?.name === n) badges.push("Trasnochadora oficial");
    for (const b of (w.highlights?.[n] || [])) badges.push(b);
    add("p-" + n, `Wrapped de ${n}`, ["cream", "butter", "blue", "olive", "burgundy", "cream", "butter"][people.indexOf(n) % 7], `
      <div class="w-person">
        <div class="left"><span class="w-eyebrow">Tu Wrapped</span><h1 class="w-name serif">${esc(n)}</h1>
          ${badges.length ? `<div class="badges">${badges.map((b) => `<span>${esc(b)}</span>`).join("")}</div>` : ""}</div>
        <div class="right">${facts.map(([v, u, r]) => `<div class="fact"><b class="serif">${v}</b><span>${u}</span><small>${esc(r)}</small></div>`).join("")}</div>
      </div>`);
  }

  add("close", "Cierre", "burgundy", `
    <div class="w-center"><span class="w-onion">${ICONS.onion}</span>
      <h1 class="w-mega serif">Gracias por<br><em>otro año de chat</em></h1>
      <p class="w-sub">${fmt(w.total_messages)} mensajes después, seguimos aquí.</p></div>`);
  return S;
}
