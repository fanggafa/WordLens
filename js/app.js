// app.js —— 路由、外壳、TabBar。
//
// 路由用 hash 而不是 History API：GitHub Pages 不支持 rewrite，
// 用真路径会在「直接打开 / 刷新子页」时 404。hash 改动只发生在 # 之后，
// 服务器永远只看到 index.html，零配置就能上线。

import { loadCatalog } from './catalog.js'
import { openSheet, confirmSheet, closeSheet, escapeHtml, toast } from './ui.js'
import { APP_VERSION, APP_SHA, APP_BUILT_AT } from './version.js'
import * as store from './store.js'
import * as vault from './vault.js'
import * as reader from './reader.js'
import * as today from './today.js'
import * as review from './review.js'

/** ISO 时间 → 本地「2027-01-01 20:24」。
 * 不能用 toLocaleString：各浏览器输出格式不一致，设置页里那行会忽长忽短。*/
function formatBuiltAt(iso) {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

const state = {
  catalog: null,
  route: { name: 'vault', params: {} },
}

const view = () => document.getElementById('view')
const headerTitle = () => document.getElementById('header-title')
const headerSub = () => document.getElementById('header-sub')
const backBtn = () => document.getElementById('back-btn')

/* ---------------- 路由表 ---------------- */

function parseRoute(hash) {
  const raw = String(hash || '').replace(/^#\/?/, '')
  // query 单独抽出来：hash 路由下 `#/read?tab=mine` 的 `?tab=mine` 也在 `#` 之后，
  // 不拆开的话 read?tab=mine 会被当成一个完整的路径段。
  const [pathPart, queryPart] = raw.split('?')
  const query = Object.fromEntries(new URLSearchParams(queryPart || ''))
  const parts = pathPart.split('/').filter(Boolean)
  if (!parts.length) return { name: 'vault', params: { ...query } }
  const [head, ...rest] = parts
  switch (head) {
    case 'vault':
      if (rest.length >= 2) return { name: 'book', params: { catId: rest[0], bookId: rest[1] } }
      if (rest.length === 1) return { name: 'category', params: { catId: rest[0] } }
      return { name: 'vault', params: { ...query } }
    case 'cards':
      return { name: 'cards', params: { catId: rest[0], bookId: rest[1] } }
    case 'read':
      if (!rest.length) return { name: 'read', params: { ...query } }
      if (rest[0] === 'mine') return { name: 'lesson', params: { kind: 'mine', id: rest[1] } }
      if (rest[0] === 'nce') return { name: 'lesson', params: { kind: 'nce', book: rest[1], lesson: rest[2] } }
      return { name: 'lesson', params: { kind: 'demo' } }
    case 'today':
      return { name: 'today', params: {} }
    case 'saved':
      return { name: 'saved', params: {} }
    case 'review':
      return { name: 'review', params: { mode: rest[0] || 'due' } }
    default:
      return { name: 'vault', params: {} }
  }
}

const VIEWS = {
  vault: { render: (ctx) => vault.renderIndex(ctx), tab: 'vault' },
  category: { render: (ctx, p) => vault.renderCategory(ctx, p.catId), tab: 'vault' },
  book: { render: (ctx, p) => vault.renderBook(ctx, p.catId, p.bookId), tab: 'vault' },
  cards: { render: (ctx, p) => vault.renderCards(ctx, p.catId, p.bookId), tab: 'vault', chrome: 'bare' },
  read: { render: (ctx, p) => reader.renderHome(ctx, p), tab: 'read' },
  lesson: { render: (ctx, p) => reader.renderLesson(ctx, p), tab: 'read' },
  today: { render: (ctx) => today.render(ctx), tab: 'today' },
  saved: { render: (ctx) => review.renderSaved(ctx), tab: 'saved' },
  review: { render: (ctx, p) => review.renderSession(ctx, p.mode), tab: 'saved' },
}

/* ---------------- 渲染 ---------------- */

async function renderRoute() {
  const route = parseRoute(location.hash)
  const entry = VIEWS[route.name] || VIEWS.vault
  const ctx = {
    catalog: state.catalog,
    go: (path) => { location.hash = path },
    refresh: () => renderRoute(),
    toast,
  }

  setActiveTab(entry.tab)
  document.body.classList.toggle('is-bare', entry.chrome === 'bare')

  try {
    const result = await entry.render(ctx, route.params)
    applyHeader(result)
    view().innerHTML = result.html
    // 每次重渲染把滚动位置回到顶部：否则从长列表进详情会停在页面中间
    if (!result.keepScroll) window.scrollTo({ top: 0 })
    result.mount?.(view(), ctx)
  } catch (err) {
    console.error(err)
    view().innerHTML = `<div class="empty">
      <div class="empty__title">页面没加载出来</div>
      <div>${escapeHtml(err.message || '未知错误')}</div>
      <div class="btn-row" style="justify-content:center;margin-top:14px">
        <button class="btn btn--ghost" onclick="location.reload()">刷新重试</button>
      </div>
    </div>`
    headerTitle().textContent = '出错了'
    headerSub().textContent = ''
  }
  state.route = route
  updateBackButton(route)
}

function applyHeader(result = {}) {
  headerTitle().textContent = result.title || '词镜'
  headerSub().textContent = result.sub || ''
  headerSub().style.display = result.sub ? 'block' : 'none'
}

function setActiveTab(tabId) {
  for (const tab of document.querySelectorAll('.tab')) {
    const active = tab.dataset.tab === tabId
    if (active) tab.setAttribute('aria-current', 'page')
    else tab.removeAttribute('aria-current')
  }
}

function updateBackButton(route) {
  const deep = ['category', 'book', 'lesson', 'review'].includes(route.name)
  backBtn().hidden = !deep
}

function onBack() {
  // 返回走「上一层」而不是 history.back()：
  // 从搜索或分享链接直接进来的用户没有历史，back 会直接退出站点。
  const route = state.route
  if (route.name === 'category') location.hash = '#/vault'
  else if (route.name === 'book') location.hash = `#/vault/${route.params.catId}`
  else if (route.name === 'lesson') location.hash = '#/read'
  else if (route.name === 'review') location.hash = '#/saved'
  else history.length > 1 ? history.back() : (location.hash = '#/vault')
}

/* ---------------- 设置 ---------------- */

function openSettings() {
  const endpoint = store.getEndpoint()
  const nceBase = store.getNceBase()
  const savedCount = store.getSavedList().length
  const cardCount = store.getCards().length

  openSheet({
    title: '设置',
    body: `
      <div class="section">
        <div class="section__head"><div class="section__title">本机数据</div></div>
        <div class="note-block">
          <div class="row" style="padding:0">
            <div class="row__main"><div class="row__title">已存生词 / 复习卡</div>
              <div class="row__desc">全部存在浏览器本地，不上传</div></div>
            <div class="row__tail">${savedCount} / ${cardCount}</div>
          </div>
        </div>
      </div>

      <div class="section">
        <div class="section__head"><div class="section__title">可选：新概念资源地址</div></div>
        <p class="sheet__desc">默认用公开资源站点。若它不可用，可在自己的服务器放一套
        LRC + MP3（目录结构：<code>/1/001.lrc</code>），填到下面。</p>
        <input class="input" id="nce-base" style="margin-top:8px"
          placeholder="https://your-host/nce" value="${escapeHtml(nceBase)}">
      </div>

      <div class="section">
        <div class="section__head"><div class="section__title">可选：本机批改地址</div></div>
        <p class="sheet__desc">短写的「批改」按钮会 POST 到该地址。只在你自己的电脑（localhost）上有效，
        不填就只用「复制批改提示词」。</p>
        <input class="input" id="dsh-endpoint" style="margin-top:8px"
          placeholder="http://localhost:8787/grade" value="${escapeHtml(endpoint)}">
      </div>

      <p class="sheet__desc">深色模式跟随系统设置，不提供手动切换。</p>
    `,
    // 主操作与版本行都放页脚（固定，不随内容滚动）。
    // 「保存」原先在正文末尾 —— 设置内容本来就占满一屏，主按钮被推到折叠线以下，
    // 用户得先滚动才看得见「怎么算保存成功」。版本行同理：
    // 它要滚到最下面才出现，等于没有。页脚位置也符合两者的性质：
    // 一个是这一屏的主操作，一个是「关于这次构建」的元信息。
    footer: `
      <div class="btn-row">
        <button class="btn btn--primary" data-act="save-settings" style="flex:1">保存</button>
        <button class="btn btn--danger" data-act="clear-all" style="flex:1">清空数据</button>
      </div>
      <div class="ver-line" id="ver-line">
        <span class="ver-line__v">v${escapeHtml(APP_VERSION)}</span>
        <span class="ver-line__sep">·</span>
        <span class="ver-line__sha">${escapeHtml(APP_SHA)}</span>
        <span class="ver-line__sep">·</span>
        <span class="ver-line__at">${escapeHtml(formatBuiltAt(APP_BUILT_AT))}</span>
        <button class="ver-line__copy" data-act="copy-version">复制</button>
      </div>
    `,
    onMount: (mask) => {
      mask.addEventListener('click', async (evt) => {
        const act = evt.target.closest('[data-act]')?.dataset.act
        if (act === 'save-settings') {
          store.setNceBase(mask.querySelector('#nce-base').value)
          store.setEndpoint(mask.querySelector('#dsh-endpoint').value)
          closeSheet()
          toast('已保存')
        }
        if (act === 'copy-version') {
          // 报 bug 时最省事的凭证：版本 + sha + 构建时间一次拷走。
          const text = `WordLens v${APP_VERSION} · ${APP_SHA} · ${formatBuiltAt(APP_BUILT_AT)}`
          try {
            await navigator.clipboard.writeText(text)
            toast('版本信息已复制')
          } catch (err) {
            // 剪贴板在非安全上下文不可用，退回「显示出来让用户自己选」
            toast(text)
          }
        }
        if (act === 'clear-all') {
          const ok = await confirmSheet({
            title: '清空本机数据？',
            desc: '生词本、复习进度、草稿、错词全部删除，无法恢复。',
            confirmText: '清空',
            danger: true,
          })
          if (ok) {
            store.clearAll()
            closeSheet()
            toast('已清空')
            renderRoute()
          }
        }
      })
    },
  })
}

/* ---------------- 启动 ---------------- */

async function boot() {
  document.getElementById('back-btn').addEventListener('click', onBack)
  document.getElementById('settings-btn').addEventListener('click', openSettings)
  document.querySelector('.tabbar').addEventListener('click', (evt) => {
    const tab = evt.target.closest('.tab')
    if (tab) location.hash = tab.dataset.path
  })

  document.body.addEventListener('click', (evt) => {
    const link = evt.target.closest('[data-go]')
    if (link) {
      evt.preventDefault()
      location.hash = link.dataset.go
    }
  })

  store.touchProgress()

  try {
    state.catalog = await loadCatalog()
  } catch (err) {
    view().innerHTML = `<div class="empty">
      <div class="empty__title">词库目录加载失败</div>
      <div>${escapeHtml(err.message)}</div>
      <div class="btn-row" style="justify-content:center;margin-top:14px">
        <button class="btn btn--primary" onclick="location.reload()">重试</button>
      </div>
    </div>`
    return
  }

  window.addEventListener('hashchange', renderRoute)
  await renderRoute()

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(() => {
      // 注册失败不影响使用，只是没离线缓存
    })
  }
}

boot()
