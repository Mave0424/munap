// 기사님 모드(배달앱 연계 시연) + 다른 앱에서 공유받은 사진 처리 + 설치형 웹앱 등록
(() => {
  const $ = (id) => document.getElementById(id);

  // ---------- 화면 전환 ----------
  function mode(rider) {
    $('userMode').style.display = rider ? 'none' : 'grid';
    $('riderMode').style.display = rider ? 'grid' : 'none';
    $('riderMode').hidden = !rider;
    $('tabUser').classList.toggle('on', !rider); $('tabRider').classList.toggle('on', rider);
    if (rider) location.hash = 'rider'; else if (location.hash === '#rider') history.replaceState(null, '', location.pathname + location.search);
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

  async function riderCheck() {
    const unit = $('rUnit').value.replace(/\D/g, '');
    $('rResult').hidden = true; $('rProgress').textContent = '사진 속 호수판을 확인하는 중…';
    try {
      const r = await readNumbers(rEl);
      const mine = r.found.find((x) => x.text === unit), other = r.found.find((x) => x.text !== unit);
      let cls, big, sub, actions;
      if (mine) { cls = 'ok'; big = '배달 완료 처리 OK'; sub = `사진 속 호수판 ${unit}호가 주문서와 같아요. 고객에게 "AI 호수 확인 완료" 표시와 함께 사진이 전송됩니다.`; actions = ['완료 전송']; }
      else if (other) { cls = 'bad'; big = '잠깐! 다른 집이에요'; sub = `주문은 ${unit}호, 사진 속 호수판은 ${other.text}호입니다. 물건을 다시 확인해 주세요.`; actions = ['다시 찍기', '그래도 완료(사유 입력)']; }
      else { cls = 'warn'; big = '호수판이 안 보여요'; sub = '호수판이 함께 나오게 한 번 더 찍어 주세요. 고객이 우리 집인지 확인할 수 있어요.'; actions = ['다시 찍기']; }
      $('rVerdict').className = cls; $('rBig').textContent = big; $('rSub').textContent = sub;
      $('rActions').innerHTML = actions.map((a) => `<button type="button" disabled title="시연 화면이라 실제로 전송되지 않아요">${a}</button>`).join('') + '<span class="small">(시연 화면: 버튼은 동작하지 않아요)</span>';
      $('rResult').hidden = false; $('rProgress').textContent = '';
      if (navigator.vibrate && cls === 'bad') navigator.vibrate([200, 100, 200]);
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
      mode(false); mark(null); await setDelivery(url);
      if (!$('checkBtn').disabled) { progress('공유받은 사진을 바로 판독합니다…'); await check(); }
      else progress('공유받은 사진을 넣었어요. 먼저 1번에서 우리 집을 등록해 주세요.');
    } catch (e) { console.warn(e); }
  })();
})();
