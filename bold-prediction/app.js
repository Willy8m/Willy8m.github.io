import { predict, severityAt, measure, clamp } from './logic.js';

const $ = (id) => document.getElementById(id);
const STEPS = ['photo', 'mark', 'quiz', 'result'];
const POINTS = [
  { key: 'hairline', label: 'Hairline centre', color: '#f08158', hint: 'Tap the middle of your hairline, right above your nose.' },
  { key: 'temple', label: 'Temple corner', color: '#e8b931', hint: 'Tap the corner where your hairline turns at one temple (either side).' },
  { key: 'brow', label: 'Between brows', color: '#4cb6e0', hint: 'Tap the point between your eyebrows.' },
  { key: 'chin', label: 'Chin', color: '#7bd389', hint: 'Tap the bottom of your chin.' },
];

const state = { photo: null, points: {}, answers: null, cursor: null, dragging: null, flip: false };
let stream = null;

/* ---------- navigation ---------- */
function show(step) {
  for (const s of STEPS) $('step-' + s).hidden = s !== step;
  const idx = STEPS.indexOf(step);
  document.querySelectorAll('.steps li').forEach((li, i) => {
    if (i === idx) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
    li.classList.toggle('done', i < idx);
  });
  const h = $('step-' + step).querySelector('h1, h2');
  if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); }
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/* ---------- photo ---------- */
const MAX_SIDE = 1000;
function toPhotoCanvas(src, w, h, mirror) {
  const k = Math.min(1, MAX_SIDE / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.round(w * k); c.height = Math.round(h * k);
  const ctx = c.getContext('2d');
  if (mirror) { ctx.translate(c.width, 0); ctx.scale(-1, 1); }
  ctx.drawImage(src, 0, 0, c.width, c.height);
  return c;
}

function setPhoto(canvas) {
  state.photo = canvas;
  state.points = {};
  state.cursor = { x: canvas.width / 2, y: canvas.height / 2 };
  const mc = $('markCanvas');
  mc.width = canvas.width; mc.height = canvas.height;
  drawMark();
  show('mark');
}

$('useCam').addEventListener('click', async () => {
  $('photoMsg').textContent = '';
  if (!navigator.mediaDevices?.getUserMedia) { $('photoMsg').textContent = 'No camera available here — upload a photo instead.'; return; }
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 } }, audio: false });
    const v = $('video');
    v.srcObject = stream;
    await v.play();
    $('cameraBox').hidden = false;
    $('photoChoices').hidden = true;
    $('snap').focus();
  } catch (e) {
    $('photoMsg').textContent = 'Camera blocked or unavailable — you can upload a photo instead.';
  }
});
function stopCam() {
  if (stream) stream.getTracks().forEach((t) => t.stop());
  stream = null;
  $('cameraBox').hidden = true;
  $('photoChoices').hidden = false;
}
$('cancelCam').addEventListener('click', stopCam);
$('snap').addEventListener('click', () => {
  const v = $('video');
  if (!v.videoWidth) return;
  const c = toPhotoCanvas(v, v.videoWidth, v.videoHeight, true);
  stopCam();
  setPhoto(c);
});
$('uploadLabel').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('file').click(); }
});
$('file').addEventListener('change', (e) => {
  const f = e.target.files?.[0];
  e.target.value = '';
  if (!f) return;
  const url = URL.createObjectURL(f);
  const img = new Image();
  img.onload = () => { URL.revokeObjectURL(url); setPhoto(toPhotoCanvas(img, img.naturalWidth, img.naturalHeight, false)); };
  img.onerror = () => { URL.revokeObjectURL(url); $('photoMsg').textContent = 'That file could not be opened as an image.'; };
  img.src = url;
});
$('skipPhoto').addEventListener('click', () => { state.photo = null; state.points = {}; show('quiz'); });

/* ---------- marking ---------- */
function nextPoint() { return POINTS.find((p) => !state.points[p.key]); }

function drawMark() {
  const c = $('markCanvas');
  const ctx = c.getContext('2d');
  ctx.drawImage(state.photo, 0, 0);
  const u = Math.max(c.width, c.height) / 400; // ~1 css-ish unit
  const { hairline, temple, brow, chin } = state.points;
  ctx.lineWidth = 2 * u;
  ctx.setLineDash([6 * u, 5 * u]);
  ctx.strokeStyle = 'rgba(255,255,255,.85)';
  if (hairline && chin) {
    ctx.beginPath(); ctx.moveTo(hairline.x, hairline.y); ctx.lineTo(hairline.x, chin.y); ctx.stroke();
  }
  if (hairline && temple) {
    ctx.beginPath(); ctx.moveTo(temple.x, temple.y); ctx.lineTo(hairline.x, hairline.y);
    ctx.lineTo(2 * hairline.x - temple.x, temple.y); ctx.stroke();
  }
  ctx.setLineDash([]);
  for (const p of POINTS) {
    const pt = state.points[p.key];
    if (!pt) continue;
    ctx.beginPath(); ctx.arc(pt.x, pt.y, 7 * u, 0, Math.PI * 2);
    ctx.fillStyle = p.color; ctx.fill();
    ctx.lineWidth = 2.5 * u; ctx.strokeStyle = '#fff'; ctx.stroke();
  }
  const np = nextPoint();
  if (np && state.cursor && document.activeElement === c) {
    const { x, y } = state.cursor;
    ctx.strokeStyle = np.color; ctx.lineWidth = 2 * u;
    ctx.beginPath(); ctx.moveTo(x - 14 * u, y); ctx.lineTo(x + 14 * u, y); ctx.moveTo(x, y - 14 * u); ctx.lineTo(x, y + 14 * u); ctx.stroke();
  }
  $('markHint').textContent = np
    ? `Step ${POINTS.indexOf(np) + 1} of 4: ${np.hint}`
    : 'All set! Drag any dot to fine-tune, then press Next.';
  $('legend').innerHTML = POINTS.map((p) =>
    `<li class="${state.points[p.key] ? 'set' : ''} ${np === p ? 'cur' : ''}"><i style="background:${p.color}"></i>${p.label}${state.points[p.key] ? ' ✓' : ''}</li>`).join('');
  $('markDone').disabled = !!np;
}

function canvasPos(e) {
  const c = $('markCanvas');
  const r = c.getBoundingClientRect();
  return { x: ((e.clientX - r.left) / r.width) * c.width, y: ((e.clientY - r.top) / r.height) * c.height };
}
function scale() { const c = $('markCanvas'); return c.width / c.getBoundingClientRect().width; }

const mc = $('markCanvas');
mc.addEventListener('pointerdown', (e) => {
  const pos = canvasPos(e);
  const hit = POINTS.find((p) => {
    const pt = state.points[p.key];
    return pt && Math.hypot(pt.x - pos.x, pt.y - pos.y) < 22 * scale();
  });
  if (hit) {
    state.dragging = hit.key;
    mc.setPointerCapture(e.pointerId);
  } else {
    const np = nextPoint();
    if (np) state.points[np.key] = pos;
  }
  state.cursor = pos;
  drawMark();
});
mc.addEventListener('pointermove', (e) => {
  if (!state.dragging) return;
  const pos = canvasPos(e);
  pos.x = clamp(pos.x, 0, mc.width); pos.y = clamp(pos.y, 0, mc.height);
  state.points[state.dragging] = pos;
  drawMark();
});
const endDrag = () => { state.dragging = null; };
mc.addEventListener('pointerup', endDrag);
mc.addEventListener('pointercancel', endDrag);
mc.addEventListener('focus', drawMark);
mc.addEventListener('blur', () => state.photo && drawMark());
mc.addEventListener('keydown', (e) => {
  const step = (e.shiftKey ? 0.05 : 0.01) * Math.max(mc.width, mc.height);
  const c = state.cursor;
  const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
  if (moves[e.key]) {
    e.preventDefault();
    c.x = clamp(c.x + moves[e.key][0], 0, mc.width); c.y = clamp(c.y + moves[e.key][1], 0, mc.height);
    drawMark();
  } else if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    const np = nextPoint();
    if (np) { state.points[np.key] = { ...c }; drawMark(); if (!nextPoint()) $('markDone').focus(); }
  }
});
$('undoMark').addEventListener('click', () => {
  const set = POINTS.filter((p) => state.points[p.key]);
  if (set.length) delete state.points[set[set.length - 1].key];
  drawMark();
});
$('newPhoto').addEventListener('click', () => show('photo'));
$('skipMark').addEventListener('click', () => { state.points = {}; show('quiz'); });
$('markDone').addEventListener('click', () => {
  if (!measure(state.points)) {
    $('markHint').textContent = 'Those points look out of order: hairline should be above the brows, the brows above the chin. Drag them to fix.';
    return;
  }
  show('quiz');
});

/* ---------- quiz ---------- */
const form = $('quiz');
$('age').addEventListener('input', () => { $('ageOut').value = $('age').value; });
$('quizBack').addEventListener('click', () => show(state.photo ? 'mark' : 'photo'));
form.addEventListener('submit', (e) => {
  e.preventDefault();
  const fd = new FormData(form);
  state.answers = {
    sex: fd.get('sex'), age: Number(fd.get('age')), father: fd.get('father'), grandpa: fd.get('grandpa'),
    siblings: fd.get('siblings'), stage: Number(fd.get('stage')), smoker: fd.has('smoker'), stress: fd.has('stress'),
  };
  renderResult();
  show('result');
});

/* ---------- result ---------- */
function pctText(p) { return Math.round(p * 100) + '%'; }

function renderResult() {
  const a = state.answers;
  const m = state.photo ? measure(state.points) : null;
  const r = predict(a, m);
  $('pct').textContent = pctText(r.p);
  $('pctAge').textContent = `by ${r.keyAge}`;
  $('ring').setAttribute('aria-label', `${pctText(r.p)} chance of visible pattern hair loss by age ${r.keyAge}`);
  const bar = $('ringBar');
  bar.style.strokeDashoffset = 326.7;
  requestAnimationFrame(() => requestAnimationFrame(() => { bar.style.strokeDashoffset = 326.7 * (1 - r.p); }));
  $('vEmoji').textContent = r.verdict.emoji;
  $('vTitle').textContent = r.verdict.title;
  $('vBlurb').textContent = r.verdict.blurb + (a.sex === 'f' ? ' (For women this usually means thinning on top rather than going fully bald.)' : '');

  $('timeline').innerHTML = r.timeline.map((t) =>
    `<li><span>Age ${t.age}</span><span class="bar"><i style="width:${(t.p * 100).toFixed(1)}%"></i></span><b>${pctText(t.p)}</b></li>`).join('');

  const fac = r.factors.slice().sort((x, y) => Math.abs(Math.log(y.or)) - Math.abs(Math.log(x.or)));
  $('factors').innerHTML = fac.map((f) => {
    const up = f.or > 1;
    const txt = up ? `×${f.or.toFixed(1)} odds` : `×${f.or.toFixed(2)} odds`;
    return `<li><span>${escapeHtml(f.label)}</span><span class="${up ? 'up' : 'down'}">${up ? '▲' : '▼'} ${txt}</span></li>`;
  }).join('');
  $('noFactors').hidden = fac.length > 0;

  const fa = $('futureAge');
  fa.min = a.age; fa.max = Math.max(a.age + 5, 85);
  fa.value = clamp(r.keyAge, a.age, Number(fa.max));
  $('futureOut').value = fa.value;
  state.flip = false;
  $('flip').setAttribute('aria-pressed', 'false');
  $('flip').textContent = 'Show today';
  drawPreview();
}

function escapeHtml(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

$('futureAge').addEventListener('input', () => { $('futureOut').value = $('futureAge').value; drawPreview(); });
$('flip').addEventListener('click', () => {
  state.flip = !state.flip;
  $('flip').setAttribute('aria-pressed', String(state.flip));
  $('flip').textContent = state.flip ? 'Show future' : 'Show today';
  drawPreview();
});
$('save').addEventListener('click', () => {
  const a = document.createElement('a');
  a.download = `bold-prediction-age-${$('futureAge').value}.png`;
  a.href = $('preview').toDataURL('image/png');
  a.click();
});
$('editAnswers').addEventListener('click', () => show('quiz'));
$('restart').addEventListener('click', () => {
  state.photo = null; state.points = {}; state.answers = null;
  form.reset(); $('ageOut').value = $('age').value;
  show('photo');
});

function drawPreview() {
  const a = state.answers;
  const m = state.photo ? measure(state.points) : null;
  const age = Number($('futureAge').value);
  const s = state.flip ? 0 : severityAt(age, a, m);
  const sNow = severityAt(a.age, a, m);
  const cv = $('preview');
  if (state.photo && m) drawPhotoPreview(cv, Math.max(0, s - sNow), age);
  else drawCartoon(cv, state.flip ? sNow : s, age, a);
}

/** Average colour of a small patch, used as the "skin" for the receding area. */
function sampleSkin(ctx, x, y, r) {
  const x0 = Math.max(0, Math.round(x - r)), y0 = Math.max(0, Math.round(y - r));
  const w = Math.max(1, Math.round(r * 2)), h = Math.max(1, Math.round(r * 2));
  const d = ctx.getImageData(x0, y0, w, h).data;
  let R = 0, G = 0, B = 0, n = 0;
  for (let i = 0; i < d.length; i += 4) { R += d[i]; G += d[i + 1]; B += d[i + 2]; n++; }
  return [R / n, G / n, B / n];
}
const rgb = (c, k = 1, a = 1) => `rgba(${Math.min(255, c[0] * k) | 0},${Math.min(255, c[1] * k) | 0},${Math.min(255, c[2] * k) | 0},${a})`;

function drawPhotoPreview(cv, s, age) {
  const { hairline: H, temple: T0, brow: B, chin: C } = state.points;
  const faceH = C.y - H.y;
  // crop around the head
  const top = H.y - faceH * 0.8, bottom = C.y + faceH * 0.15;
  const ch = bottom - top, cw = ch * 0.82;
  const left = H.x - cw / 2;
  const OUT = 640;
  cv.width = Math.round(OUT * 0.82); cv.height = OUT;
  const k = OUT / ch;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = getComputedStyle(document.body).getPropertyValue('--bg2') || '#eee';
  ctx.fillRect(0, 0, cv.width, cv.height);
  ctx.drawImage(state.photo, left, top, cw, ch, 0, 0, cv.width, cv.height);
  const P = (p) => ({ x: (p.x - left) * k, y: (p.y - top) * k });
  const h = P(H), b = P(B), fH = faceH * k;
  const T = T0 ? P(T0) : { x: h.x - fH * 0.3, y: h.y + fH * 0.02 };
  const halfW = Math.max(Math.abs(h.x - T.x) * 1.3, fH * 0.34);

  if (s > 0.01) {
    const skin = sampleSkin(ctx, h.x, h.y + (b.y - h.y) * 0.45, Math.max(3, fH * 0.04));
    const sideY = T.y + fH * 0.12;
    const liftT = s * fH * 0.85, liftC = Math.pow(s, 1.5) * fH * 0.8, liftS = s * fH * 0.1;
    // overlay drawn on its own layer, then blurred onto the photo for soft edges
    const o = document.createElement('canvas');
    o.width = cv.width; o.height = cv.height;
    const g = o.getContext('2d');
    g.save();
    // clip to the head dome
    const cy = h.y + fH * 0.2, ry = cy - (h.y - fH * 0.52);
    g.beginPath(); g.ellipse(h.x, cy, halfW * 1.12, ry, 0, Math.PI, 0); g.closePath(); g.clip();
    g.beginPath();
    // new (receded) hairline, left to right
    g.moveTo(h.x - halfW * 1.25, sideY - liftS);
    g.quadraticCurveTo(h.x - halfW * 1.0, T.y - liftT * 0.6, h.x - halfW * 0.75, T.y - liftT);
    g.quadraticCurveTo(h.x - halfW * 0.25, h.y - liftC * 0.9, h.x, h.y - liftC);
    g.quadraticCurveTo(h.x + halfW * 0.25, h.y - liftC * 0.9, h.x + halfW * 0.75, T.y - liftT);
    g.quadraticCurveTo(h.x + halfW * 1.0, T.y - liftT * 0.6, h.x + halfW * 1.25, sideY - liftS);
    // old hairline, right to left (slightly below so the edge blends into skin)
    const pad = fH * 0.02;
    g.lineTo(h.x + halfW * 1.25, sideY + pad);
    g.quadraticCurveTo(h.x + halfW * 0.9, T.y + pad, h.x + Math.abs(h.x - T.x), T.y + pad);
    g.quadraticCurveTo(h.x + halfW * 0.3, h.y + pad, h.x, h.y + pad);
    g.quadraticCurveTo(h.x - halfW * 0.3, h.y + pad, h.x - Math.abs(h.x - T.x), T.y + pad);
    g.quadraticCurveTo(h.x - halfW * 0.9, T.y + pad, h.x - halfW * 1.25, sideY + pad);
    g.closePath();
    const grad = g.createRadialGradient(h.x, h.y - fH * 0.35, fH * 0.05, h.x, h.y - fH * 0.1, halfW * 1.3);
    grad.addColorStop(0, rgb(skin, 1.12));
    grad.addColorStop(0.6, rgb(skin, 1.0));
    grad.addColorStop(1, rgb(skin, 0.86));
    g.fillStyle = grad;
    g.fill();
    // a little scalp shine
    if (s > 0.45) {
      g.fillStyle = `rgba(255,255,255,${0.18 * Math.min(1, (s - 0.45) * 2)})`;
      g.beginPath(); g.ellipse(h.x + halfW * 0.15, h.y - fH * 0.42, halfW * 0.32, fH * 0.06, -0.2, 0, Math.PI * 2); g.fill();
    }
    g.restore();
    ctx.save();
    ctx.filter = `blur(${Math.max(2, fH * 0.012)}px)`;
    ctx.drawImage(o, 0, 0);
    ctx.restore();
  }
  label(ctx, cv, state.flip ? 'Today' : `Age ${age}`);
}

function label(ctx, cv, text) {
  ctx.font = `600 ${Math.round(cv.height * 0.045)}px system-ui, sans-serif`;
  const w = ctx.measureText(text).width + 24;
  ctx.fillStyle = 'rgba(0,0,0,.55)';
  ctx.beginPath(); ctx.roundRect ? ctx.roundRect(12, 12, w, cv.height * 0.075, 12) : ctx.rect(12, 12, w, cv.height * 0.075); ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 24, 12 + cv.height * 0.0375);
}

/** No photo: a friendly cartoon head whose hair recedes with severity s. */
function drawCartoon(cv, s, age, a) {
  cv.width = 520; cv.height = 640;
  const ctx = cv.getContext('2d');
  const dark = matchMedia('(prefers-color-scheme: dark)').matches;
  ctx.fillStyle = dark ? '#2a2220' : '#fff7f0';
  ctx.fillRect(0, 0, cv.width, cv.height);
  const cx = 260, cy = 340;
  const grey = clamp((age - 40) / 35, 0, 1);
  const hairCol = mix([90, 58, 42], [200, 196, 192], grey);
  // neck + shoulders
  ctx.fillStyle = '#e8b28d';
  ctx.fillRect(cx - 45, cy + 150, 90, 70);
  ctx.fillStyle = '#d9623b';
  ctx.beginPath(); ctx.ellipse(cx, cy + 300, 200, 110, 0, Math.PI, 0); ctx.fill();
  // ears
  ctx.fillStyle = '#eab590';
  ctx.beginPath(); ctx.ellipse(cx - 150, cy + 10, 24, 38, 0, 0, Math.PI * 2); ctx.ellipse(cx + 150, cy + 10, 24, 38, 0, 0, Math.PI * 2); ctx.fill();
  // head
  ctx.fillStyle = '#f2c29b';
  ctx.beginPath(); ctx.ellipse(cx, cy, 150, 190, 0, 0, Math.PI * 2); ctx.fill();
  // hair: side fringe always, top recedes
  ctx.save();
  ctx.beginPath(); ctx.ellipse(cx, cy - 6, 156, 196, 0, 0, Math.PI * 2); ctx.clip();
  ctx.fillStyle = rgb(hairCol);
  const thin = a.sex === 'f' ? 0.35 + 0.65 * (1 - s) : 1;
  ctx.globalAlpha = thin;
  const liftT = s * 170, liftC = Math.pow(s, 1.5) * 170;
  const base = cy - 95;
  ctx.beginPath();
  ctx.moveTo(cx - 170, cy + 10);
  ctx.lineTo(cx - 150, cy + 10);
  ctx.quadraticCurveTo(cx - 150, base + 20 - liftT * 0.5, cx - 110, base - liftT);
  ctx.quadraticCurveTo(cx - 40, base - 10 - liftC, cx, base + 5 - liftC);
  ctx.quadraticCurveTo(cx + 40, base - 10 - liftC, cx + 110, base - liftT);
  ctx.quadraticCurveTo(cx + 150, base + 20 - liftT * 0.5, cx + 150, cy + 10);
  ctx.lineTo(cx + 170, cy + 10);
  ctx.lineTo(cx + 170, cy - 260);
  ctx.lineTo(cx - 170, cy - 260);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  ctx.globalAlpha = 1;
  if (s > 0.45) {
    ctx.fillStyle = 'rgba(255,255,255,.35)';
    ctx.beginPath(); ctx.ellipse(cx + 30, cy - 150, 45, 14, -0.25, 0, Math.PI * 2); ctx.fill();
  }
  // face
  ctx.fillStyle = '#3a2a22';
  ctx.beginPath(); ctx.arc(cx - 52, cy + 10, 11, 0, Math.PI * 2); ctx.arc(cx + 52, cy + 10, 11, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = rgb(hairCol); ctx.lineWidth = 8; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(cx - 75, cy - 22); ctx.lineTo(cx - 32, cy - 26); ctx.moveTo(cx + 32, cy - 26); ctx.lineTo(cx + 75, cy - 22); ctx.stroke();
  ctx.strokeStyle = '#b9785a'; ctx.lineWidth = 6;
  ctx.beginPath(); ctx.moveTo(cx, cy + 20); ctx.quadraticCurveTo(cx - 10, cy + 60, cx + 8, cy + 66); ctx.stroke();
  ctx.strokeStyle = '#9b4a3a';
  ctx.beginPath(); ctx.arc(cx, cy + 85, 42, 0.2 * Math.PI, 0.8 * Math.PI); ctx.stroke();
  if (age >= 55) {
    ctx.strokeStyle = 'rgba(150,90,60,.45)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(cx - 100, cy + 8, 14, -0.5, 0.5); ctx.stroke();
    ctx.beginPath(); ctx.arc(cx + 100, cy + 8, 14, Math.PI - 0.5, Math.PI + 0.5); ctx.stroke();
  }
  label(ctx, cv, state.flip ? 'Today' : `Age ${age}`);
}
function mix(c1, c2, t) { return c1.map((v, i) => v + (c2[i] - v) * t); }

show('photo');
document.querySelector('#step-photo h1').blur();
