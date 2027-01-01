/* sw.js —— Service Worker。
 *
 * 两条缓存策略，故意分开：
 * 1. 外壳（HTML/CSS/JS/目录）安装时全量预缓存 —— 它只有几十 KB，全预缓存才能离线打开。
 * 2. 词书原始文件（raw.githubusercontent.com）运行时缓存 + 上限条数 —— 词书一本几百 KB，
 *    全预缓存会把 SW 安装卡住。
 *
 * 缓存名必须带版本号。没有它的话：固定 cacheName + 长保留期，
 * 用户手机上会永久停在旧代码上（改了 JS 也不生效），而且很难察觉。
 * SW_VERSION 必须与 package.json 的 version 一致，有脚本守着。*/

const SW_VERSION = '1.0.1'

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
      // 逐个 add，而不是 addAll：一条 404 就让整个安装失败的话，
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

/** 把缓存裁到上限条数（Map 的插入顺序即写入顺序）*/
async function trimCache(cacheName, limit) {
  const cache = await caches.open(cacheName)
  const keys = await cache.keys()
  if (keys.length <= limit) return
  await Promise.all(keys.slice(0, keys.length - limit).map((req) => cache.delete(req)))
}

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return

  const url = new URL(request.url)

  // 词书源：CacheFirst。词书内容几乎不变，重复拉一遍既慢又浪费流量。
  if (url.hostname === 'raw.githubusercontent.com') {
    event.respondWith(
      (async () => {
        const cache = await caches.open(RAW_CACHE)
        const hit = await cache.match(request)
        if (hit) return hit
        try {
          const response = await fetch(request)
          if (response.ok) {
            await cache.put(request, response.clone())
            event.waitUntil(trimCache(RAW_CACHE, RAW_CACHE_LIMIT))
          }
          return response
        } catch (err) {
          return new Response('', { status: 504, statusText: '词书源不可达' })
        }
      })(),
    )
    return
  }

  // 同源外壳：CacheFirst + 后台不刷新。
  // 用版本号换 cache 名，所以不存在「改了代码还读旧的」的问题。
  if (url.origin === self.location.origin) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(SHELL_CACHE)
        const hit = await cache.match(request, { ignoreSearch: true })
        if (hit) return hit
        try {
          return await fetch(request)
        } catch (err) {
          // 导航请求全部回退到 index.html：hash 路由下刷新子页只能靠它
          if (request.mode === 'navigate') {
            const fallback = await cache.match('index.html')
            if (fallback) return fallback
          }
          throw err
        }
      })(),
    )
  }
})
