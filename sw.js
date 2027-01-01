/* sw.js —— Service Worker。
 *
 * ⚠️ 同源文件（HTML/CSS/JS）用 **NetworkFirst**，不是 CacheFirst。
 *
 * 为什么改（2027-01 真实事故）：
 * 之前是「外壳预缓存 + CacheFirst」，缓存名带版本号。它有个致命前提 ——
 * **改任何 css/js 都必须同时改版本号**，否则浏览器永远读旧缓存。
 * 实际开发里改样式忘了升版本，页面就一直是旧设计：本地截图看着没变，
 * 用户以为改完没生效。这个坑太容易踩，不能靠自觉守。
 *
 * 现在的策略：
 *   1. 同源 → 先走网络（拿到就是最新的），失败才读缓存 → 离线仍可用；
 *   2. 词书原始文件（raw.githubusercontent.com）→ 仍然 CacheFirst，
 *      因为词书内容几乎不变，重复下载既慢又费流量；
 *   3. 导航请求失败 → 回退 index.html（hash 路由刷新子页靠它）。
 *
 * 代价是每次在线打开会多一次网络往返；首页只有几百 KB，可接受。
 * SW_VERSION 仍与 package.json 保持一致（有 check:sw 守着），
 * 它的作用从「刷新缓存的唯一手段」变成「让旧缓存被清掉」。*/

const SW_VERSION = '1.2.0'

const SHELL_CACHE = `wordlens-shell-${SW_VERSION}`
const RAW_CACHE = `wordlens-raw-${SW_VERSION}`
const RAW_CACHE_LIMIT = 60

// 外壳清单：不写 `data/catalog.json` 就会「离线能打开但列表空白」
const SHELL = [
  './',
  'index.html',
  'css/base.css',
  'css/glass.css',
  'js/app.js',
  'js/catalog.js',
  'js/demo.js',
  'js/drill.js',
  'js/idb.js',
  'js/lrc.js',
  'js/parse.js',
  'js/plan.js',
  'js/reader.js',
  'js/review.js',
  'js/speech.js',
  'js/srs.js',
  'js/store.js',
  'js/today.js',
  'js/ui.js',
  'js/vault.js',
  'js/version.js',
  'data/catalog.json',
  'data/path.json',
  'manifest.webmanifest',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/apple-touch-icon.png',
]

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL_CACHE)
      // 逐条 add 而不是 addAll：一条 404 就让整个安装失败的话，
      // 用户会永远拿不到新版本，排查还特别难。
      await Promise.all(
        SHELL.map((url) =>
          cache.add(new Request(url, { cache: 'reload' })).catch(() => {
            console.warn('[sw] 预缓存失败：' + url)
          }),
        ),
      )
      await self.skipWaiting()
    })(),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys()
      await Promise.all(
        keys
          .filter((key) => key.startsWith('wordlens-') && key !== SHELL_CACHE && key !== RAW_CACHE)
          .map((key) => caches.delete(key)),
      )
      await self.clients.claim()
    })(),
  )
})

/** 把缓存裁到上限条数（keys 的顺序即写入顺序）*/
async function trimCache(cacheName, limit) {
  const cache = await caches.open(cacheName)
  const keys = await cache.keys()
  if (keys.length <= limit) return
  await Promise.all(keys.slice(0, keys.length - limit).map((req) => cache.delete(req)))
}

/** 先网络，失败读缓存。同源资源全走这条。*/
async function networkFirst(request, { fallbackToIndex = false } = {}) {
  const cache = await caches.open(SHELL_CACHE)
  try {
    const response = await fetch(request)
    // 只缓存成功的 GET；opaque / 4xx 存进去只会让下次更糟
    if (response && response.ok && request.method === 'GET') {
      await cache.put(request, response.clone()).catch(() => {})
    }
    return response
  } catch (err) {
    const hit = await cache.match(request, { ignoreSearch: true })
    if (hit) return hit
    if (fallbackToIndex) {
      const fallback = await cache.match('index.html')
      if (fallback) return fallback
    }
    throw err
  }
}

/** 先缓存，未命中再请求。词书源走这条。*/
async function cacheFirst(request) {
  const cache = await caches.open(RAW_CACHE)
  const hit = await cache.match(request)
  if (hit) return hit
  try {
    const response = await fetch(request)
    if (response.ok) {
      await cache.put(request, response.clone())
      await trimCache(RAW_CACHE, RAW_CACHE_LIMIT)
    }
    return response
  } catch (err) {
    return new Response('', { status: 504, statusText: '词书源不可达' })
  }
}

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return

  const url = new URL(request.url)

  // 词书源：内容几乎不变，缓存优先
  if (url.hostname === 'raw.githubusercontent.com') {
    event.respondWith(cacheFirst(request))
    return
  }

  // 同源外壳与数据：网络优先，离线回退缓存
  if (url.origin === self.location.origin) {
    event.respondWith(networkFirst(request, { fallbackToIndex: request.mode === 'navigate' }))
  }
})
