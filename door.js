// 문 흔적 비교 — 같은 호수라도 다른 동이면 도어락·스티커·흠집·벽 색이 다르다.
// 우리 집 현관 사진에서 고른 "흔적" 조각을 배달 사진 안에서 찾아, 같은 물건인지 AI 이미지 인식으로 비교한다.
const Door = (() => {
  // 사진을 작은 캔버스로 (빠른 1차 탐색용)
  function small(el, W) {
    const c = document.createElement('canvas'); c.width = W; c.height = Math.round(el.naturalHeight * W / el.naturalWidth);
    c.getContext('2d').drawImage(el, 0, 0, c.width, c.height);
    return { c, d: c.getContext('2d').getImageData(0, 0, c.width, c.height).data };
  }
  function crop(el, x, y, w, h, out = 224) {
    const c = document.createElement('canvas'); c.width = out; c.height = out;
    c.getContext('2d').drawImage(el, x, y, w, h, 0, 0, out, out); return c;
  }
  // 흔적 조각의 픽셀 영역 (mark: 사진 폭 기준 비율 좌표 x,y,s)
  function rect(el, m) {
    const W = el.naturalWidth, H = el.naturalHeight, s = m.s * W;
    return { x: m.x * W - s / 2, y: m.y * H - s / 2, w: s, h: s };
  }
  // 1차: 색까지 포함한 정규화 상관(NCC)으로 비슷한 자리 후보를 고름
  function nccCandidates(tpl, img, tw, k = 4) {
    const { c: tc, d: td } = tpl, { c: ic, d: id } = img;
    const T = tw, n = T * T * 3; let tm = 0;
    for (let i = 0, p = 0; i < T * T; i++, p += 4) tm += td[p] + td[p + 1] + td[p + 2];
    tm /= n; const tv = new Float32Array(n); let ts = 0;
    for (let i = 0, p = 0, q = 0; i < T * T; i++, p += 4) for (let ch = 0; ch < 3; ch++, q++) { tv[q] = td[p + ch] - tm; ts += tv[q] * tv[q]; }
    ts = Math.sqrt(ts) || 1;
    const IW = ic.width, IH = ic.height, res = [];
    for (let y = 0; y + T <= IH; y += 2) for (let x = 0; x + T <= IW; x += 2) {
      let sm = 0;
      for (let j = 0; j < T; j++) { let p = ((y + j) * IW + x) * 4; for (let i = 0; i < T; i++, p += 4) sm += id[p] + id[p + 1] + id[p + 2]; }
      const mu = sm / n; let num = 0, ss = 0, q = 0;
      for (let j = 0; j < T; j++) { let p = ((y + j) * IW + x) * 4; for (let i = 0; i < T; i++, p += 4) for (let ch = 0; ch < 3; ch++, q++) { const v = id[p + ch] - mu; num += v * tv[q]; ss += v * v; } }
      res.push({ x, y, v: num / (Math.sqrt(ss) * ts || 1) });
    }
    res.sort((a, b) => b.v - a.v);
    const pick = [];
    for (const r of res) { if (pick.every((p) => Math.abs(p.x - r.x) > T * 0.6 || Math.abs(p.y - r.y) > T * 0.6)) pick.push(r); if (pick.length >= k) break; }
    return pick;
  }
  function vec(model, canvas) { return tf.tidy(() => { const v = model.infer(canvas, true).flatten(); return v.div(v.norm()); }); }
  async function cos(a, b) { return (await a.mul(b).sum().data())[0]; }
  // 평균 색(Lab)과 색 차이(ΔE)
  function lab(r, g, b) {
    const f = (u) => { u /= 255; return u > 0.04045 ? Math.pow((u + 0.055) / 1.055, 2.4) : u / 12.92; };
    const R = f(r), G = f(g), B = f(b);
    let X = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047, Y = R * 0.2126 + G * 0.7152 + B * 0.0722, Z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
    const h = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116); X = h(X); Y = h(Y); Z = h(Z);
    return [116 * Y - 16, 500 * (X - Y), 200 * (Y - Z)];
  }
  function meanColor(el, x, y, w, h) {
    const c = document.createElement('canvas'); c.width = 24; c.height = 24;
    c.getContext('2d').drawImage(el, Math.max(0, x), Math.max(0, y), w, h, 0, 0, 24, 24);
    const d = c.getContext('2d').getImageData(0, 0, 24, 24).data; let r = 0, g = 0, b = 0;
    for (let p = 0; p < d.length; p += 4) { r += d[p]; g += d[p + 1]; b += d[p + 2]; }
    const n = d.length / 4; return lab(r / n, g / n, b / n);
  }
  // 벽 색: 호수판 바로 옆·위의 벽 (호수판이 없으면 문 오른쪽 위 벽 자리)
  // 호수판을 둘러싼 띠 모양 자리의 "중간값" 색을 써서, 인터폰·스위치 같은 작은 물건에 덜 흔들리게 함
  function wallColor(el, plate) {
    const W = el.naturalWidth, H = el.naturalHeight;
    if (!plate) return meanColor(el, W * 0.72, H * 0.42, W * 0.08, H * 0.06);
    const pw = plate.x1 - plate.x0, ph = plate.y1 - plate.y0;
    const X0 = Math.max(0, plate.x0 - pw * 0.5), Y0 = Math.max(0, plate.y0 - ph * 1.5), X1 = Math.min(W, plate.x1 + pw * 0.5), Y1 = Math.min(H, plate.y1 + ph * 1.5);
    const c = document.createElement('canvas'), S = 48; c.width = S; c.height = S;
    c.getContext('2d').drawImage(el, X0, Y0, X1 - X0, Y1 - Y0, 0, 0, S, S);
    const d = c.getContext('2d').getImageData(0, 0, S, S).data, L = [], A = [], B = [];
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
      const x = X0 + (i + 0.5) * (X1 - X0) / S, y = Y0 + (j + 0.5) * (Y1 - Y0) / S;
      if (x > plate.x0 - pw * 0.1 && x < plate.x1 + pw * 0.1 && y > plate.y0 - ph * 0.3 && y < plate.y1 + ph * 0.3) continue;
      const p = (j * S + i) * 4, v = lab(d[p], d[p + 1], d[p + 2]); L.push(v[0]); A.push(v[1]); B.push(v[2]);
    }
    const med = (a) => { a.sort((u, v) => u - v); return a[a.length >> 1]; };
    return [med(L), med(A), med(B)];
  }
  // 빛 차이(밝기)는 빼고, 색감(a,b) 위주로 비교
  function dE(a, b) { return Math.sqrt(0.25 * (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2); }

  // 우리 집 흔적의 특징 벡터 (등록할 때 한 번)
  async function markVectors(model, homeEl, marks) {
    return marks.map((m) => { const r = rect(homeEl, m); return vec(model, crop(homeEl, r.x, r.y, r.w, r.h)); });
  }
  // 배달 사진에서 각 흔적을 찾아 닮은 정도 계산
  async function findMarks(model, homeEl, delEl, marks, mvecs) {
    const SW = 200, img = small(delEl, SW), ratio = delEl.naturalWidth / SW, out = [];
    for (let i = 0; i < marks.length; i++) {
      const m = marks[i], r = rect(homeEl, m);
      let best = { v: -1 };
      for (const sc of [0.85, 1.0, 1.15]) {
        const tw = Math.max(10, Math.round(m.s * sc * SW));
        const tc = document.createElement('canvas'); tc.width = tw; tc.height = tw;
        tc.getContext('2d').drawImage(homeEl, r.x, r.y, r.w, r.h, 0, 0, tw, tw);
        const tpl = { c: tc, d: tc.getContext('2d').getImageData(0, 0, tw, tw).data };
        for (const p of nccCandidates(tpl, img, tw, 3)) {
          const x = p.x * ratio, y = p.y * ratio, w = tw * ratio;
          const v = vec(model, crop(delEl, x, y, w, w)); const s = await cos(v, mvecs[i]); v.dispose();
          if (s > best.v) best = { v: s, x, y, w };
        }
        await new Promise((z) => setTimeout(z, 0));
      }
      out.push(best);
    }
    return out;
  }
  return { rect, markVectors, findMarks, wallColor, dE };
})();
