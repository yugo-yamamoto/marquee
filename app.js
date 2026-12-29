'use strict';
const $ = (s, r = document) => r.querySelector(s);

/* ---------- ログ ---------- */
const logBox = $('#log');
function log(event, detail) {
  const t = new Date().toLocaleTimeString('ja-JP', { hour12: false });
  const row = document.createElement('div');
  row.textContent = `${t} [${event}]` + (detail === undefined ? '' : ' ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)));
  logBox.append(row);
  while (logBox.childElementCount > 300) logBox.firstChild.remove();
  logBox.scrollTop = logBox.scrollHeight;
}
addEventListener('error', e => log('error', `${e.message} (${e.filename}:${e.lineno})`));
addEventListener('unhandledrejection', e => log('error', String(e.reason)));

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* http接続などでは下の方法を使う */ }
  const ta = document.createElement('textarea');
  ta.value = text; ta.style.cssText = 'position:fixed;opacity:0';
  document.body.append(ta); ta.select();
  const ok = document.execCommand('copy'); ta.remove();
  return ok;
}
$('#btn-copylog').onclick = async e => {
  const b = e.currentTarget;
  const head = `UA: ${navigator.userAgent}\n画面: ${innerWidth}x${innerHeight} dpr=${devicePixelRatio}\n`;
  const ok = await copyText(head + [...logBox.children].map(d => d.textContent).join('\n'));
  b.textContent = ok ? 'コピーしました' : 'コピーできませんでした';
  setTimeout(() => { b.textContent = 'ログをコピー'; }, 1800);
};

/* ---------- 設定値 ---------- */
const FONTS = {
  dela:    { label: '極太ゴシック', family: 'Dela Gothic One',   weight: 400, q: 'Dela+Gothic+One' },
  noto:    { label: '標準ゴシック', family: 'Noto Sans JP',      weight: 900, q: 'Noto+Sans+JP:wght@900' },
  rounded: { label: '丸ゴシック',   family: 'M PLUS Rounded 1c', weight: 900, q: 'M+PLUS+Rounded+1c:wght@900' },
  reggae:  { label: '勢い文字',     family: 'Reggae One',        weight: 400, q: 'Reggae+One' },
  potta:   { label: '筆ポップ',     family: 'Potta One',         weight: 400, q: 'Potta+One' },
};
const STYLE = {
  font: 'dela', fg: '#ffe100', bg: '#000000', stroke: '#e60012', strokeWidth: 0,
  stretch: 100, kerning: 0, palt: false, speed: 5, size: 100,
};
const SLIDERS = [
  { key: 'strokeWidth', label: 'ふちどりの太さ', min: 0, max: 20, step: 1, fmt: v => v ? `${v}` : 'なし' },
  { key: 'stretch', label: '長体・平体', min: 30, max: 150, step: 5, fmt: v => v === 100 ? '標準' : `${v < 100 ? '長体' : '平体'} ${v}%` },
  { key: 'kerning', label: 'カーニング（字間）', min: -30, max: 60, step: 1, fmt: v => v > 0 ? `+${v}` : `${v}` },
  { key: 'speed', label: '流れる速さ', min: 1, max: 10, step: 1, fmt: v => `${v}` },
  { key: 'size', label: '文字の大きさ', min: 40, max: 100, step: 5, fmt: v => v === 100 ? '画面いっぱい' : `${v}%` },
];
const PALETTE = ['#ffe100', '#ffffff', '#000000', '#e60012', '#ff7a00', '#00c853', '#00b7ff', '#1436d6', '#ff4fa3'];

/* ---------- 保存 ---------- */
const KEY = 'marquee.messages.v1';
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
let messages;
try {
  const saved = JSON.parse(localStorage.getItem(KEY));
  if (Array.isArray(saved)) messages = saved.map(m => ({ ...STYLE, ...m }));
} catch (e) { log('load-error', String(e)); }
messages ||= [{ ...STYLE, id: newId(), text: 'スマホを横にしてください' }];
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(messages)); }
  catch (e) { log('save-error', String(e)); }
}
const find = id => messages.find(m => m.id === id);

/* ---------- Webフォント ---------- */
const cssLoaded = {};
function loadFontCss(id) {
  return cssLoaded[id] ||= new Promise(resolve => {
    const l = document.createElement('link');
    l.rel = 'stylesheet'; l.crossOrigin = 'anonymous';
    l.href = `https://fonts.googleapis.com/css2?family=${FONTS[id].q}&display=swap`;
    l.onload = () => { log('font-css', FONTS[id].family); resolve(true); };
    l.onerror = () => { log('font-css-error', FONTS[id].family); delete cssLoaded[id]; l.remove(); resolve(false); };
    document.head.append(l);
  });
}
async function ensureFont(id, text) {
  if (!await loadFontCss(id)) return;
  const f = FONTS[id];
  try { await document.fonts.load(`${f.weight} 100px "${f.family}"`, text || 'あ'); }
  catch (e) { log('font-error', `${f.family}: ${e}`); }
}
// 使った文字のフォントを保存し、圏外でも同じ見た目で流せるようにする
let cacheTimer;
function cacheFonts() {
  if (!('caches' in window)) return;
  clearTimeout(cacheTimer);
  cacheTimer = setTimeout(async () => {
    try {
      const c = await caches.open('marquee-fonts');
      const urls = new Set(performance.getEntriesByType('resource').map(r => r.name)
        .filter(u => /^https:\/\/fonts\.(googleapis|gstatic)\.com\//.test(u)));
      let n = 0;
      for (const u of urls) if (!await c.match(u)) { await c.add(u); n++; }
      if (n) log('font-cache', `${n}件を保存`);
    } catch (e) { log('font-cache-error', String(e)); }
  }, 1500);
}
performance.setResourceTimingBufferSize?.(2000);

/* ---------- 看板の描画 ---------- */
const SVG = 'http://www.w3.org/2000/svg';
const ctx = document.createElement('canvas').getContext('2d'); // 文字の寸法測定用

// 詰め情報(palt)を持たないWebフォントが多いので、全角文字の左右の余白を実測して詰める
// ctx.font は 200px で設定済みであること。戻り値は [文字, x位置(em)] の配列
const segmenter = window.Intl?.Segmenter && new Intl.Segmenter('ja', { granularity: 'grapheme' });
function tightPositions(text, spacing) {
  const GAP = 0.03; // 片側に残す余白(em)
  const chars = segmenter ? [...segmenter.segment(text)].map(s => s.segment) : [...text];
  let x = 0;
  return chars.map(g => {
    const b = ctx.measureText(g);
    const adv = b.width / 200, l = -b.actualBoundingBoxLeft / 200, r = b.actualBoundingBoxRight / 200;
    const wide = adv > 0.85 && r > l && /[^\u0000-\u024f]/.test(g);
    const cutL = wide ? Math.max(l - GAP, 0) : 0;
    const cutR = wide ? Math.max(adv - r - GAP, 0) : 0;
    const at = x - cutL;
    x += adv - cutL - cutR + spacing;
    return [g, at];
  });
}

class Sign {
  constructor(el, { still = false } = {}) {
    this.el = el; this.still = still; this.anim = null;
    this.track = document.createElement('div'); this.track.className = 'track';
    this.svg = document.createElementNS(SVG, 'svg');
    this.svg.setAttribute('aria-hidden', 'true');
    // 縁を全部描いてから文字を重ねる。字間を詰めても隣の縁が文字にかぶらない
    this.back = document.createElementNS(SVG, 'text');
    this.front = document.createElementNS(SVG, 'text');
    this.back.setAttribute('stroke-linejoin', 'round');
    this.svg.append(this.back, this.front);
    this.track.append(this.svg);
    el.replaceChildren(this.track);
  }
  async show(m) {
    this.m = m;
    this.layout();
    await ensureFont(m.font, m.text);
    if (this.m === m) this.layout();
    cacheFonts();
  }
  layout() {
    const m = this.m, W = this.el.clientWidth, H = this.el.clientHeight;
    if (!m || !W || !H) return;
    const f = FONTS[m.font] || FONTS.dela;
    const family = `"${f.family}", "Hiragino Sans", "BIZ UDGothic", Meiryo, sans-serif`;
    const text = m.text || ' ';
    this.el.style.background = m.bg;

    // 実際の字面の高さを測り、画面の高さいっぱいに合わせる
    ctx.font = `${f.weight} 200px ${family}`;
    const b = ctx.measureText(text);
    const asc = (b.actualBoundingBoxAscent || 0) / 200, desc = (b.actualBoundingBoxDescent || 0) / 200;
    const sw = m.strokeWidth / 100;
    const ink = Math.max(asc + desc, 0.1) + sw * 2;
    const fs = Math.min(0.94 * H / ink, 1.35 * H) * m.size / 100;
    const base = H / 2 + (asc - desc) / 2 * fs;
    const k = m.stretch / 100, pad = this.still ? 0.12 * fs : sw * fs * k;

    const xs = m.palt ? tightPositions(text, m.kerning / 100) : null;
    for (const t of [this.back, this.front]) {
      if (xs) t.replaceChildren(...xs.map(([g, x]) => {
        const e = document.createElementNS(SVG, 'tspan');
        e.setAttribute('x', x * fs); e.textContent = g;
        return e;
      }));
      else t.textContent = text;
      t.style.cssText = `font-family:${family};font-weight:${f.weight};font-size:${fs}px;` +
        `letter-spacing:${m.kerning / 100 * fs}px;font-kerning:normal`;
      t.setAttribute('transform', `translate(${pad} ${base}) scale(${k} 1)`);
    }
    this.front.setAttribute('fill', m.fg);
    this.back.setAttribute('fill', m.stroke);
    this.back.setAttribute('stroke', m.stroke);
    this.back.setAttribute('stroke-width', sw * 2 * fs);
    this.back.style.display = sw ? '' : 'none';

    const len = Math.max(this.front.getBBox().width * k + pad * 2, 1);
    this.svg.setAttribute('width', len);
    if (this.still) {
      // 一覧では長文を縮めて、どのメッセージか見分けられるようにする
      this.track.style.transform = `scale(${Math.min(1, Math.max(W / len, 0.42))})`;
      return;
    }

    const old = this.anim, p = old?.effect.getComputedTiming().progress || 0;
    const paused = old?.playState === 'paused';
    old?.cancel();
    const duration = (W + len) / (0.4 * m.speed * H) * 1000;
    this.anim = this.track.animate(
      [{ transform: `translate3d(${W}px,0,0)` }, { transform: `translate3d(${-len}px,0,0)` }],
      { duration, iterations: Infinity });
    this.anim.currentTime = p * duration;
    if (paused) this.anim.pause();
  }
  stop() { this.anim?.cancel(); this.anim = null; this.m = null; }
}

/* ---------- 一覧 ---------- */
let listSigns = [];
function renderList() {
  listSigns = [];
  $('#list').replaceChildren(...messages.map(m => {
    const li = document.createElement('li');
    const open = document.createElement('button');
    open.className = 'open'; open.setAttribute('aria-label', `再生: ${m.text}`);
    const box = document.createElement('div'); box.className = 'sign';
    open.append(box); open.onclick = () => play(m.id);
    const edit = document.createElement('button');
    edit.className = 'btn edit'; edit.textContent = '編集';
    edit.setAttribute('aria-label', `編集: ${m.text}`);
    edit.onclick = () => go({ view: 'edit', id: m.id });
    li.append(open, edit);
    listSigns.push([new Sign(box, { still: true }), m]);
    return li;
  }));
  $('#empty').hidden = messages.length > 0;
  listSigns.forEach(([s, m]) => s.show(m));
}
$('#btn-new').onclick = () => {
  const m = { ...STYLE, id: newId(), text: '' };
  messages.unshift(m); save(); log('create', m.id);
  go({ view: 'edit', id: m.id });
  form.text.focus();
};

/* ---------- 編集 ---------- */
const form = $('#form');
const preview = new Sign($('#preview'));
let editing = null;

for (const [id, f] of Object.entries(FONTS)) {
  const l = document.createElement('label');
  l.innerHTML = `<input type="radio" name="font" value="${id}"><span>${f.label}</span>`;
  $('span', l).style.cssText = `font-family:"${f.family}",sans-serif;font-weight:${f.weight}`;
  $('#fonts').append(l);
}
for (const s of SLIDERS) {
  const l = document.createElement('label'); l.className = 'slider';
  l.innerHTML = `<span class="top"><span class="name">${s.label}</span><output></output></span>
    <input type="range" name="${s.key}" min="${s.min}" max="${s.max}" step="${s.step}">`;
  $('#sliders').append(l);
}
for (const box of document.querySelectorAll('.color')) {
  const key = box.dataset.key, name = $('.name', box).textContent;
  const row = document.createElement('div'); row.className = 'swatches';
  for (const c of PALETTE) {
    const b = document.createElement('button');
    b.type = 'button'; b.style.background = c; b.dataset.c = c;
    b.setAttribute('aria-label', `${name} ${c}`);
    b.onclick = () => setColor(key, c);
    row.append(b);
  }
  const cu = document.createElement('label'); cu.className = 'custom';
  cu.innerHTML = `<i></i>自由に選ぶ<input type="color" aria-label="${name}を自由に選ぶ">`;
  $('input', cu).oninput = e => setColor(key, e.target.value);
  row.append(cu); box.append(row);
}
function setColor(key, c) {
  if (!editing) return;
  editing[key] = c;
  if (key === 'stroke' && !editing.strokeWidth) editing.strokeWidth = 6; // 色を選んだのに見えない状態を防ぐ
  changed(key);
}
function changed(key) {
  save(); syncForm(); preview.show(editing);
  log('change', { [key]: editing[key] });
}
function syncForm() {
  const m = editing;
  if (form.text.value !== m.text) form.text.value = m.text;
  form.font.value = m.font;
  form.palt.checked = m.palt;
  for (const s of SLIDERS) {
    form[s.key].value = m[s.key];
    $('output', form[s.key].parentElement).textContent = s.fmt(m[s.key]);
  }
  for (const box of document.querySelectorAll('.color')) {
    const c = m[box.dataset.key];
    let hit = false;
    for (const b of box.querySelectorAll('button')) {
      const on = b.dataset.c === c; hit ||= on;
      b.setAttribute('aria-pressed', on);
    }
    $('.custom', box).classList.toggle('on', !hit);
    $('.custom i', box).style.background = c;
    $('.custom input', box).value = c;
  }
  $('#btn-play').disabled = !m.text.trim();
}
form.addEventListener('input', e => {
  const { name, type, value, checked } = e.target;
  if (!editing || !name) return;
  editing[name] = type === 'range' ? Number(value) : type === 'checkbox' ? checked : value;
  changed(name);
});
form.addEventListener('submit', e => { e.preventDefault(); document.activeElement?.blur(); });
$('#btn-back').onclick = () => history.back();
$('#btn-play').onclick = () => { if (editing.text.trim()) play(editing.id); };
$('#btn-reset').onclick = () => {
  const { text, ...before } = editing, m = editing;
  Object.assign(m, STYLE); changed('font');
  toast('見た目を初期値に戻しました', () => {
    Object.assign(m, before); save();
    if (editing === m) changed('font'); else renderList();
  });
};
$('#btn-dup').onclick = () => {
  const m = { ...editing, id: newId() };
  messages.splice(messages.indexOf(editing) + 1, 0, m); save(); log('duplicate', m.id);
  history.replaceState({ view: 'edit', id: m.id }, ''); render(history.state);
  toast('複製しました。いま編集中なのは複製した方です');
};
$('#btn-del').onclick = () => {
  const m = editing, i = messages.indexOf(m);
  messages.splice(i, 1); save(); log('delete', m.id);
  editing = null;
  history.back();
  toast('削除しました', () => { messages.splice(i, 0, m); save(); log('undo-delete', m.id); if (!$('#view-list').hidden) renderList(); });
};

let toastTimer;
function toast(msg, undo) {
  const t = $('#toast'), b = $('button', t);
  $('span', t).textContent = msg;
  b.hidden = !undo;
  b.onclick = () => { t.hidden = true; undo(); };
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 6000);
}

/* ---------- 再生 ---------- */
const player = $('#player'), controls = $('#controls');
const stage = new Sign($('#stage'));
let wake = null, ctlTimer;

function play(id) {
  document.activeElement?.blur();
  // 全画面化はタップ直後でないと許可されないので、最初に呼ぶ
  const el = document.documentElement;
  const req = el.requestFullscreen?.({ navigationUI: 'hide' });
  if (req) req.then(() => screen.orientation?.lock?.('landscape'))
    .then(() => log('fullscreen', '横向き固定'), e => log('fullscreen-skip', String(e)));
  go({ view: 'play', id });
}
function startPlayer(m) {
  $('#toast').hidden = true;
  preview.stop(); // 裏で動かさない
  player.hidden = false; player.style.background = m.bg;
  document.body.classList.add('playing');
  setPauseLabel(false); controls.hidden = true;
  fitPlayer(); stage.show(m); keepAwake();
  log('play', { text: m.text, view: `${innerWidth}x${innerHeight}` });
}
function stopPlayer() {
  if (player.hidden) return;
  stage.stop(); player.hidden = true;
  document.body.classList.remove('playing');
  clearTimeout(ctlTimer);
  wake?.release().catch(() => {}); wake = null;
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  log('stop');
}
function fitPlayer() {
  const w = player.clientWidth, h = player.clientHeight;
  player.classList.toggle('rotated', h > w);
  player.style.setProperty('--w', h + 'px');
  player.style.setProperty('--h', w + 'px');
}
async function keepAwake() {
  try {
    const w = await navigator.wakeLock?.request('screen');
    if (!w) return log('wakelock', '非対応');
    if (player.hidden) return w.release();
    wake = w; log('wakelock', '画面消灯を防止中');
  } catch (e) { log('wakelock-error', String(e)); }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && !player.hidden) keepAwake();
});
document.addEventListener('fullscreenchange', () => {
  // 端末側の操作で全画面が解除されたら再生も終える
  if (!document.fullscreenElement && !player.hidden) history.back();
});
function setPauseLabel(p) { $('#btn-pause').textContent = p ? '再開' : '一時停止'; }
function showControls() {
  controls.hidden = false;
  clearTimeout(ctlTimer);
  ctlTimer = setTimeout(() => { if (stage.anim?.playState !== 'paused') controls.hidden = true; }, 3500);
}
$('#stage').onclick = () => { if (controls.hidden) showControls(); else controls.hidden = true; };
$('#btn-pause').onclick = () => {
  const a = stage.anim; if (!a) return;
  const p = a.playState !== 'paused';
  p ? a.pause() : a.play();
  setPauseLabel(p); showControls(); log(p ? 'pause' : 'resume');
};
$('#btn-close').onclick = () => history.back();
addEventListener('keydown', e => {
  if (player.hidden) return;
  if (e.key === 'Escape') history.back();
  if (e.key === ' ') { e.preventDefault(); $('#btn-pause').click(); }
});

/* ---------- 画面遷移（端末の「戻る」に対応） ---------- */
function go(state) { history.pushState(state, ''); render(state); }
function render(state) {
  let { view, id } = state || {};
  const m = find(id);
  if (!m) view = 'list';
  if (view === 'play') { startPlayer(m); return; }
  stopPlayer();
  if (view !== 'edit' && editing && !editing.text.trim()) {
    messages = messages.filter(x => x !== editing); save(); log('discard-empty', editing.id);
  }
  const wasEdit = !$('#view-edit').hidden;
  $('#view-list').hidden = view === 'edit';
  $('#view-edit').hidden = view !== 'edit';
  if (view === 'edit') {
    editing = m; syncForm(); preview.show(m);
    Object.keys(FONTS).forEach(loadFontCss);
    if (!wasEdit) scrollTo(0, 0);
  } else {
    editing = null; preview.stop(); renderList();
  }
}
addEventListener('popstate', e => render(e.state));

let rz;
new ResizeObserver(() => {
  cancelAnimationFrame(rz);
  rz = requestAnimationFrame(() => {
    if (!player.hidden) { fitPlayer(); stage.layout(); }
    else { preview.layout(); listSigns.forEach(([s]) => s.layout()); }
  });
}).observe(document.documentElement);
addEventListener('resize', () => { if (!player.hidden) { fitPlayer(); stage.layout(); log('resize', `${innerWidth}x${innerHeight}`); } });

/* ---------- ホーム画面への追加 ---------- */
let installEvent = null;
const isInstalled = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
function showInstall(on) { const box = $('#install'); if (box) box.hidden = !on; }
function installGuide() {
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const inApp = /\bLine\/|FBAN|FBAV|Instagram|Twitter/i.test(ua);
  if (ios) return {
    lead: inApp ? 'いまはアプリ内のブラウザで開いています。先にSafariで開き直してください。' : '',
    steps: [
      '共有ボタン（四角から上向きの矢印）をタップ。見当たらないときは「…」メニューの中にあります',
      '「ホーム画面に追加」を選ぶ。見当たらないときは一覧を下にスクロール',
      '右上の「追加」をタップ',
    ],
    note: 'メッセージはホーム画面のアプリに引き継がれないことがあります。先に追加してから、アプリの中で作るのがおすすめです。',
  };
  if (/Android/.test(ua)) return {
    lead: inApp ? 'いまはアプリ内のブラウザで開いています。先にChromeで開き直してください。' : '',
    steps: ['ブラウザのメニュー（「⋮」など）を開く', '「ホーム画面に追加」または「アプリをインストール」を選ぶ', '画面の案内に従って追加'],
    note: '',
  };
  return {
    lead: 'スマホで使う場合は、スマホのブラウザでこのページを開いてください。パソコンに入れる場合は次の手順です。',
    steps: ['ChromeまたはEdgeで開く', 'アドレスバー右端のインストールのアイコンをクリック', '「インストール」を選ぶ'],
    note: '',
  };
}
addEventListener('beforeinstallprompt', e => {
  e.preventDefault(); // ブラウザ任せの表示をやめ、画面内のボタンから出す
  installEvent = e; showInstall(true); log('install', 'ワンタップ追加に対応');
});
addEventListener('appinstalled', () => {
  installEvent = null; showInstall(false); log('install', '追加完了');
});
$('#btn-install')?.addEventListener('click', async () => {
  if (installEvent) {
    const ev = installEvent; installEvent = null; // 1回しか使えない
    ev.prompt();
    const { outcome } = await ev.userChoice;
    log('install', outcome);
    if (outcome === 'accepted') showInstall(false);
    return;
  }
  const g = installGuide();
  $('#howto-lead').textContent = g.lead;
  $('#howto-steps').replaceChildren(...g.steps.map(t => {
    const li = document.createElement('li'); li.textContent = t; return li;
  }));
  $('#howto-note').textContent = g.note;
  $('#howto').showModal(); log('install', '手順を表示');
});
showInstall(!isInstalled());

/* ---------- 起動 ---------- */
messages = messages.filter(m => m.text?.trim());
history.replaceState({ view: 'list' }, '');
render(history.state);
log('start', `${messages.length}件`);
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').then(() => log('sw', '登録済み'), e => log('sw-error', String(e)));
} else log('sw', '非対応（https接続が必要）');
