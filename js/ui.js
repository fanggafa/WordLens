// ui.js —— 极小的 DOM 层：模板字符串 + 事件代理 + Toast / 弹层。
//
// 为什么不用框架：整个 App 只有一个可变区域（#view），
// 引入框架的收益比不上它带来的构建链。但必须自己解决两个坑：
// 1. 字符串模板必须转义（词条里真的有 < > 与 &）。
// 2. 重渲染后事件绑定会丢，所以统一在容器上用事件代理。

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/** 安全地把数据挂到 data-* 上供事件代理读取 */
export function esc(value) {
  return escapeHtml(value)
}

/* ---------------- Toast ---------------- */

let toastEl = null
let toastTimer = 0

export function toast(message, duration = 2000) {
  if (!toastEl) {
    toastEl = document.createElement('div')
    toastEl.className = 'toast'
    toastEl.setAttribute('role', 'status')
    toastEl.setAttribute('aria-live', 'polite')
    document.body.appendChild(toastEl)
  }
  toastEl.textContent = message
  toastEl.classList.add('is-on')
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => toastEl.classList.remove('is-on'), duration)
}

/* ---------------- 底部弹层 ---------------- */

let activeSheet = null

/** 打开一个底部弹层。
 * 返回 { close }；点击遮罩、按 Esc、或再开一个都会关闭旧的。*/
export function openSheet({ title = '', desc = '', body = '', footer = '', onMount } = {}) {
  closeSheet()
  const mask = document.createElement('div')
  mask.className = 'sheet-mask'
  mask.innerHTML = `
    <div class="sheet" role="dialog" aria-modal="true" aria-label="${escapeHtml(title || '面板')}">
      <div class="sheet__grab"></div>
      ${title ? `<div class="sheet__title">${escapeHtml(title)}</div>` : ''}
      ${desc ? `<p class="sheet__desc">${escapeHtml(desc)}</p>` : ''}
      <div class="sheet__body">${body}</div>
      ${footer ? `<div class="sheet__foot">${footer}</div>` : ''}
    </div>`

  const onMaskClick = (evt) => {
    if (evt.target === mask) closeSheet()
  }
  const onKey = (evt) => {
    if (evt.key === 'Escape') closeSheet()
  }
  mask.addEventListener('click', onMaskClick)
  document.addEventListener('keydown', onKey)
  document.body.appendChild(mask)

  activeSheet = {
    mask,
    close() {
      mask.removeEventListener('click', onMaskClick)
      document.removeEventListener('keydown', onKey)
      mask.remove()
      activeSheet = null
    },
  }
  onMount?.(mask)
  return activeSheet
}

export function closeSheet() {
  activeSheet?.close()
}

/** 确认弹层（不引 window.confirm：它在 iOS PWA 里样式不可控，且会被部分 WebView 屏蔽）*/
export function confirmSheet({ title, desc, confirmText = '确定', danger = false }) {
  return new Promise((resolve) => {
    const sheet = openSheet({
      title,
      desc,
      body: `<div class="btn-row" style="margin-top:16px">
        <button class="btn btn--ghost" data-act="cancel" style="flex:1">取消</button>
        <button class="btn ${danger ? 'btn--danger' : 'btn--primary'}" data-act="ok" style="flex:1">${escapeHtml(confirmText)}</button>
      </div>`,
    })
    sheet.mask.addEventListener('click', (evt) => {
      const act = evt.target.closest('[data-act]')?.dataset.act
      if (!act) return
      sheet.close()
      resolve(act === 'ok')
    })
  })
}

/* ---------------- 事件代理 ---------------- */

/** 在容器上挂一次代理：所有 [data-act] 点击都走这里。
 * 视图重渲染不需要重新绑事件，这是不用框架的代价与回报。*/
export function delegate(root, handlers) {
  root.addEventListener('click', (evt) => {
    const target = evt.target.closest('[data-act]')
    if (!target || !root.contains(target)) return
    const act = target.dataset.act
    const fn = handlers[act]
    if (!fn) return
    evt.preventDefault()
    fn(target, evt)
  })
}

/** 骨架屏：网络请求期间占位，避免页面高度狂跳 */
export function skeleton(rows = 6) {
  return `<div class="list glass glass--flat">${Array.from({ length: rows })
    .map(
      () => `<div class="row" aria-hidden="true">
        <div class="row__main">
          <div style="height:14px;width:60%;border-radius:7px;background:var(--c-sep)"></div>
          <div style="height:11px;width:36%;border-radius:6px;background:var(--c-sep);margin-top:8px"></div>
        </div>
      </div>`,
    )
    .join('')}</div>`
}

/** 空状态 */
export function emptyState(title, desc = '', actionHtml = '') {
  return `<div class="empty">
    <div class="empty__title">${escapeHtml(title)}</div>
    ${desc ? `<div>${escapeHtml(desc)}</div>` : ''}
    ${actionHtml ? `<div class="btn-row" style="justify-content:center;margin-top:14px">${actionHtml}</div>` : ''}
  </div>`
}

/** 把一段英文/中文按词切开并包上可点击的 span，
 * 用来实现「课文点词查词」。只切拉丁词，中文与标点原样保留。*/
export function tokenize(text, markFn) {
  return String(text)
    .split(/([A-Za-z][A-Za-z'’\-]*)/g)
    .map((piece) => {
      if (!/^[A-Za-z]/.test(piece)) return escapeHtml(piece)
      const cls = markFn?.(piece)
      const attrs = cls ? ` class="w ${cls}"` : ' class="w"'
      return `<span${attrs} data-word="${escapeHtml(piece)}">${escapeHtml(piece)}</span>`
    })
    .join('')
}

/** 把秒数格式化成「12 秒前 / 3 分钟前 / 2 天前」—— 生词本列表用 */
export function since(ts) {
  if (!ts) return ''
  const diff = Date.now() - ts
  const min = Math.floor(diff / 60000)
  if (min < 1) return '刚刚'
  if (min < 60) return `${min} 分钟前`
  const hour = Math.floor(min / 60)
  if (hour < 24) return `${hour} 小时前`
  const day = Math.floor(hour / 24)
  if (day < 30) return `${day} 天前`
  return new Date(ts).toLocaleDateString('zh-CN')
}

export function downloadText(filename, text) {
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}
