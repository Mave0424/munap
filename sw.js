// 문앞 판독기 서비스워커: 다른 앱에서 "공유"로 보낸 사진을 받아 화면에 넘김(사진은 이 휴대폰 안에만 잠깐 보관)
const CACHE = 'munap-share';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method === 'POST' && url.pathname.endsWith('/share')) {
    e.respondWith((async () => {
      const form = await e.request.formData();
      const file = form.get('photo');
      if (file) {
        const c = await caches.open(CACHE);
        await c.put('shared-photo', new Response(file, { headers: { 'Content-Type': file.type || 'image/jpeg' } }));
      }
      return Response.redirect('./?shared=1', 303);
    })());
  }
});
