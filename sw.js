// 온라인이면 최신 파일을, 오프라인이면 저장해 둔 파일을 쓴다.
const CACHE = 'work-pay'
const FILES = ['./', 'style.css', 'app.js', 'pay.js', 'manifest.webmanifest', 'icon.png']
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES))))
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(async res => {
    if (res.ok) await (await caches.open(CACHE)).put(e.request, res.clone())
    return res
  }).catch(() => caches.match(e.request, { ignoreSearch: true })))
})
