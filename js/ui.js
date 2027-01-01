// ui.js —— 极小的 DOM 层：模板字符串 + 事件代理 + Toast / 弹层。
//
// 为什么不用框架：整个 App 只有一个可变区域（#view），
// 引入框架的收益比不上它带来的构建链。但必须自己解决两个坑：
// 1. 字符串模板必须转义（词条里真的有 < > 与 &）。
// 2. 重渲染后事件绑定会丢，所以统一在容器上用事件代理。

import { splitSenses } from './parse.js'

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

/* ---------------- 居中模态 ---------------- */

let activeSheet = null

/** 打开一个居中模态。
 * 返回 { close }；点击遮罩、按 Esc、点右上角 ✕、或再开一个都会关闭旧的。
 *
 * 从「底部抽屉」改成居中模态的原因（2027-01）：
 * 这些弹层装的都是「短、完整、要一次看完」的内容（词条 / 句型 / 听写 / 草稿），
 * 而抽屉的隐喻是「还能从边缘再拉出更多」。实测在手机上抽屉有两个实际问题：
 *   ① 内容贴底，软键盘一弹就把它顶起来，输入框正好落在手指下面；
 *   ② 88vh 的高度看着像另一个页面，用户得先意识到「这是浮层」才会去关。
 * 居中模态四边留白、边界明确，关掉的方式也更直觉。*/
export function openSheet({ title = '', desc = '', body = '', footer = '', onMount } = {}) {
  closeSheet()
  const mask = document.createElement('div')
  mask.className = 'sheet-mask'
  mask.innerHTML = `
    <div class="sheet" role="dialog" aria-modal="true" aria-label="${escapeHtml(title || '面板')}">
      <div class="sheet__head">
        <div class="sheet__heading">
          ${title ? `<div class="sheet__title">${escapeHtml(title)}</div>` : ''}
          ${desc ? `<p class="sheet__desc">${escapeHtml(desc)}</p>` : ''}
        </div>
        <button class="sheet__close" data-sheet-close aria-label="关闭">✕</button>
      </div>
      <div class="sheet__body">${body}</div>
      ${footer ? `<div class="sheet__foot">${footer}</div>` : ''}
    </div>`

  const onMaskClick = (evt) => {
    // 点遮罩空白处、或点右上角 ✕，都关
    if (evt.target === mask || evt.target.closest('[data-sheet-close]')) closeSheet()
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

/** 骨架屏：网络请求期间占位，避免页面高度狂跳。
 * 用「文字行」的形状（细长条 + 短行），与最终的词条行轮廓一致，
 * 加载完成时不会有一次明显的形状跳变。*/
export function skeleton(rows = 6) {
  return `<div class="list">${Array.from({ length: rows })
    .map(
      () => `<div class="row" aria-hidden="true">
        <div class="row__main">
          <div style="height:11px;width:52%;background:var(--rule-soft)"></div>
          <div style="height:9px;width:32%;background:var(--rule-soft);margin-top:9px"></div>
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

/** 分页条。列表超过一页时显示，只有一页时返回空串（不占位、不出现空按钮）。
 *
 * 为什么放在 ui.js：词表（2798 词）和词书列表（328 本）都要分页，
 * 两处各写一遍必然改一处忘一处（conventions §8）。
 *
 * 三个按钮用 `data-act`，由调用方的容器代理接管 —— 与项目里其他交互一致，
 * 重渲染后不需要重新绑事件。禁用态用 disabled 而不是隐藏：
 * 位置固定，翻到最后一页时按钮不会突然消失导致整行跳动。*/
export function pagerHtml(view) {
  if (!view || view.pageCount <= 1) return ''
  const range = `第 ${view.start + 1}–${view.end} 条 · 共 ${view.total}`
  return `<div class="pager">
    <div class="pager__range num">${range}</div>
    <div class="pager__row">
      <button class="pager__move" data-act="page-prev"${view.hasPrev ? '' : ' disabled'}>上一页</button>
      <div class="pager__pos num"><b>${view.page}</b> / ${view.pageCount}</div>
      <button class="pager__move" data-act="page-next"${view.hasNext ? '' : ' disabled'}>下一页</button>
    </div>
  </div>`
}

/** 释义渲染：词性一列 + 释义一列，所有行从同一条竖线起头。
 *
 * 为什么不直接把 meaning 丢进一个 div：外层是 `text-align: center`（词头要居中），
 * 多行文本会**各自居中** —— 行长不一样时左边缘就成锯齿。
 * 截图里的 `num. 第十四` / `n. 第十四；月的第十四日` / `adj. 第十四的` 三行就是这么歪的，
 * 短的那行居中、长的铺满，读起来像排版出错。
 *
 * 换成义项列表之后：词性列宽由 CSS 的 max-content 自动取最宽那个（如 `adj.`），
 * 其余各行跟着对齐；没有词性的行留一个空列，保证列宽不跳。
 * 没有释义时返回空串，由调用方决定显示什么占位。*/
export function sensesHtml(meaning) {
  const senses = splitSenses(meaning)
  if (!senses.length) return ''
  return `<div class="senses">${senses
    .map(
      (sense) => `<div class="sense">
        <span class="sense__pos">${escapeHtml(sense.pos)}</span>
        <span class="sense__text">${escapeHtml(sense.text)}</span>
      </div>`,
    )
    .join('')}</div>`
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
