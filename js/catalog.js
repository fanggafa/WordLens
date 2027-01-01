// catalog.js —— 目录加载、词书拉取、解析、缓存。
//
// 为什么词表不在仓库里（PRD §3.1）：
// 967 本词书合计上百 MB，放进仓库既跑不动 CI 也过不了 Pages 的限制。
// 所以只在 data/catalog.json 里存「分类 + 文件路径 + 体积」，真正的 .xlsx 按需拉。

import { parseSheetRows, parseTxt } from './parse.js'
import { idbGet, idbPut, STORES } from './idb.js'

const CATALOG_URL = 'data/catalog.json'
const CACHE_TTL = 30 * 24 * 60 * 60 * 1000

export const NET_HINT =
  '拉取失败。GitHub raw 在中国大陆经常不稳定，可直接重试；多次失败请开代理。'

let catalogPromise = null

/** 目录只拉一次，后续全部走内存 */
export function loadCatalog() {
  if (!catalogPromise) {
    catalogPromise = fetchJson(CATALOG_URL).catch((err) => {
      catalogPromise = null
      throw err
    })
  }
  return catalogPromise
}

export function getCategory(catalog, catId) {
  return (catalog?.categories || []).find((c) => c.id === catId) || null
}

export function getBook(catalog, catId, bookId) {
  const category = getCategory(catalog, catId)
  if (!category) return null
  const book = category.books.find((b) => b.id === bookId)
  return book ? { category, book } : null
}

/** 词书原始文件地址。文件名含中文与空格，必须整段编码，
 * 否则 fetch 会在第一个空格处截断，或者在（ ）上抛 URI 错误。*/
export function rawUrl(catalog, file) {
  const base = catalog?.source?.rawBase || 'https://raw.githubusercontent.com/lilinji/English/main/'
  return base + file.split('/').map((seg) => encodeURIComponent(seg)).join('/')
}

/* ---------------- 网络 ---------------- */

async function fetchWithRetry(url, { attempts = 3, timeout = 25000 } = {}) {
  let lastError = null
  for (let i = 0; i < attempts; i++) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeout)
    try {
      const res = await fetch(url, { signal: controller.signal, mode: 'cors' })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return res
    } catch (err) {
      lastError = err
      // 退避重试：raw 不稳时第一次失败往往只是瞬时抖动
      if (i < attempts - 1) await new Promise((r) => setTimeout(r, 600 * (i + 1)))
    } finally {
      clearTimeout(timer)
    }
  }
  throw new Error(`${NET_HINT}（${lastError?.message || '未知错误'}）`)
}

async function fetchJson(url) {
  const res = await fetchWithRetry(url)
  return res.json()
}

export async function fetchText(url) {
  const res = await fetchWithRetry(url)
  return res.text()
}

export async function fetchBlob(url) {
  const res = await fetchWithRetry(url)
  return res.blob()
}

/* ---------------- SheetJS ---------------- */

let sheetJsPromise = null

/** 按需加载 SheetJS（本地 vendor，不依赖 CDN）。
 * 走 <script> 而不是 import：它是 UMD，没有 ESM 入口，
 * 而且只会在「用户真的点开一本 xlsx 词书」时才需要。*/
export function loadSheetJs() {
  if (window.XLSX) return Promise.resolve(window.XLSX)
  if (sheetJsPromise) return sheetJsPromise
  sheetJsPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = 'vendor/xlsx.full.min.js'
    script.async = true
    script.onload = () => (window.XLSX ? resolve(window.XLSX) : reject(new Error('XLSX 未挂载')))
    script.onerror = () => {
      sheetJsPromise = null
      reject(new Error('表格解析库加载失败，请检查网络后重试'))
    }
    document.head.appendChild(script)
  })
  return sheetJsPromise
}

/* ---------------- 词表 ---------------- */

/** 解析一本词书：返回词条数组。
 * 缓存命中时也能返回旧数据（先给用户看，再后台刷新的事没做，
 * 因为 30 天 TTL 已经足够 —— 词书本身很少变）。*/
export async function loadBookWords(catalog, book, { force = false, onStage } = {}) {
  if (!force) {
    const cached = await idbGet(STORES.wordlists, book.id)
    if (cached && cached.entries?.length && Date.now() - (cached.at || 0) < CACHE_TTL) {
      onStage?.('cache')
      return { entries: cached.entries, fromCache: true }
    }
  }

  onStage?.('fetch')
  const url = rawUrl(catalog, book.file)
  let entries = []

  if (book.ext === 'txt' || book.ext === 'csv') {
    const text = await fetchText(url)
    entries = parseTxt(text)
  } else {
    const res = await fetchWithRetry(url)
    const buffer = await res.arrayBuffer()
    onStage?.('parse')
    const XLSX = await loadSheetJs()
    const wb = XLSX.read(new Uint8Array(buffer), { type: 'array' })
    // 多工作表时取行数最多的那个：有些词书第一页是「说明」或「目录」
    let best = null
    for (const name of wb.SheetNames) {
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, blankrows: false })
      if (!best || rows.length > best.length) best = rows
    }
    entries = parseSheetRows(best || [])
  }

  if (!entries.length) {
    throw new Error('这本书没解出词条。可能格式特殊，换一本试试。')
  }

  await idbPut(STORES.wordlists, { id: book.id, entries, at: Date.now() })
  return { entries, fromCache: false }
}

/* ---------------- 搜索（纯函数，可单测） ---------------- */

/** 搜词书：分类名与词书名都匹配，空查询返回全部 */
export function searchBooks(catalog, query) {
  const q = String(query || '').trim().toLowerCase()
  const out = []
  for (const category of catalog?.categories || []) {
    for (const book of category.books) {
      if (!q || book.name.toLowerCase().includes(q) || category.name.toLowerCase().includes(q)) {
        out.push({ category, book })
      }
    }
  }
  return out
}

/** 搜词条：只匹配英文单词（释义搜索会把「的」这种字命中到几乎每一行）*/
export function searchEntries(entries, query, limit = 60) {
  const q = String(query || '').trim().toLowerCase()
  if (!q) return []
  const out = []
  for (const entry of entries || []) {
    if (entry.word.toLowerCase().includes(q)) {
      out.push(entry)
      if (out.length >= limit) break
    }
  }
  return out
}

/** 取一个随机词：今日页的「建议记词」用 */
export function pickRandom(entries, count, rand = Math.random) {
  const pool = [...(entries || [])]
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[pool[i], pool[j]] = [pool[j], pool[i]]
  }
  return pool.slice(0, Math.max(0, count))
}

/* ---------------- 分页（纯函数，可单测） ---------------- */

/** 每页条数。50 是折中：
 * - 单页 50 行 DOM，手机上滚到底约 8~10 屏，读完一段正好翻页；
 * - 实测最大的词书有 2798 词（20 天背完四级核心词汇），原本一次全渲染；
 *   50 条/页之后首屏只排 50 行，页码上限 56，翻页不会点到手软。
 * 不继续加大：页数变少的同时单页 DOM 变长，首屏排版时间会明显上升，
 * 而这正是要压下去的东西。*/
export const PAGE_SIZE = 50

/** 把列表切成一页。
 * 越界页码一律夹到合法范围（`page` 为 0 / 负数 / 超过末页都不返回空列表）——
 * 筛选后结果变少时页码会越界，若不夹紧，界面会显示「没有匹配」而其实有数据。*/
export function paginate(items, page = 1, pageSize = PAGE_SIZE) {
  const list = Array.isArray(items) ? items : []
  // pageSize 非法（0 / 负数 / NaN / 非数字）时**回落到默认值**，不是夹成 1。
  // 夹成 1 的话每页只剩一条 —— 词表会变成 2798 页，比不分页还糟。
  // 这里踩过一次：`Math.max(1, Math.floor(-3) || PAGE_SIZE)` 里 -3 是 truthy，
  // `||` 不生效，结果 size=1。测试守住了它（tests/catalog.test.js）。
  const requested = Math.floor(Number(pageSize))
  const size = Number.isFinite(requested) && requested >= 1 ? requested : PAGE_SIZE
  const pageCount = Math.max(1, Math.ceil(list.length / size))
  const wanted = Math.floor(Number(page)) || 1
  const current = Math.min(Math.max(1, wanted), pageCount)
  const start = (current - 1) * size
  const slice = list.slice(start, start + size)
  return {
    items: slice,
    page: current,
    pageCount,
    total: list.length,
    start,
    end: start + slice.length,
    hasPrev: current > 1,
    hasNext: current < pageCount,
  }
}
