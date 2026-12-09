// 문앞 판독기 — 배달·택배 문 앞 사진이 우리 집인지 AI가 확인. 모든 처리는 브라우저 안에서만.
const $ = (id) => document.getElementById(id);
const KEY = 'munap-v1';
let homeEl = null, delEl = null, net = null, ocr = null, homeEmb = null;

function load() { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { return {}; } }
function save(o) { try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) {} }
function progress(t) { $('progress').textContent = t; }

// 사진을 줄여 dataURL로 (저장·분석 공통)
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
async function setHome(url, fromUser) {
  const small = await shrink(url, 768);
  $('homeImg').src = small; $('homeImg').hidden = false; homeEl = $('homeImg'); homeEmb = null;
  const st = load(); st.home = small; save(st);
  $('homeState').textContent = '현관 사진을 저장했어요 (이 휴대폰에만).';
  if (fromUser && !$('unit').value) {   // 호수를 안 적었으면 사진에서 읽어 채워 줌
    progress('현관 사진에서 호수판을 읽는 중…');
    const r = await readNumbers(homeEl);
    if (r.best) { $('unit').value = r.best.text; saveUnit(); $('homeState').textContent += ` 사진에서 ${r.best.text}호를 읽었어요. 맞는지 확인해 주세요.`; }
    progress('');
  }
  updateBtn();
}
function saveUnit() { const st = load(); st.unit = $('unit').value.replace(/\D/g, ''); save(st); updateBtn(); }
$('unit').addEventListener('input', saveUnit);
$('homeFile').onchange = async (e) => { if (e.target.files[0]) setHome(await fileToURL(e.target.files[0]), true); };
$('homeSample').onclick = async () => { $('unit').value = '1203'; saveUnit(); await setHome('samples/home.jpg', false); };

// ---------- 2. 배달 사진 ----------
async function setDelivery(url) {
  const small = await shrink(url, 1280);
  $('delImg').src = small; $('delImg').hidden = false; delEl = $('delImg');
  $('resultCard').hidden = true; updateBtn();
}
$('delFile').onchange = async (e) => { if (e.target.files[0]) { mark(null); setDelivery(await fileToURL(e.target.files[0])); } };
document.addEventListener('paste', async (e) => {
  const it = [...(e.clipboardData || {}).items || []].find((i) => i.type.startsWith('image/'));
  if (it) { mark(null); setDelivery(await fileToURL(it.getAsFile())); }
});
function mark(k) { document.querySelectorAll('#samples img').forEach((x) => x.classList.toggle('on', x.dataset.k === k)); }
document.querySelectorAll('#samples img').forEach((x) => { x.onclick = () => { mark(x.dataset.k); setDelivery(x.src); }; });
function updateBtn() { $('checkBtn').disabled = !(delEl && homeEl && $('unit').value.replace(/\D/g, '').length >= 3); }

// ---------- AI ① 글자 인식: 사진 속 호수판 숫자 ----------
async function getOCR() {
  if (ocr) return ocr;
  progress('글자 인식 AI를 불러오는 중… (처음 한 번, 몇 초)');
  ocr = await Tesseract.createWorker('eng');
  await ocr.setParameters({ tessedit_char_whitelist: '0123456789', tessedit_pageseg_mode: '11' });
  return ocr;
}
// 숫자가 잘 보이게: 크게, 흑백, 대비 올림
function prep(el, W = 1600) {
  const s = W / el.naturalWidth;
  const c = document.createElement('canvas'); c.width = W; c.height = Math.round(el.naturalHeight * s);
  const g = c.getContext('2d'); g.drawImage(el, 0, 0, c.width, c.height);
  const d = g.getImageData(0, 0, c.width, c.height), p = d.data;
  for (let i = 0; i < p.length; i += 4) { let v = 0.3 * p[i] + 0.59 * p[i + 1] + 0.11 * p[i + 2]; v = Math.max(0, Math.min(255, (v - 128) * 1.6 + 128)); p[i] = p[i + 1] = p[i + 2] = v; }
  g.putImageData(d, 0, 0); return { canvas: c, scale: s };
}
// 1차: 사진 전체에서 숫자 후보를 넓게 찾고, 2차: 후보 자리만 크게 잘라 한 줄로 다시 읽어 확신도를 올림
async function readNumbers(el) {
  const w = await getOCR();
  // 사진 크기에 따라 읽히는 정도가 달라서, 세 가지 배율로 훑고 후보를 모음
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

// ---------- AI ② 이미지 인식: 현관 모습이 얼마나 닮았나 ----------
async function getNet() {
  if (net) return net;
  progress('이미지 인식 AI(MobileNet)를 불러오는 중…');
  net = await mobilenet.load({ version: 2, alpha: 1.0 });
  return net;
}
async function embed(el) {
  const m = await getNet();
  return tf.tidy(() => { const v = m.infer(el, true).flatten(); return v.div(v.norm()); });
}
async function similarity() {
  if (!homeEmb) homeEmb = await embed(homeEl);
  const e = await embed(delEl);
  const s = (await homeEmb.mul(e).sum().data())[0]; e.dispose();
  return s;
}

// ---------- 판정 ----------
function diffDigits(a, b) { if (a.length !== b.length) return 9; let n = 0; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) n++; return n; }
const SIM_HI = 0.80, SIM_LO = 0.62;
async function check() {
  $('checkBtn').disabled = true;
  try {
    const unit = $('unit').value.replace(/\D/g, '');
    await imgReady(delEl); await imgReady(homeEl);
    progress('① 사진 속 호수판을 읽는 중…');
    const r = await readNumbers(delEl);
    progress('② 우리 집 현관과 닮았는지 비교하는 중…');
    let sim = null; try { sim = await similarity(); } catch (e) { console.warn(e); }
    progress('');
    const mine = r.found.find((x) => x.text === unit);
    const other = r.found.find((x) => x.text !== unit);
    let cls, big, sub, where = null;
    if (mine) { cls = 'ok'; big = '우리 집 맞아요'; sub = `사진 속 호수판이 ${unit}호로 읽혔어요.`; }
    else if (other && diffDigits(other.text, unit) === 1 && other.conf < 50) { cls = 'warn'; big = '확인이 필요해요'; sub = `호수판이 ${other.text}로 읽혔지만 흐릿해요. 우리 집(${unit}호)일 수도 있어요.`; where = other.text; }
    else if (other) { cls = 'bad'; big = '다른 집 같아요'; sub = `사진 속 호수판은 ${other.text}호예요. 우리 집은 ${unit}호입니다.`; where = other.text; }
    else if (sim !== null && sim >= SIM_HI) { cls = 'warn'; big = '우리 집일 가능성이 높아요'; sub = '호수판이 사진에 안 보여서, 현관 모습만 비교했어요.'; }
    else if (sim !== null && sim < SIM_LO) { cls = 'bad'; big = '우리 집 현관과 많이 달라요'; sub = '호수판은 안 보이지만, 현관 모습이 등록한 사진과 달라요.'; }
    else { cls = 'warn'; big = '판단하기 어려워요'; sub = '호수판이 안 보여요. 기사님께 호수판이 보이게 다시 찍어 달라고 요청해 보세요.'; }
    show(cls, big, sub, r, sim, unit, where);
  } catch (e) { console.error(e); progress('분석 중 문제가 생겼어요: ' + e.message); }
  $('checkBtn').disabled = false;
}
$('checkBtn').onclick = check;

function show(cls, big, sub, r, sim, unit, where) {
  $('resultCard').hidden = false;
  $('verdict').className = cls; $('vBig').textContent = big; $('vSub').textContent = sub;
  const ev = [];
  ev.push(r.found.length ? `① 글자 인식: 사진에서 숫자 ${r.found.map((x) => `${x.text}(확신 ${Math.round(x.conf)}%)`).join(', ')} 를 찾았어요.` : '① 글자 인식: 사진에서 호수판 숫자를 찾지 못했어요.');
  if (sim !== null) {
    const pct = Math.max(0, Math.min(100, Math.round(sim * 100)));
    ev.push(`② 이미지 인식: 등록한 우리 집 현관과 닮은 정도 ${pct}%<div class="bar"><i style="width:${pct}%"></i></div><span class="small">아파트 현관은 서로 비슷해서, 이 값만으로는 옆집과 구별하기 어려워요. 그래서 호수판 글자를 먼저 봅니다.</span>`);
  }
  $('evidence').innerHTML = ev.map((t) => `<li>${t}</li>`).join('');
  // 사진 위에 찾은 숫자 위치 표시
  const c = $('view'), g = c.getContext('2d'); c.width = delEl.naturalWidth; c.height = delEl.naturalHeight; g.drawImage(delEl, 0, 0);
  r.found.forEach((x) => {
    const good = x.text === unit; g.lineWidth = Math.max(4, c.width / 160); g.strokeStyle = good ? '#16a37c' : '#e0453a';
    const p = 10; g.strokeRect(x.box.x0 - p, x.box.y0 - p, x.box.x1 - x.box.x0 + 2 * p, x.box.y1 - x.box.y0 + 2 * p);
    g.font = `bold ${Math.round(c.width / 22)}px sans-serif`; g.fillStyle = good ? '#16a37c' : '#e0453a';
    g.fillText(good ? `${x.text} 우리 집` : `${x.text} 다른 집?`, x.box.x0 - p, Math.max(30, x.box.y0 - 2 * p));
  });
  // 신고 문장
  if (cls !== 'ok') {
    const now = new Date(); const t = `${now.getMonth() + 1}월 ${now.getDate()}일 ${now.getHours()}시 ${String(now.getMinutes()).padStart(2, '0')}분`;
    $('report').value = where
      ? `안녕하세요. ${t}에 배달 완료 사진을 받았는데, 사진 속 호수판이 ${where}호로 보입니다. 저희 집은 ${unit}호입니다. ${where}호 앞에 잘못 놓인 것 같으니 확인과 회수 또는 재배달 부탁드립니다. 배달 완료 사진을 함께 보내드립니다.`
      : `안녕하세요. ${t}에 배달 완료 사진을 받았는데, 사진에 호수판이 보이지 않아 저희 집(${unit}호) 앞이 맞는지 확인이 어렵습니다. 문 앞에 물건이 없어서, 실제 배달한 위치를 확인해 주시기 바랍니다.`;
    $('reportBox').hidden = false;
  } else $('reportBox').hidden = true;
  const st = load(); st.hist = [{ t: new Date().toLocaleString('ko-KR'), cls, big, where }].concat(st.hist || []).slice(0, 20); save(st); drawHist();
  $('resultCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
$('copyBtn').onclick = async () => {
  try { await navigator.clipboard.writeText($('report').value); $('copyState').textContent = '복사했어요.'; }
  catch (e) { $('report').select(); $('copyState').textContent = '글을 길게 눌러 복사해 주세요.'; }
};
function drawHist() {
  const h = load().hist || [];
  $('hist').innerHTML = h.length ? h.map((x) => `<li><span>${x.t}</span><span class="tag ${x.cls}">${x.big}${x.where ? ' · ' + x.where + '호' : ''}</span></li>`).join('') : '<li class="small">아직 없어요.</li>';
}

// ---------- 시작 ----------
(async () => {
  const st = load(); if (st.unit) $('unit').value = st.unit;
  if (st.home) { $('homeImg').src = st.home; $('homeImg').hidden = false; homeEl = $('homeImg'); $('homeState').textContent = '등록한 현관 사진이 있어요.'; }
  drawHist(); updateBtn();
  // 시연용: 주소 끝에 #demo=mine_food / mine_box / wrong_food / wrong_box
  const m = location.hash.match(/demo=(\w+)/);
  if (m) { $('unit').value = '1203'; saveUnit(); await setHome('samples/home.jpg', false); const el = document.querySelector(`#samples img[data-k="${m[1]}"]`); if (el) { mark(m[1]); await setDelivery(el.src); await check(); } }
})();
