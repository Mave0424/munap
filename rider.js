// 기사님 모드(배달앱 연계 시연) + 다른 앱에서 공유받은 사진 처리 + 설치형 웹앱 등록
(() => {
  const $ = (id) => document.getElementById(id);

  // ---------- 화면 전환 ----------
  function mode(rider) {
    $('userMode').style.display = rider ? 'none' : 'grid';
    $('riderMode').style.display = rider ? 'grid' : 'none';
    $('riderMode').hidden = !rider;
    $('tabUser').classList.toggle('on', !rider); $('tabRider').classList.toggle('on', rider);
    if (rider) { location.hash = 'rider'; ensureCustomer(); } else if (location.hash === '#rider') history.replaceState(null, '', location.pathname + location.search);
  }
  $('tabUser').onclick = () => mode(false);
  $('tabRider').onclick = () => mode(true);

  // ---------- 기사님 모드 ----------
  let rEl = null;
  async function setR(url) {
    const small = await shrink(url, 1280);
    $('rImg').src = small; $('rImg').hidden = false; rEl = $('rImg'); await imgReady(rEl);
    await riderCheck();
  }
  function markR(k) { document.querySelectorAll('#rSamples img').forEach((x) => x.classList.toggle('on', x.dataset.k === k)); }
  document.querySelectorAll('#rSamples img').forEach((x) => { x.onclick = () => { markR(x.dataset.k); setR(x.src); }; });
  $('rFile').onchange = async (e) => { if (e.target.files[0]) { markR(null); setR(await fileToURL(e.target.files[0])); } };

  // 고객의 "문 지문"(등록한 집). 이 시연에서는 받는 사람 화면에 등록한 집, 없으면 예시 집을 씀
  async function ensureCustomer() {
    if (!homeEl || !homeEl.naturalWidth) { $('unit').value = '1203'; $('dong').value = '101'; saveUnit(); await setHome('samples/home.jpg', false, SAMPLE_MARKS); }
    const st = load(); $('rUnit').value = st.unit || '1203';
    $('rAddr').textContent = `${st.dong ? st.dong + '동 ' : ''}${st.unit || '1203'}호`;
  }
  async function riderCheck() {
    await ensureCustomer();
    const unit = $('rUnit').value.replace(/\D/g, '');
    $('rResult').hidden = true;
    try {
      const { r, d, v } = await analyze(rEl, unit, (t) => { $('rProgress').textContent = t.replace('우리 집', '고객 집'); });
      const RIDER = {
        ok: ['배달 완료 처리 OK', `호수와 고객 집 문의 흔적이 모두 같아요. 고객에게 "AI 확인 완료" 표시와 함께 사진이 전송됩니다.`, ['완료 전송']],
        num: ['잠깐! 다른 집이에요', `주문은 ${unit}호, 사진 속 호수판은 ${v.where}호입니다. 물건을 다시 확인해 주세요.`, ['다시 찍기', '그래도 완료(사유 입력)']],
        dong: ['잠깐! 동을 확인하세요', `호수(${unit}호)는 같지만 고객이 등록한 문의 흔적과 달라요. 다른 동의 ${unit}호일 수 있어요.`, ['동 다시 확인', '그래도 완료(사유 입력)']],
        door: ['잠깐! 고객 집 문이 아니에요', '호수판은 안 보이고, 문의 흔적이 고객 집과 달라요.', ['다시 찍기']],
        part: ['한 번 더 찍어 주세요', '호수는 같지만 문의 흔적이 일부만 보여요. 문 전체가 나오게 찍어 주세요.', ['다시 찍기', '완료 전송']],
        unknown: ['호수판과 문이 보이게 찍어 주세요', '호수판과 문 전체가 함께 나오게 한 번 더 찍어 주세요.', ['다시 찍기']],
      }[v.kind];
      $('rVerdict').className = v.cls; $('rBig').textContent = RIDER[0]; $('rSub').textContent = RIDER[1];
      $('rEvidence').innerHTML = evidenceHTML(r, d, unit).replaceAll('우리 집', '고객 집');
      drawView($('rView'), rEl, r, d, unit);
      $('rActions').innerHTML = RIDER[2].map((a) => `<button type="button" disabled title="시연 화면이라 실제로 전송되지 않아요">${a}</button>`).join('') + '<span class="small">(시연 화면: 버튼은 동작하지 않아요)</span>';
      $('rResult').hidden = false; $('rProgress').textContent = '';
      if (navigator.vibrate && v.cls === 'bad') navigator.vibrate([200, 100, 200]);
      $('rResult').scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (e) { console.error(e); $('rProgress').textContent = '확인 중 문제가 생겼어요: ' + e.message; }
  }

  // ---------- 설치형 웹앱(공유 목록에 뜨기 위해 필요) ----------
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch((e) => console.warn('sw', e));
  if (/Android/i.test(navigator.userAgent) && !matchMedia('(display-mode: standalone)').matches) $('installTip').hidden = false;

  // ---------- 다른 앱에서 "공유"로 받은 사진 ----------
  (async () => {
    if (location.hash === '#rider') mode(true);
    if (!new URLSearchParams(location.search).has('shared')) return;
    history.replaceState(null, '', location.pathname);
    try {
      const c = await caches.open('munap-share'); const res = await c.match('shared-photo');
      if (!res) return;
      const url = URL.createObjectURL(await res.blob()); await c.delete('shared-photo');
      mode(false); pick(null); await setDelivery(url);
      if (!$('checkBtn').disabled) { progress('공유받은 사진을 바로 판독합니다…'); await check(); }
      else progress('공유받은 사진을 넣었어요. 먼저 1번에서 우리 집을 등록해 주세요.');
    } catch (e) { console.warn(e); }
  })();
})();
