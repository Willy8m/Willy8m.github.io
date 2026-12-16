import * as W from './weather.js';
import { iconSvg } from './icons.js';

const $ = (id) => document.getElementById(id);
const LS = { unit: 'skyline.unit', places: 'skyline.places', last: 'skyline.last' };
const DEFAULT_PLACE = { name: 'Lisbon, Portugal', lat: 38.7167, lon: -9.1333 };

const load = (k, fallback) => {
  try { const v = JSON.parse(localStorage.getItem(k)); return v ?? fallback; } catch { return fallback; }
};
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } };

const state = {
  unit: load(LS.unit, 'C') === 'F' ? 'F' : 'C',
  places: load(LS.places, []),
  // A shared link (#lat,lon,name) wins over the last place viewed.
  place: W.parsePlaceHash(location.hash) || load(LS.last, null) || DEFAULT_PLACE,
  data: null,
  air: null, // current air quality for the shown place, or null if unavailable
  temps: {}, // placeKey -> current temp (C) for chips
  hours: [],
  day: 0, // selected day in the 7-day list; 0 = "next 24 hours"
  fetchedAt: 0,
};

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function getJSON(url, signal) {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/* ---------- status ---------- */
function setStatus(msg, { error = false, retry = null } = {}) {
  const el = $('status');
  el.className = 'status' + (error ? ' error' : '');
  el.textContent = msg || '';
  if (retry) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = 'Try again';
    b.addEventListener('click', () => loadPlace(retry));
    el.append(b);
  }
}

/* ---------- loading weather ---------- */
let forecastCtl;
/** Air quality is a nice-to-have: any failure just shows "–". */
async function loadAir(place, signal) {
  try {
    const d = await getJSON(W.airQualityUrl(place.lat, place.lon), signal);
    return d.current?.european_aqi == null ? null : d.current;
  } catch { return null; }
}
async function loadPlace(place) {
  const same = state.data && W.placeKey(place) === W.placeKey(state.place);
  forecastCtl?.abort();
  const ctl = (forecastCtl = new AbortController());
  document.querySelectorAll('.card').forEach((c) => c.classList.add('skeleton'));
  setStatus(state.data && same ? '' : `Loading weather for ${place.name}…`);
  try {
    const [data, air] = await Promise.all([
      getJSON(W.forecastUrl(place.lat, place.lon), ctl.signal),
      loadAir(place, ctl.signal),
    ]);
    // Only commit the place once its forecast arrived, so the page never mixes two places.
    if (!same) state.day = 0;
    state.place = place;
    state.data = data;
    state.air = air;
    state.fetchedAt = Date.now();
    save(LS.last, place);
    syncHash();
    if (state.day >= (data.daily?.time.length || 0)) state.day = 0;
    state.temps[W.placeKey(place)] = data.current.temperature_2m;
    setStatus('');
    render();
  } catch (e) {
    if (e.name === 'AbortError') return;
    const why = navigator.onLine ? e.message : 'you appear to be offline';
    setStatus(`Couldn't load the forecast for ${place.name} (${why}).`, { error: true, retry: place });
  } finally {
    if (forecastCtl === ctl) document.querySelectorAll('.card').forEach((c) => c.classList.remove('skeleton'));
  }
}

/* ---------- shareable link ---------- */
function syncHash() {
  const h = W.placeHash(state.place);
  if (location.hash !== h) history.replaceState(null, '', h);
}
window.addEventListener('hashchange', () => {
  const p = W.parsePlaceHash(location.hash);
  if (p && W.placeKey(p) !== W.placeKey(state.place)) loadPlace(p);
});
$('share').addEventListener('click', async () => {
  const url = location.href.split('#')[0] + W.placeHash(state.place);
  const title = `${state.place.name} weather — Skyline`;
  if (navigator.share && window.matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ title, url }); } catch { /* cancelled */ }
    return;
  }
  try {
    await navigator.clipboard.writeText(url);
    flash('Link copied — anyone who opens it sees this place.');
  } catch {
    flash(`Copy this link: ${url}`);
  }
});
let flashTimer;
function flash(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => { t.hidden = true; }, 3500);
}

/* ---------- rendering ---------- */
function render() {
  const d = state.data;
  if (!d) return;
  const u = state.unit;
  const cur = d.current;
  const desc = W.describeCode(cur.weather_code);
  const today = d.daily;

  const skyKind = { clear: 'clear', partly: 'clear', cloud: 'cloud', fog: 'cloud', drizzle: 'rain', rain: 'rain', snow: 'snow', storm: 'storm' }[desc.kind];
  document.body.dataset.sky = cur.is_day ? `${skyKind}-day` : 'clear-night';

  $('hint').hidden = state.places.length > 0;
  $('hero').hidden = $('hourlyCard').hidden = $('dailyCard').hidden = false;
  $('placeName').textContent = state.place.name;
  $('localTime').textContent = `${W.fmtLongDate(cur.time)} local time`;
  $('heroIcon').innerHTML = iconSvg(desc.kind, cur.is_day, 96);
  $('temp').textContent = W.fmtTemp(cur.temperature_2m, u);
  $('cond').textContent = desc.label;
  $('feels').textContent = `Feels like ${W.fmtTemp(cur.apparent_temperature, u)} · H ${W.fmtTemp(today.temperature_2m_max[0], u)} L ${W.fmtTemp(today.temperature_2m_min[0], u)}`;
  document.title = `${W.fmtTemp(cur.temperature_2m, u)} ${state.place.name} — Skyline`;

  const uv = today.uv_index_max?.[0];
  const stats = [
    ['Humidity', `${Math.round(cur.relative_humidity_2m)}%`],
    ['Wind', `${W.fmtWind(cur.wind_speed_10m, u)} <small>${W.compass(cur.wind_direction_10m)}</small>`],
    ['Precipitation', W.fmtPrecip(cur.precipitation, u)],
    ['Pressure', `${Math.round(cur.pressure_msl)} hPa`],
    ['Air quality', state.air ? `${Math.round(state.air.european_aqi)} <small>${W.aqiLabel(state.air.european_aqi)}</small>` : '–'],
    ['UV index', uv == null ? '–' : `${Math.round(uv)} <small>${W.uvLabel(uv)}</small>`],
    ['Sunrise', W.fmtClock(today.sunrise?.[0])],
    ['Sunset', W.fmtClock(today.sunset?.[0])],
  ];
  $('stats').innerHTML = stats.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');

  const isSaved = state.places.some((p) => W.placeKey(p) === W.placeKey(state.place));
  $('star').setAttribute('aria-pressed', String(isSaved));
  $('star').setAttribute('aria-label', isSaved ? 'Remove from saved places' : 'Save this place');
  $('star').title = isSaved ? 'Remove from saved places' : 'Save this place';

  renderHours();

  $('days').innerHTML = W.dailyRows(today).map((r, i) => {
    const dd = W.describeCode(r.code);
    const label = i === 0 ? 'Today: show the next 24 hours' : `Show hourly forecast for ${W.longDayName(r.date)}`;
    return `<li><button type="button" class="day" data-day="${i}" aria-pressed="${i === state.day}" title="${label}"><span class="d">${r.name}</span>${iconSvg(dd.kind, 1, 32)}
      <span class="lo"><span class="sr-only">Low </span>${W.fmtTemp(r.min, u)}</span>
      <span class="bar" aria-hidden="true"><span style="left:${(r.from * 100).toFixed(1)}%;right:${((1 - r.to) * 100).toFixed(1)}%"></span></span>
      <span class="hi"><span class="sr-only">High </span>${W.fmtTemp(r.max, u)}</span>
      <span class="pop">${r.pop ? r.pop + '%' : ''}</span><span class="sr-only">${dd.label}${r.pop ? `, ${r.pop}% chance of precipitation` : ''}</span></button></li>`;
  }).join('');

  renderPlaces();
}

/** Hourly strip + chart: next 24h (day 0) or the selected day's 00–23h. */
const hourLabel = (h, i) => (state.day === 0 && i === 0 ? 'Now' : W.fmtHour(h.time));
function renderHours() {
  const d = state.data;
  const u = state.unit;
  const date = d.daily.time[state.day];
  state.hours = state.day === 0 ? W.nextHours(d.hourly, d.current.time, 24) : W.dayHours(d.hourly, date);
  $('hourlyTitle').innerHTML = state.day === 0
    ? 'Next 24 hours <span class="muted small">temperature &amp; chance of rain</span>'
    : `${esc(W.longDayName(date))} <span class="muted small">hour by hour</span> <button type="button" class="link" id="backNow">Back to next 24 h</button>`;
  $('hours').innerHTML = state.hours.map((h, i) => {
    const hd = W.describeCode(h.code);
    return `<li><div class="h">${hourLabel(h, i)}</div>${iconSvg(hd.kind, h.isDay, 32)}
      <div class="t">${W.fmtTemp(h.temp, u)}</div><div class="pop">${h.pop ? h.pop + '%' : ''}</div>
      <span class="sr-only">${hd.label}${h.pop ? `, ${h.pop}% chance of precipitation` : ''}</span></li>`;
  }).join('');
  $('hours').classList.toggle('day-view', state.day !== 0);
  $('hours').scrollLeft = 0;
  drawChart();
  hideHover();
}

function selectDay(i) {
  state.day = i;
  document.querySelectorAll('#days .day').forEach((b) => b.setAttribute('aria-pressed', String(+b.dataset.day === i)));
  renderHours();
}
$('days').addEventListener('click', (e) => {
  const b = e.target.closest('[data-day]');
  if (!b) return;
  const i = +b.dataset.day;
  selectDay(i === state.day ? 0 : i);
  if (window.matchMedia('(max-width: 620px)').matches) $('hourlyCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
});
$('hourlyCard').addEventListener('click', (e) => {
  if (e.target.closest('#backNow')) { selectDay(0); $('days').querySelector('[data-day="0"]')?.focus(); }
});

/* ---------- 24h chart (single series: no legend, title names it) ---------- */
function drawChart() {
  const svg = $('chart');
  const wrap = $('chartWrap');
  const hours = state.hours;
  if (!hours.length) return;
  const width = wrap.clientWidth || 600;
  const height = wrap.clientHeight || 140;
  const padX = 14, labelH = 18;
  const vals = hours.map((h) => (state.unit === 'F' ? W.cToF(h.temp) : h.temp));
  const g = W.lineGeometry(vals, { width: width - padX * 2, height: height - labelH, padTop: 22, padBottom: 6 });
  const pts = g.points.map((p) => ({ x: p.x + padX, y: p.y }));
  const base = height - labelH;
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);

  const iMax = vals.indexOf(g.max), iMin = vals.indexOf(g.min);
  const valLabel = (i, above) =>
    `<text class="val" x="${pts[i].x}" y="${pts[i].y + (above ? -8 : 16)}" text-anchor="${i === 0 ? 'start' : i === pts.length - 1 ? 'end' : 'middle'}">${Math.round(vals[i])}°</text>`;
  const ticks = hours.map((h, i) => (i % 6 === 0 ? `<text class="lbl" x="${pts[i].x}" y="${height - 3}" text-anchor="${i === 0 ? 'start' : 'middle'}">${hourLabel(h, i)}</text>` : '')).join('');
  // Chance of precipitation as faint bars along the baseline (max 40% of plot height).
  const barW = Math.max(2, Math.min(10, (g.step || 10) * 0.6));
  const bars = hours.map((h, i) => {
    if (!h.pop) return '';
    const bh = (h.pop / 100) * (base * 0.4);
    return `<rect class="pop-bar" x="${(pts[i].x - barW / 2).toFixed(1)}" y="${(base - bh).toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" rx="1.5"/>`;
  }).join('');
  const line = W.pathFrom(pts);
  svg.innerHTML = `<desc id="chartDesc">Hourly temperature, from ${Math.round(g.min)}° to ${Math.round(g.max)}°</desc>
    <line class="grid" x1="0" x2="${width}" y1="${base}" y2="${base}"/>
    ${bars}
    <path class="area" d="${line} L${pts.at(-1).x} ${base} L${pts[0].x} ${base} Z"/>
    <path class="line" d="${line}"/>
    ${valLabel(iMax, true)}${iMin !== iMax ? valLabel(iMin, pts[iMin].y + 16 > base - 2) : ''}
    ${ticks}
    <g id="hover" visibility="hidden"><line class="cross" y1="0" y2="${base}"/><circle class="dot" r="5"/></g>`;
  svg.setAttribute('aria-label', `Temperature ${state.day === 0 ? 'over the next 24 hours' : 'on ' + W.longDayName(state.data.daily.time[state.day])}, from ${Math.round(g.min)}° to ${Math.round(g.max)}°`);
  svg._pts = pts;
  svg._vals = vals;
}

function chartHover(clientX) {
  const svg = $('chart');
  const pts = svg._pts;
  if (!pts) return;
  const rect = svg.getBoundingClientRect();
  const x = clientX - rect.left;
  let i = 0;
  for (let k = 1; k < pts.length; k++) if (Math.abs(pts[k].x - x) < Math.abs(pts[i].x - x)) i = k;
  showHover(i);
}
let hoverIdx = -1;
function showHover(i) {
  const svg = $('chart');
  const p = svg._pts[i];
  const h = state.hours[i];
  hoverIdx = i;
  const hov = svg.querySelector('#hover');
  hov.setAttribute('visibility', 'visible');
  hov.querySelector('line').setAttribute('x1', p.x);
  hov.querySelector('line').setAttribute('x2', p.x);
  hov.querySelector('circle').setAttribute('cx', p.x);
  hov.querySelector('circle').setAttribute('cy', p.y);
  const tip = $('tip');
  tip.hidden = false;
  tip.innerHTML = `${hourLabel(h, i)} · <b>${W.fmtTemp(h.temp, state.unit)}</b> · ${W.describeCode(h.code).label}${h.pop ? ` · ${h.pop}%` : ''}`;
  const w = $('chartWrap').clientWidth;
  const half = tip.offsetWidth / 2;
  tip.style.left = `${Math.min(Math.max(p.x, half), w - half)}px`;
  tip.style.top = `${p.y < 50 ? p.y + 14 : p.y - 46}px`;
}
function hideHover() {
  hoverIdx = -1;
  $('tip').hidden = true;
  $('chart').querySelector('#hover')?.setAttribute('visibility', 'hidden');
}

/* ---------- saved places ---------- */
function renderPlaces() {
  const ul = $('places');
  const curKey = W.placeKey(state.place);
  ul.innerHTML = state.places.map((p, i) => {
    const k = W.placeKey(p);
    const t = state.temps[k];
    return `<li class="chip${k === curKey ? ' active' : ''}">
      <button type="button" data-go="${i}" ${k === curKey ? 'aria-current="true"' : ''}>${esc(p.name.split(',')[0])} ${t != null ? `<span class="chip-temp">${W.fmtTemp(t, state.unit)}</span>` : ''}</button>
      <button type="button" class="x" data-del="${i}" aria-label="Remove ${esc(p.name)}">×</button></li>`;
  }).join('');
}

async function refreshChipTemps() {
  const missing = state.places.filter((p) => state.temps[W.placeKey(p)] == null);
  await Promise.all(missing.map(async (p) => {
    try {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${p.lat.toFixed(4)}&longitude=${p.lon.toFixed(4)}&current=temperature_2m`;
      const d = await getJSON(url);
      state.temps[W.placeKey(p)] = d.current.temperature_2m;
    } catch { /* chip just shows no temp */ }
  }));
  renderPlaces();
}

$('places').addEventListener('click', (e) => {
  const go = e.target.closest('[data-go]');
  const del = e.target.closest('[data-del]');
  if (go) loadPlace(state.places[+go.dataset.go]);
  if (del) {
    state.places.splice(+del.dataset.del, 1);
    save(LS.places, state.places);
    if (state.data) render(); else renderPlaces();
  }
});

$('star').addEventListener('click', () => {
  const k = W.placeKey(state.place);
  const idx = state.places.findIndex((p) => W.placeKey(p) === k);
  if (idx >= 0) state.places.splice(idx, 1);
  else state.places.push({ ...state.place });
  save(LS.places, state.places);
  render();
});

/* ---------- units ---------- */
function setUnit(u) {
  state.unit = u;
  save(LS.unit, u);
  document.querySelectorAll('.units button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.unit === u)));
  render();
}
document.querySelectorAll('.units button').forEach((b) => b.addEventListener('click', () => setUnit(b.dataset.unit)));

/* ---------- search ---------- */
const q = $('q');
const list = $('suggest');
let results = [];
let active = -1;
let searchTimer, searchCtl;
let searchedTerm = '';

function openList(open) {
  list.hidden = !open;
  q.setAttribute('aria-expanded', String(open));
  if (!open) { active = -1; q.removeAttribute('aria-activedescendant'); }
}
function renderSuggest(msg) {
  if (msg) { list.innerHTML = `<li class="empty">${esc(msg)}</li>`; openList(true); return; }
  list.innerHTML = results.map((r, i) => {
    const [name, ...rest] = W.placeLabel(r).split(', ');
    return `<li role="option" id="opt${i}" data-i="${i}" aria-selected="${i === active}">${esc(name)} <small>${esc(rest.join(', '))}</small></li>`;
  }).join('');
  openList(results.length > 0);
  if (active >= 0) q.setAttribute('aria-activedescendant', `opt${active}`);
}
function choose(i) {
  const r = results[i];
  if (!r) return;
  openList(false);
  q.value = '';
  q.blur();
  loadPlace({ name: W.placeLabel(r), lat: r.latitude, lon: r.longitude });
}
async function runSearch(term) {
  searchCtl?.abort();
  searchCtl = new AbortController();
  try {
    const d = await getJSON(W.geocodeUrl(term), searchCtl.signal);
    results = d.results || [];
    searchedTerm = term;
    active = results.length ? 0 : -1;
    results.length ? renderSuggest() : renderSuggest(`No places found for “${term}”.`);
    return true;
  } catch (e) {
    if (e.name !== 'AbortError') renderSuggest('Search is unavailable right now.');
    return false;
  }
}
q.addEventListener('input', () => {
  clearTimeout(searchTimer);
  const term = q.value.trim();
  if (term.length < 2) { results = []; searchedTerm = ''; openList(false); return; }
  searchTimer = setTimeout(() => runSearch(term), 250);
});
q.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    if (!results.length) return;
    e.preventDefault();
    active = (active + (e.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length;
    renderSuggest();
  } else if (e.key === 'Escape') {
    openList(false);
  }
});
$('searchForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const term = q.value.trim();
  if (term.length < 2) return;
  // Enter pressed before the debounced search finished: search now, then take the top match.
  if (term !== searchedTerm) {
    clearTimeout(searchTimer);
    runSearch(term).then((ok) => { if (ok && results.length && q.value.trim() === term) choose(0); });
    return;
  }
  if (results.length) choose(Math.max(active, 0));
});
list.addEventListener('mousedown', (e) => {
  const li = e.target.closest('[data-i]');
  if (li) { e.preventDefault(); choose(+li.dataset.i); }
});
q.addEventListener('blur', () => setTimeout(() => openList(false), 120));

/* ---------- geolocation ---------- */
$('locate').addEventListener('click', () => {
  if (!navigator.geolocation) { setStatus('Location is not supported in this browser — try searching instead.', { error: true }); return; }
  const btn = $('locate');
  btn.classList.add('busy');
  navigator.geolocation.getCurrentPosition(async (pos) => {
    const { latitude: lat, longitude: lon } = pos.coords;
    let name = 'My location';
    try {
      const r = await getJSON(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=en`);
      const n = [r.city || r.locality, r.countryName].filter(Boolean).join(', ');
      if (n) name = n;
    } catch { /* keep generic name */ }
    btn.classList.remove('busy');
    loadPlace({ name, lat, lon });
  }, (err) => {
    btn.classList.remove('busy');
    setStatus(err.code === 1 ? 'Location permission was denied — search for a city instead.' : 'Could not get your location.', { error: true });
  }, { timeout: 10000, maximumAge: 600000 });
});

/* ---------- chart interaction ---------- */
const wrap = $('chartWrap');
wrap.addEventListener('pointermove', (e) => chartHover(e.clientX));
wrap.addEventListener('pointerdown', (e) => chartHover(e.clientX));
wrap.addEventListener('pointerleave', hideHover);
wrap.addEventListener('keydown', (e) => {
  const n = state.hours.length;
  if (!n) return;
  let i = hoverIdx;
  if (e.key === 'ArrowRight') i = i < 0 ? 0 : Math.min(n - 1, i + 1);
  else if (e.key === 'ArrowLeft') i = i < 0 ? n - 1 : Math.max(0, i - 1);
  else if (e.key === 'Home') i = 0;
  else if (e.key === 'End') i = n - 1;
  else if (e.key === 'Escape') { hideHover(); return; }
  else return;
  e.preventDefault();
  showHover(i);
});
wrap.addEventListener('blur', hideHover);
let resizeRaf;
new ResizeObserver(() => { cancelAnimationFrame(resizeRaf); resizeRaf = requestAnimationFrame(() => { if (state.hours.length) { drawChart(); hideHover(); } }); }).observe(wrap);

/* ---------- boot ---------- */
document.querySelectorAll('.units button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.unit === state.unit)));
renderPlaces();
loadPlace(state.place);
refreshChipTemps();
// Refresh every 15 minutes while the tab is visible, and on return to a tab left open for longer.
const STALE_MS = 15 * 60 * 1000;
function refreshIfStale() {
  if (document.hidden || Date.now() - state.fetchedAt < STALE_MS) return;
  state.temps = {};
  loadPlace(state.place).then(refreshChipTemps);
}
setInterval(refreshIfStale, 60 * 1000);
document.addEventListener('visibilitychange', refreshIfStale);
