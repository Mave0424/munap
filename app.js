// 문앞 판독기 v2 — 배달·택배 문 앞 사진이 우리 집인지 AI가 확인. 모든 처리는 브라우저 안에서만.
// 오배송은 호수는 같고 "동"이 틀린 경우가 많다. 그래서 호수판 글자 + 우리 집 문의 생활 흔적(도어락·스티커·흠집) + 벽 색을 함께 본다.
const $ = (id) => document.getElementById(id);
const KEY = 'munap-v2';
let homeEl = null, delEl = null, net = null, ocr = null, markVecs = null, homeWall = null;
const LABELS = ['도어락', '스티커', '흠집', '자석·장식', '기타 흔적'];
// 예시 집에 미리 골라 둔 흔적 (사진 폭 기준 비율 좌표)
const SAMPLE_MARKS = [{ n: '도어락', x: 0.607, y: 0.523, s: 0.15 }, { n: '스티커', x: 0.335, y: 0.455, s: 0.17 }, { n: '자석·장식', x: 0.61, y: 0.345, s: 0.11 }, { n: '흠집', x: 0.45, y: 0.68, s: 0.2 }];
const MARK_OK = 0.80, WALL_OK = 10;

function load() { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { return {}; } }
function save(o) { try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) {} }
function progress(t) { $('progress').textContent = t; }

function shrink(src, max = 1024) {
  return new Promise((res, rej) => {
    const im = new Image();
    im.onload = () => {
      const s = Math.min(1, max / Math.max(im.width, im.height));
      const c = document.createElement('canvas'); c.width = Math.round(im.width * s); c.height = Math.round(im.height * s);
      c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
      res(c.toDataURL('image/jpeg', 0.88));
    };
    im.onerror = rej; im.src = src;
  });
}
function fileToURL(f) { return new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(f); }); }
function imgReady(el) { return el.complete && el.naturalWidth ? Promise.resolve() : new Promise((r) => { el.onload = r; }); }

// ---------- 1. 우리 집 등록 ----------
function marks() { return load().marks || []; }
function setMarks(m) { const st = load(); st.marks = m; save(st); markVecs = null; drawMarks(); updateBtn(); }
async function setHome(url, fromUser, presetMarks) {
  const small = await shrink(url, 768);
  homeEl = $('homeImg'); homeEl.src = small; await imgReady(homeEl);
  markVecs = null; homeWall = null;
  const st = load(); st.home = small; st.marks = presetMarks || []; delete st.plate; save(st);
  $('markBox').hidden = false; drawMarks();
  $('homeState').textContent = '현관 사진을 저장했어요 (이 휴대폰에만).';
  if (fromUser && !$('unit').value) {
    progress('현관 사진에서 호수판을 읽는 중…');
    const r = await readNumbers(homeEl);
    if (r.best) { $('unit').value = r.best.text; saveUnit(); $('homeState').textContent += ` 사진에서 ${r.best.text}호를 읽었어요. 맞는지 확인해 주세요.`; }
    progress('');
  }
  updateBtn();
}
function saveUnit() { const st = load(); st.unit = $('unit').value.replace(/\D/g, ''); st.dong = $('dong').value.replace(/\D/g, ''); save(st); updateBtn(); }
$('unit').addEventListener('input', saveUnit); $('dong').addEventListener('input', saveUnit);
$('homeFile').onchange = async (e) => { if (e.target.files[0]) setHome(await fileToURL(e.target.files[0]), true, []); };
$('homeSample').onclick = async () => { $('unit').value = '1203'; $('dong').value = '101'; saveUnit(); await setHome('samples/home.jpg', false, SAMPLE_MARKS); };

// 흔적 고르기: 현관 사진에서 우리 집만의 표시를 눌러 등록
let nextLabel = 0;
function drawMarks() {
  const c = $('markCanvas'); if (!homeEl || !homeEl.naturalWidth) return;
  c.width = homeEl.naturalWidth; c.height = homeEl.naturalHeight;
  const g = c.getContext('2d'); g.drawImage(homeEl, 0, 0);
  const ms = marks();
  ms.forEach((m, i) => {
    const r = Door.rect(homeEl, m); g.lineWidth = Math.max(3, c.width / 200); g.strokeStyle = '#ffd400';
    g.strokeRect(r.x, r.y, r.w, r.h);
    g.font = `bold ${Math.round(c.width / 26)}px sans-serif`; const t = `${i + 1} ${m.n}`, tw = g.measureText(t).width;
    g.fillStyle = 'rgba(0,0,0,.65)'; g.fillRect(r.x, r.y - c.width / 22, tw + 12, c.width / 22); g.fillStyle = '#ffd400'; g.fillText(t, r.x + 6, r.y - c.width / 120);
  });
  $('markCount').textContent = ms.length ? `등록한 흔적 ${ms.length}곳: ${ms.map((m) => m.n).join(', ')}` : '아직 고른 흔적이 없어요.';
  document.querySelectorAll('#labels button').forEach((b, i) => b.classList.toggle('on', i === nextLabel));
}
document.querySelectorAll('#labels button').forEach((b, i) => { b.onclick = () => { nextLabel = i; drawMarks(); }; });
$('markCanvas').addEventListener('click', (e) => {
  const c = $('markCanvas'), b = c.getBoundingClientRect(); const ms = marks();
  if (ms.length >= 5) { $('markCount').textContent = '흔적은 5곳까지 고를 수 있어요. 다시 고르려면 "모두 지우기"를 눌러 주세요.'; return; }
  const x = (e.clientX - b.left) / b.width, y = (e.clientY - b.top) / b.height;
  ms.push({ n: LABELS[nextLabel], x, y, s: nextLabel === 1 || nextLabel === 2 ? 0.18 : 0.14 });
  nextLabel = Math.min(LABELS.length - 1, nextLabel + 1); setMarks(ms);
});
$('markClear').onclick = () => { nextLabel = 0; setMarks([]); };

// ---------- 2. 배달 사진 ----------
async function setDelivery(url) {
  const small = await shrink(url, 1280);
  delEl = $('delImg'); delEl.src = small; delEl.hidden = false; await imgReady(delEl);
  $('resultCard').hidden = true; updateBtn();
}
$('delFile').onchange = async (e) => { if (e.target.files[0]) { pick(null); setDelivery(await fileToURL(e.target.files[0])); } };
document.addEventListener('paste', async (e) => {
  const it = [...(e.clipboardData || {}).items || []].find((i) => i.type.startsWith('image/'));
  if (it) { pick(null); setDelivery(await fileToURL(it.getAsFile())); }
});
function pick(k) { document.querySelectorAll('#samples img').forEach((x) => x.classList.toggle('on', x.dataset.k === k)); }
document.querySelectorAll('#samples img').forEach((x) => { x.onclick = () => { pick(x.dataset.k); setDelivery(x.src); }; });
function updateBtn() { $('checkBtn').disabled = !(delEl && homeEl && $('unit').value.replace(/\D/g, '').length >= 3); }

// ---------- AI ① 글자 인식: 사진 속 호수판 숫자 ----------
async function getOCR() {
  if (ocr) return ocr;
  progress('글자 인식 AI를 불러오는 중… (처음 한 번, 몇 초)');
  ocr = await Tesseract.createWorker('eng');
  await ocr.setParameters({ tessedit_char_whitelist: '0123456789', tessedit_pageseg_mode: '11' });
  return ocr;
}
function prep(el, W = 1600) {
  const s = W / el.naturalWidth;
  const c = document.createElement('canvas'); c.width = W; c.height = Math.round(el.naturalHeight * s);
  const g = c.getContext('2d'); g.drawImage(el, 0, 0, c.width, c.height);
  const d = g.getImageData(0, 0, c.width, c.height), p = d.data;
  for (let i = 0; i < p.length; i += 4) { let v = 0.3 * p[i] + 0.59 * p[i + 1] + 0.11 * p[i + 2]; v = Math.max(0, Math.min(255, (v - 128) * 1.6 + 128)); p[i] = p[i + 1] = p[i + 2] = v; }
  g.putImageData(d, 0, 0); return { canvas: c, scale: s };
}
// 1차: 세 가지 배율로 사진 전체에서 숫자 후보를 찾고, 2차: 후보 자리만 크게 잘라 한 줄로 다시 읽어 확신도를 올림
async function readNumbers(el) {
  const w = await getOCR();
  let cands = [];
  await w.setParameters({ tessedit_pageseg_mode: '11' });
  for (const W of [2000, 2800, 3600]) {
    const { canvas, scale } = prep(el, W);
    const { data } = await w.recognize(canvas);
    (data.words || []).forEach((x) => { const t = x.text.replace(/\D/g, ''); if (/^\d{3,4}$/.test(t)) cands.push({ text: t, conf: x.confidence, box: x.bbox, canvas, scale }); });
  }
  cands = cands.sort((a, b) => b.conf - a.conf).filter((c, i, a) => a.findIndex((d) => d.text === c.text) === i).slice(0, 5);
  const found = [];
  await w.setParameters({ tessedit_pageseg_mode: '7' });
  for (const c of cands) {
    const { canvas, scale } = c;
    const b = c.box, pw = (b.x1 - b.x0) * 0.35, ph = (b.y1 - b.y0) * 0.5;
    const x0 = Math.max(0, b.x0 - pw), y0 = Math.max(0, b.y0 - ph), cw = Math.min(canvas.width - x0, b.x1 - b.x0 + 2 * pw), chh = Math.min(canvas.height - y0, b.y1 - b.y0 + 2 * ph);
    const k = 140 / chh, z = document.createElement('canvas'); z.width = Math.round(cw * k); z.height = 140;
    z.getContext('2d').drawImage(canvas, x0, y0, cw, chh, 0, 0, z.width, z.height);
    const r2 = (await w.recognize(z)).data; const t2 = (r2.text || '').replace(/\D/g, '');
    const text = /^\d{3,4}$/.test(t2) ? t2 : c.text, conf = /^\d{3,4}$/.test(t2) ? Math.max(c.conf, r2.confidence) : c.conf;
    if (conf > 40 && !found.some((f) => f.text === text)) found.push({ text, conf, box: { x0: b.x0 / scale, y0: b.y0 / scale, x1: b.x1 / scale, y1: b.y1 / scale } });
  }
  await w.setParameters({ tessedit_pageseg_mode: '11' });
  found.sort((a, b) => b.conf - a.conf);
  return { found, best: found[0] || null };
}

// ---------- AI ② 이미지 인식: 문 흔적 비교 ----------
async function getNet() {
  if (net) return net;
  progress('이미지 인식 AI(MobileNet)를 불러오는 중…');
  net = await mobilenet.load({ version: 2, alpha: 1.0 });
  return net;
}
// 우리 집 현관의 벽 색(호수판 주변). 처음 판독할 때 한 번 계산해 저장
async function getHomeWall(unit) {
  if (homeWall) return homeWall;
  const st = load();
  if (!('plate' in st)) {
    const r = await readNumbers(homeEl); const p = r.found.find((x) => x.text === unit) || r.best;
    st.plate = p ? p.box : null; save(st);
  }
  homeWall = Door.wallColor(homeEl, st.plate); return homeWall;
}
async function compareDoor(el, plateBox, unit) {
  const ms = marks(); const m = await getNet();
  let found = [];
  if (ms.length) {
    if (!markVecs) markVecs = await Door.markVectors(m, homeEl, ms);
    found = (await Door.findMarks(m, homeEl, el, ms, markVecs)).map((f, i) => ({ ...f, n: ms[i].n, ok: f.v >= MARK_OK }));
  }
  const hw = await getHomeWall(unit);
  const wall = Door.dE(hw, Door.wallColor(el, plateBox));
  return { marks: found, wall, wallOk: wall < WALL_OK };
}

// ---------- 판정 ----------
function diffDigits(a, b) { if (a.length !== b.length) return 9; let n = 0; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) n++; return n; }
// 호수 결과(r)와 문 비교 결과(d)를 합쳐 판정. 기사님 모드도 같은 함수를 씀
function decide(r, d, unit) {
  const mine = r.found.find((x) => x.text === unit);
  const other = r.found.find((x) => x.text !== unit && !(diffDigits(x.text, unit) === 1 && x.conf < 50));
  const n = d.marks.length, hit = d.marks.filter((x) => x.ok).length;
  const traceOk = n ? hit >= Math.ceil(n * 2 / 3) : true, traceBad = n ? hit <= Math.floor(n / 3) : false;
  const doorSame = traceOk && d.wallOk, doorDiff = traceBad || (!d.wallOk && !traceOk) || (!n && !d.wallOk);
  const diffs = d.marks.filter((x) => !x.ok).map((x) => x.n).concat(d.wallOk ? [] : ['복도 벽 색']).join(', ');
  if (!mine && other) return { cls: 'bad', kind: 'num', big: '다른 집이에요', sub: `사진 속 호수판은 ${other.text}호예요. 우리 집은 ${unit}호입니다.`, where: other.text };
  if (mine && doorSame) return { cls: 'ok', kind: 'ok', big: '우리 집 맞아요', sub: `호수(${unit}호)도 같고, 우리 집 문의 흔적${n ? ` ${hit}/${n}곳` : ''}과 벽 색도 같아요.` };
  if (mine && doorDiff) return { cls: 'bad', kind: 'dong', big: '호수는 같은데, 다른 동 같아요', sub: `호수판은 ${unit}호로 같지만 우리 집과 다른 점이 있어요 (${diffs}). 같은 호수의 다른 동에 놓였을 가능성이 높아요.` };
  if (mine) return { cls: 'warn', kind: 'part', big: '확인이 필요해요', sub: `호수는 같지만 문 흔적이 일부만 맞아요(${hit}/${n}곳). 사진이 흐리거나 물건에 가려졌을 수 있어요.` };
  if (n && doorSame) return { cls: 'ok', kind: 'ok', big: '우리 집 맞아요', sub: `호수판은 안 보이지만, 우리 집 문의 흔적 ${hit}/${n}곳과 벽 색이 같아요.` };
  if (doorDiff) return { cls: 'bad', kind: 'door', big: '우리 집 문이 아니에요', sub: `호수판은 안 보이지만 우리 집과 다른 점이 있어요 (${diffs || '문 모습'}).` };
  return { cls: 'warn', kind: 'unknown', big: '판단하기 어려워요', sub: '호수판이 안 보이고 문 흔적도 애매해요. 기사님께 문과 호수판이 함께 보이게 다시 찍어 달라고 요청해 보세요.' };
}
async function analyze(el, unit, onStep) {
  onStep('① 사진 속 호수판을 읽는 중…');
  const r = await readNumbers(el);
  onStep('② 우리 집 문의 흔적(도어락·스티커·흠집)과 벽 색을 비교하는 중…');
  const plate = (r.found.find((x) => x.text === unit) || r.best || {}).box || null;
  const d = await compareDoor(el, plate, unit);
  onStep('');
  return { r, d, v: decide(r, d, unit) };
}
async function check() {
  $('checkBtn').disabled = true;
  try {
    const unit = $('unit').value.replace(/\D/g, '');
    await imgReady(delEl); await imgReady(homeEl);
    const { r, d, v } = await analyze(delEl, unit, progress);
    show(v, r, d, unit);
  } catch (e) { console.error(e); progress('분석 중 문제가 생겼어요: ' + e.message); }
  $('checkBtn').disabled = false;
}
$('checkBtn').onclick = check;

const pct = (v) => Math.max(0, Math.min(100, Math.round(v * 100)));
function evidenceHTML(r, d, unit) {
  const ev = [];
  ev.push(r.found.length ? `<b>① 호수판 글자</b> 사진에서 ${r.found.map((x) => `${x.text}(확신 ${Math.round(x.conf)}%)`).join(', ')}를 읽었어요. 우리 집은 ${unit}호.` : '<b>① 호수판 글자</b> 사진에서 호수판 숫자를 찾지 못했어요.');
  if (d.marks.length) {
    const hit = d.marks.filter((x) => x.ok).length;
    ev.push(`<b>② 문의 생활 흔적</b> 등록한 ${d.marks.length}곳 중 <b>${hit}곳</b>이 같아요.` + d.marks.map((x) => `<div class="mrow"><span>${x.n}</span><div class="bar"><i class="${x.ok ? '' : 'no'}" style="width:${pct(x.v)}%"></i></div><b class="${x.ok ? 'tok' : 'tbad'}">${pct(x.v)}% ${x.ok ? '같음' : '다름'}</b></div>`).join(''));
  } else ev.push('<b>② 문의 생활 흔적</b> 등록한 흔적이 없어요. 1번에서 도어락·스티커 같은 흔적을 골라 두면 다른 동 오배송까지 잡아내요.');
  ev.push(`<b>③ 복도 벽 색</b> 우리 집과의 색 차이 ${d.wall.toFixed(1)} → <b class="${d.wallOk ? 'tok' : 'tbad'}">${d.wallOk ? '비슷해요' : '달라요'}</b> <span class="small">(${WALL_OK} 미만이면 같은 색)</span>`);
  return ev.map((t) => `<li>${t}</li>`).join('');
}
function show(v, r, d, unit) {
  $('resultCard').hidden = false;
  $('verdict').className = v.cls; $('vBig').textContent = v.big; $('vSub').textContent = v.sub;
  $('evidence').innerHTML = evidenceHTML(r, d, unit);
  drawView($('view'), delEl, r, d, unit);
  if (v.cls !== 'ok') { $('report').value = reportText(v, unit); $('reportBox').hidden = false; } else $('reportBox').hidden = true;
  const st = load(); st.hist = [{ t: new Date().toLocaleString('ko-KR'), cls: v.cls, big: v.big }].concat(st.hist || []).slice(0, 20); save(st); drawHist();
  $('resultCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
// 사진 위에 찾은 호수판과 흔적 위치 표시
function drawView(c, el, r, d, unit) {
  const g = c.getContext('2d'); c.width = el.naturalWidth; c.height = el.naturalHeight; g.drawImage(el, 0, 0);
  const lw = Math.max(4, c.width / 170), fs = Math.round(c.width / 26); g.lineWidth = lw; g.font = `bold ${fs}px sans-serif`;
  const label = (t, x, y, col) => { const tw = g.measureText(t).width; g.fillStyle = 'rgba(0,0,0,.6)'; g.fillRect(x, y - fs - 6, tw + 10, fs + 8); g.fillStyle = col; g.fillText(t, x + 5, y - 6); };
  // 다른 흔적은 "우리 집이라면 있어야 할 자리"에 점선으로 표시 (두 사진의 호수판 위치로 맞춤)
  const hp = load().plate, dp = (r.found.find((x) => x.text === unit) || r.best || {}).box;
  const ms = marks();
  const expect = (i) => {
    const hr = Door.rect(homeEl, ms[i]);
    if (hp && dp) { const k = (dp.x1 - dp.x0) / (hp.x1 - hp.x0); return { x: dp.x0 + (hr.x - hp.x0) * k, y: dp.y0 + (hr.y - hp.y0) * k, w: hr.w * k }; }
    const k = el.naturalWidth / homeEl.naturalWidth; return { x: hr.x * k, y: hr.y * k * (el.naturalHeight / el.naturalWidth) / (homeEl.naturalHeight / homeEl.naturalWidth), w: hr.w * k };
  };
  d.marks.forEach((m, i) => {
    const col = m.ok ? '#19c08f' : '#ff5a4e', b = m.ok ? m : expect(i);
    g.strokeStyle = col; g.setLineDash(m.ok ? [] : [lw * 2.5, lw * 1.5]); g.strokeRect(b.x, b.y, b.w, b.w); g.setLineDash([]);
    label(`${m.n} ${m.ok ? '같음' : '다름'}`, b.x, b.y, col);
  });
  r.found.forEach((x) => {
    const good = x.text === unit, col = good ? '#19c08f' : '#ff5a4e', p = 8; g.strokeStyle = col;
    g.strokeRect(x.box.x0 - p, x.box.y0 - p, x.box.x1 - x.box.x0 + 2 * p, x.box.y1 - x.box.y0 + 2 * p);
    label(good ? `${x.text}호 같음` : `${x.text}호 다름`, x.box.x0 - p, x.box.y1 + p + fs + 10, col);
  });
}
function reportText(v, unit) {
  const st = load(), dong = st.dong ? `${st.dong}동 ` : '';
  const now = new Date(); const t = `${now.getMonth() + 1}월 ${now.getDate()}일 ${now.getHours()}시 ${String(now.getMinutes()).padStart(2, '0')}분`;
  const head = `안녕하세요. ${t}에 배달 완료 사진을 받았는데, `, tail = ' 배달 완료 사진을 함께 보내드리니 확인과 회수 또는 재배달 부탁드립니다.';
  if (v.kind === 'num') return `${head}사진 속 호수판이 ${v.where}호로 보입니다. 저희 집은 ${dong}${unit}호입니다.${tail}`;
  if (v.kind === 'dong') return `${head}사진 속 호수는 저희 집과 같은 ${unit}호이지만 현관문의 도어락·스티커와 복도 벽 색이 저희 집과 다릅니다. 같은 ${unit}호인 다른 동에 놓인 것 같습니다. 저희 집은 ${dong}${unit}호입니다.${tail}`;
  if (v.kind === 'door') return `${head}사진 속 현관문의 도어락·스티커와 벽 색이 저희 집(${dong}${unit}호)과 다릅니다. 다른 집 앞에 놓인 것 같습니다.${tail}`;
  return `${head}사진만으로는 저희 집(${dong}${unit}호) 앞이 맞는지 확인이 어렵습니다. 실제 배달한 위치를 확인해 주시기 바랍니다.`;
}
$('copyBtn').onclick = async () => {
  try { await navigator.clipboard.writeText($('report').value); $('copyState').textContent = '복사했어요.'; }
  catch (e) { $('report').select(); $('copyState').textContent = '글을 길게 눌러 복사해 주세요.'; }
};
function drawHist() {
  const h = load().hist || [];
  $('hist').innerHTML = h.length ? h.map((x) => `<li><span>${x.t}</span><span class="tag ${x.cls}">${x.big}</span></li>`).join('') : '<li class="small">아직 없어요.</li>';
}

// ---------- 시작 ----------
(async () => {
  const st = load(); if (st.unit) $('unit').value = st.unit; if (st.dong) $('dong').value = st.dong;
  if (st.home) { homeEl = $('homeImg'); homeEl.src = st.home; await imgReady(homeEl); $('markBox').hidden = false; drawMarks(); $('homeState').textContent = '등록한 현관 사진이 있어요.'; }
  drawHist(); updateBtn();
  // 시연용: 주소 끝에 #demo=mine_food / mine_box / dong_food / num_box
  const m = location.hash.match(/demo=(\w+)/);
  if (m) { $('unit').value = '1203'; $('dong').value = '101'; saveUnit(); await setHome('samples/home.jpg', false, SAMPLE_MARKS); const el = document.querySelector(`#samples img[data-k="${m[1]}"]`); if (el) { pick(m[1]); await setDelivery(el.src); await check(); } }
})();
