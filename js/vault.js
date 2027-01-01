// vault.js —— 词库总站：分类 → 词书 → 词表 + 卡片模式。
//
// 数据链路：catalog.json（本地，只有路径） → 按需 fetch 上游 xlsx → 解析 → IndexedDB 缓存。
// 所以第一次打开一本词书会有一次网络等待，第二次就是本地秒开。

import { PAGE_SIZE, getBook, getCategory, loadBookWords, paginate, searchBooks } from './catalog.js'
import { oneLine } from './parse.js'
import { emptyState, escapeHtml, openSheet, pagerHtml, sensesHtml, skeleton, toast, tokenize } from './ui.js'
import { canSpeak, speak } from './speech.js'
import * as store from './store.js'

/* ---------------- 入口页：分类 + 搜索 ---------------- */

export function renderIndex(ctx) {
  const catalog = ctx.catalog
  const categories = catalog?.categories || []
  const savedCount = store.getSavedList().length

  const html = `
    <div class="catalog-head">
      <div class="catalog-head__field">
        <span class="catalog-head__label">检索</span>
        <input class="input" id="vault-search" type="search" placeholder="词书 / 分类"
          autocomplete="off">
      </div>
      <div class="catalog-head__meta">
        <span class="mono">${catalog?.totalBooks ?? 0}</span> 本词书
        <span class="catalog-head__dot">·</span>
        已存 <span class="mono">${savedCount}</span> 词
      </div>
    </div>

    <div class="section" id="search-results" hidden></div>

    <div class="section" id="cat-section">
      <div class="section__head">
        <div class="section__title">分类</div>
        <div class="section__hint">按学段 / 考试划分</div>
      </div>
      <div class="cat-grid">
        ${categories
          .map(
            (cat) => `<button class="cat-card" data-go="#/vault/${cat.id}">
              <span class="cat-card__name">${escapeHtml(cat.name)}</span>
              <span class="cat-card__meta">${cat.count} 本</span>
            </button>`,
          )
          .join('')}
      </div>
    </div>
  `

  const mount = (root) => {
    const input = root.querySelector('#vault-search')
    const results = root.querySelector('#search-results')
    const catSection = root.querySelector('#cat-section')
    let timer = 0

    input.addEventListener('input', () => {
      clearTimeout(timer)
      // 防抖 180ms：每敲一个字就遍历 967 本词书会让输入卡顿
      timer = setTimeout(() => {
        const q = input.value.trim()
        if (!q) {
          results.hidden = true
          catSection.hidden = false
          return
        }
        const hits = searchBooks(catalog, q).slice(0, 60)
        catSection.hidden = true
        results.hidden = false
        results.innerHTML = `
          <div class="section__head">
            <div class="section__title">搜索结果</div>
            <div class="section__hint">${hits.length ? `${hits.length} 本` : '没找到'}</div>
          </div>
          ${
            hits.length
              ? `<div class="list">${hits
                  .map(
                    ({ category, book }) => `<button class="row" data-go="#/vault/${category.id}/${book.id}">
                      <div class="row__main">
                        <div class="row__title">${escapeHtml(book.name)}</div>
                        <div class="row__desc">${escapeHtml(category.name)}</div>
                      </div>
                      <div class="row__tail">→</div>
                    </button>`,
                  )
                  .join('')}</div>`
              : emptyState('没找到匹配的词书', '试试输入「四级」「雅思」或「新概念」')
          }`
      }, 180)
    })
  }

  return { title: '词库', sub: '按需从词库源拉取 · 不打包词表', html, mount }
}

/* ---------------- 分类页：词书列表 ---------------- */

export function renderCategory(ctx, catId) {
  const category = getCategory(ctx.catalog, catId)
  if (!category) {
    return { title: '分类不存在', html: emptyState('这个分类不存在', '回到词库重新选一个') }
  }

  const html = `
    <div class="doc-head">
      <div class="doc-head__title">${escapeHtml(category.name)}</div>
      <div class="doc-head__meta">${category.count} 本词书</div>
    </div>
    <div class="section" id="book-area"></div>
  `

  // 分类页也要分页：最大的分类有 328 本词书，一次全渲染同样是几千像素的列表。
  // 与词表共用 paginate()/pagerHtml()，不另写一套。
  const mount = (root) => {
    const area = root.querySelector('#book-area')
    let page = 1

    const paint = () => {
      const view = paginate(category.books, page, PAGE_SIZE)
      page = view.page
      area.innerHTML = `<div class="list">
        ${view.items
          .map(
            (book) => `<button class="row" data-go="#/vault/${category.id}/${book.id}">
              <div class="row__main">
                <div class="row__title">${escapeHtml(book.name)}</div>
                <div class="row__desc">${escapeHtml(book.ext.toUpperCase())}${book.size ? ` · ${formatSize(book.size)}` : ''}</div>
              </div>
              <div class="row__tail">→</div>
            </button>`,
          )
          .join('')}</div>${pagerHtml(view)}`
    }

    root.addEventListener('click', (evt) => {
      const act = evt.target.closest('[data-act]')?.dataset.act
      if (act === 'page-prev') {
        page -= 1
        paint()
        area.scrollIntoView({ block: 'start', behavior: 'smooth' })
      }
      if (act === 'page-next') {
        page += 1
        paint()
        area.scrollIntoView({ block: 'start', behavior: 'smooth' })
      }
    })

    paint()
  }

  // 刊头放「位置」，doc-head 放「条目」—— 两处各写一次分类名会让人以为标题写重了。
  // 这也让放大后的刊头标题真正有用：它告诉你现在在哪一层。
  return { title: '分类', sub: `${category.name} · ${category.count} 本词书`, html, mount }
}

function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

/* ---------------- 词书页：词表 ---------------- */

export function renderBook(ctx, catId, bookId) {
  const found = getBook(ctx.catalog, catId, bookId)
  if (!found) {
    return { title: '词书不存在', html: emptyState('这本词书不在目录里', '目录可能已更新，回到分类页重选') }
  }
  const { category, book } = found

  const html = `
    <div class="doc-head">
      <div class="doc-head__title break-anywhere">${escapeHtml(book.name)}</div>
      <div class="doc-head__meta">${escapeHtml(category.name)} · <span id="count-label">拉取中…</span></div>
      <div class="doc-head__actions">
        <button class="btn btn--primary btn--sm" data-act="open-cards">卡片模式</button>
        <button class="btn btn--ghost btn--sm" data-act="reload-book">重新拉取</button>
      </div>
      <div class="doc-head__field">
        <input class="input" id="word-filter" type="search" placeholder="在本节内筛词"
          autocomplete="off" hidden>
      </div>
    </div>
    <div class="section" id="word-area">${skeleton(8)}</div>
  `

  const mount = (root) => {
    const area = root.querySelector('#word-area')
    const label = root.querySelector('#count-label')
    const filter = root.querySelector('#word-filter')
    let entries = []
    let filtered = []
    let page = 1

    const paint = () => {
      if (!filtered.length) {
        area.innerHTML = emptyState('没有匹配的词条', '清空筛选或换一本词书')
        return
      }
      // 只渲染当前页：原先 map 整个 filtered，2798 词的书一次排 2798 行，
      // 手机上首屏要等、滚动也拖。分页之后单页固定 50 行。
      const view = paginate(filtered, page, PAGE_SIZE)
      page = view.page
      area.innerHTML = `<div class="list">
        ${view.items
          .map(
            (entry, i) => `<button class="word-row" data-word-index="${view.start + i}">
              <div class="word-row__main">
                <div class="word-row__word">${escapeHtml(entry.word)}${
                  store.findSaved(entry.word) ? ' <span class="text-ok word-row__check">✓</span>' : ''
                }</div>
                <div class="word-row__meaning">${escapeHtml(oneLine(entry.meaning))}</div>
              </div>
              ${entry.phonetic ? `<div class="word-row__phon">${escapeHtml(entry.phonetic)}</div>` : ''}
            </button>`,
          )
          .join('')}</div>${pagerHtml(view)}`
    }

    const load = async (force = false) => {
      area.innerHTML = skeleton(8)
      label.textContent = '拉取中…'
      try {
        const result = await loadBookWords(ctx.catalog, book, { force })
        entries = result.entries
        filtered = entries
        label.textContent = `${entries.length} 词${result.fromCache ? ' · 本地缓存' : ' · 已缓存'}`
        filter.hidden = false
        paint()
      } catch (err) {
        label.textContent = '拉取失败'
        area.innerHTML = emptyState(
          '词表没拉下来',
          err.message,
          '<button class="btn btn--primary btn--sm" data-act="reload-book">重试</button>',
        )
      }
    }

    root.addEventListener('click', (evt) => {
      const act = evt.target.closest('[data-act]')?.dataset.act
      if (act === 'reload-book') load(true)
      if (act === 'open-cards') ctx.go(`#/cards/${catId}/${bookId}`)
      if (act === 'page-prev') {
        page -= 1
        paint()
        // 翻页后回到列表顶部：否则停在上一页的滚动位置，看到的是本页中间
        area.scrollIntoView({ block: 'start', behavior: 'smooth' })
      }
      if (act === 'page-next') {
        page += 1
        paint()
        area.scrollIntoView({ block: 'start', behavior: 'smooth' })
      }

      const wordBtn = evt.target.closest('[data-word-index]')
      if (wordBtn) {
        const entry = filtered[Number(wordBtn.dataset.wordIndex)]
        if (entry) {
          openWordSheet(entry, { type: 'book', id: book.id, name: book.name, path: book.file }, ctx)
        }
      }
    })

    filter.addEventListener('input', () => {
      const q = filter.value.trim().toLowerCase()
      filtered = q ? entries.filter((e) => e.word.toLowerCase().includes(q)) : entries
      // 筛选后必须回到第一页：否则保留原页码会越过新结果的末页，
      // 用户看到「没有匹配」而其实有数据（paginate 会夹紧，但语义上应重置）
      page = 1
      paint()
    })

    load()
  }

  // 书名只在 doc-head 出现一次（它能换行，写全）；刊头退成所属分类。
  // 之前两处都写书名，刊头那行被 ellipsis 截成「北京版/北京版一年级…」——
  // 截断的书名比没有更糟，用户以为加载错了。
  return { title: category.name, sub: `${book.ext.toUpperCase()} · 词表`, html, mount }
}

/* ---------------- 词条弹层 ---------------- */

/** 加入生词本 / 发音 / 例句。
 * 从课文里点词也用这同一个弹层 —— 否则会出现两套几乎一样的 UI，改一处忘一处。*/
export function openWordSheet(entry, source, ctx = {}) {
  const already = Boolean(store.findSaved(entry.word))
  const body = `
    <div style="text-align:center;padding:6px 0 12px">
      <div style="font-size:26px;font-weight:750;overflow-wrap:anywhere">${escapeHtml(entry.word)}</div>
      ${entry.phonetic ? `<div class="text-dim" style="margin-top:4px">${escapeHtml(entry.phonetic)}</div>` : ''}
      <div class="senses-slot">${sensesHtml(entry.meaning) || '<span class="text-dim">（无释义）</span>'}</div>
      ${entry.example ? `<div class="flip__example" style="text-align:left">${escapeHtml(entry.example)}</div>` : ''}
    </div>
    <div class="btn-row">
      <button class="btn btn--ghost" data-act="speak" style="flex:1">发音</button>
      <button class="btn ${already ? 'btn--quiet' : 'btn--primary'}" data-act="toggle-save" style="flex:1">
        ${already ? '已在生词本' : '加入生词本'}
      </button>
    </div>
  `

  openSheet({
    title: '词条',
    body,
    onMount: (mask) => {
      mask.addEventListener('click', (evt) => {
        const act = evt.target.closest('[data-act]')?.dataset.act
        if (act === 'speak') {
          if (!canSpeak()) {
            toast('这个浏览器不支持语音合成')
            return
          }
          speak(entry.word)
        }
        if (act === 'toggle-save') {
          if (store.findSaved(entry.word)) {
            store.removeSaved(entry.word)
            store.dropCard(entry.word)
            toast('已从生词本移除')
          } else {
            store.addSaved(entry, source)
            store.ensureCard(entry.word)
            toast('已加入生词本')
          }
          // 重新打开弹层刷新按钮文案：比原地改 DOM 简单，状态只有一处真相
          mask.remove()
          openWordSheet(entry, source, ctx)
          ctx.refresh?.()
        }
      })
    },
  })
}

/* ---------------- 卡片模式 ---------------- */

export function renderCards(ctx, catId, bookId) {
  const found = getBook(ctx.catalog, catId, bookId)
  if (!found) return { title: '词书不存在', html: emptyState('这本词书不在目录里', '') }
  const { category, book } = found

  const html = `
    <div style="display:flex;align-items:center;gap:10px;margin:6px 2px 10px">
      <button class="icon-btn" data-go="#/vault/${catId}/${bookId}" aria-label="退出卡片模式">✕</button>
      <div style="flex:1;min-width:0">
        <div style="font-size:14px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(book.name)}</div>
        <div class="text-dim num" style="font-size:11.5px" id="card-pos">加载中…</div>
      </div>
    </div>
    <div id="card-area">${skeleton(3)}</div>
  `

  const mount = (root) => {
    const area = root.querySelector('#card-area')
    const pos = root.querySelector('#card-pos')
    let entries = []
    let index = 0
    let flipped = false

    const paint = () => {
      if (!entries.length) {
        area.innerHTML = emptyState('没有词条', '这本书没解出内容')
        return
      }
      const entry = entries[index]
      const saved = Boolean(store.findSaved(entry.word))
      pos.textContent = `${index + 1} / ${entries.length}`
      area.innerHTML = `
        <div class="flip-stage">
          <div class="flip ${flipped ? 'is-back' : ''}" id="flip" role="button" tabindex="0"
            aria-label="点按翻面：${escapeHtml(entry.word)}">
            <div class="flip__face">
              <div class="flip__word">${escapeHtml(entry.word)}</div>
              <div class="text-dim" style="font-size:12px">点一下看释义</div>
            </div>
            <div class="flip__face flip__face--back">
              <div class="flip__word" style="font-size:24px">${escapeHtml(entry.word)}</div>
              ${entry.phonetic ? `<div class="flip__phon">${escapeHtml(entry.phonetic)}</div>` : ''}
              <div class="flip__meaning">${sensesHtml(entry.meaning) || '<span class="text-dim">（无释义）</span>'}</div>
              ${entry.example ? `<div class="flip__example">${escapeHtml(entry.example)}</div>` : ''}
            </div>
          </div>
        </div>
        <div class="btn-row" style="margin-top:14px">
          <button class="btn btn--ghost" data-act="prev" style="flex:1">上一词</button>
          <button class="btn btn--ghost" data-act="speak" style="flex:0 0 auto">发音</button>
          <button class="btn btn--ghost" data-act="next" style="flex:1">下一词</button>
        </div>
        <div class="btn-row" style="margin-top:10px">
          <button class="btn ${saved ? 'btn--quiet' : 'btn--primary'} btn--block" data-act="save">
            ${saved ? '已在生词本' : '加入生词本'}
          </button>
        </div>
        <p class="text-dim" style="text-align:center;font-size:11.5px;margin-top:12px">
          键盘 ← → 切词，空格 / 回车翻面
        </p>
      `

      area.querySelector('#flip')?.addEventListener('click', () => {
        flipped = !flipped
        area.querySelector('#flip').classList.toggle('is-back', flipped)
      })
    }

    const move = (delta) => {
      if (!entries.length) return
      index = (index + delta + entries.length) % entries.length
      flipped = false
      paint()
    }

    root.addEventListener('click', (evt) => {
      const act = evt.target.closest('[data-act]')?.dataset.act
      if (!act) return
      if (act === 'prev') move(-1)
      if (act === 'next') move(1)
      if (act === 'speak') speak(entries[index]?.word || '')
      if (act === 'save') {
        const entry = entries[index]
        if (!entry) return
        if (store.findSaved(entry.word)) {
          store.removeSaved(entry.word)
          store.dropCard(entry.word)
          toast('已移除')
        } else {
          store.addSaved(entry, { type: 'book', id: book.id, name: book.name, path: book.file })
          store.ensureCard(entry.word)
          toast('已加入生词本')
        }
        paint()
      }
    })

    // 键盘只在卡片模式生效：离开页面后 #card-area 不存在，自然失效，
    // 所以不需要监听路由去解绑。
    document.addEventListener('keydown', (evt) => {
      if (!document.getElementById('card-area')) return
      if (evt.key === 'ArrowLeft') move(-1)
      else if (evt.key === 'ArrowRight') move(1)
      else if (evt.key === ' ' || evt.key === 'Enter') {
        evt.preventDefault()
        flipped = !flipped
        document.getElementById('flip')?.classList.toggle('is-back', flipped)
      }
    })

    loadBookWords(ctx.catalog, book)
      .then((result) => {
        entries = result.entries
        paint()
      })
      .catch((err) => {
        area.innerHTML = emptyState(
          '词表没拉下来',
          err.message,
          '<button class="btn btn--primary btn--sm" data-act="retry">重试</button>',
        )
        area.querySelector('[data-act="retry"]')?.addEventListener('click', () => ctx.refresh())
      })
  }

  return { title: '卡片模式', sub: `${category.name} · ${book.name}`, html, mount, keepScroll: true }
}

/** 供课文页复用：把一句话切成可点单词（已存生词加下划线）*/
export function sentenceHtml(text) {
  return tokenize(text, (word) => (store.findSaved(word) ? 'saved' : ''))
}
