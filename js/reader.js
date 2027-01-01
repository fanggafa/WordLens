// reader.js —— 点读：课文列表 / 课文页 / 跟读 / 句型 / 听写 / 短写。
//
// 三件容易做错的事，都在这里处理：
// 1. 音频源可能是外链，可能 CORS 不通，也可能根本没有；所以「没有音频」必须是一条正常路径，
//    而不是报错。没有音频时点句用 TTS 读，练习面板照常可用。
// 2. 录音是 MediaRecorder 内存 blob，刷新即清（PRD §7）；切换句子时必须 dispose，
//    否则麦克风会一直被占用（浏览器地址栏一直有红点）。
// 3. 生词标记是「下划线 + 小绿点」，点词直接开词条弹层（复用 vault 的那一个）。

import { parseLrc } from './lrc.js'
import { buildDictation, buildGradePrompt, buildPatterns, buildWritingTasks, countWords, gradeSpelling, wordCountHint } from './drill.js'
import { DEMO_LESSON, NCE_BOOKS, NCE_DEFAULT_BASE, nceLessonPath } from './demo.js'
import { fetchText } from './catalog.js'
import { createRecorder, canRecord, canSpeak, describeMediaError, RECORD_HINT, speak, stopSpeaking } from './speech.js'
import { emptyState, escapeHtml, openSheet, toast } from './ui.js'
import { idbAll, idbDel, idbGet, idbPut, STORES } from './idb.js'
import * as store from './store.js'
import { openWordSheet, sentenceHtml } from './vault.js'

/* ---------------- 点读首页：新概念 / 我的教材 ---------------- */

export async function renderHome(ctx, params = {}) {
  const tab = params.tab === 'mine' ? 'mine' : 'nce'
  const materials = await idbAll(STORES.materials)

  const html = `
    <div class="segmented" style="margin-top:6px">
      <button class="segmented__item" data-go="#/read?tab=nce" aria-selected="${tab === 'nce'}">新概念</button>
      <button class="segmented__item" data-go="#/read?tab=mine" aria-selected="${tab === 'mine'}">我的教材</button>
    </div>
    <div class="section">${tab === 'nce' ? ncePanel() : minePanel(materials)}</div>
  `

  const mount = (root) => {
    if (tab !== 'mine') return
    root.querySelector('#import-audio')?.addEventListener('change', onImportFiles)
    root.addEventListener('click', async (evt) => {
      const del = evt.target.closest('[data-del-material]')
      if (del) {
        await idbDel(STORES.materials, del.dataset.delMaterial)
        toast('已删除')
        ctx.refresh()
      }
    })
  }

  return {
    title: '点读',
    sub: tab === 'nce' ? '按需加载公开资源 · 不打包音频' : `${materials.length} 份本机教材`,
    html,
    mount,
  }
}

function ncePanel() {
  const demoButton = `
    <div class="glass glass--pad" style="margin-bottom:12px">
      <div style="font-size:14px;font-weight:700">先试试内置示例</div>
      <p class="text-dim" style="font-size:12.5px;margin-top:4px;line-height:1.6">
        不依赖网络，打开就能把「跟读 / 句型 / 听写 / 短写」跑一遍。
      </p>
      <div class="btn-row" style="margin-top:10px">
        <button class="btn btn--primary btn--sm" data-go="#/read/demo">打开示例课文</button>
      </div>
    </div>`

  const books = NCE_BOOKS.map(
    (book) => `<div class="glass glass--flat" style="border-radius:var(--radius-md);overflow:hidden;margin-bottom:10px">
      <div style="padding:12px 14px 4px;font-size:14px;font-weight:700">${escapeHtml(book.name)}</div>
      <div style="padding:0 6px 8px;display:flex;flex-wrap:wrap;gap:6px">
        ${Array.from({ length: Math.min(book.lessons, 24) }, (_, i) => i + 1)
          .map(
            (n) => `<button class="chip" style="background:var(--c-sep)"
              data-go="#/read/nce/${book.id}/${n}">第 ${n} 课</button>`,
          )
          .join('')}
      </div>
      ${book.lessons > 24
        ? `<div class="text-dim" style="padding:0 14px 12px;font-size:11.5px">
            只列出前 24 课，第 ${book.lessons} 课可手动改地址栏里的课号
          </div>`
        : ''}
    </div>`,
  ).join('')

  return `${demoButton}${books}`
}

function minePanel(materials) {
  const list = materials.length
    ? `<div class="list glass glass--flat">${materials
        .map(
          (m) => `<div class="row">
            <button class="row__main" style="text-align:left;min-width:0" data-go="#/read/mine/${m.id}">
              <div class="row__title">${escapeHtml(m.name)}</div>
              <div class="row__desc">${m.lrc ? 'LRC 已配对' : '没有 LRC，按句号切句'} ${
                m.audio ? `· ${Math.round((m.audio.size || 0) / 1024)} KB` : ''
              }</div>
            </button>
            <button class="icon-btn" data-del-material="${escapeHtml(m.id)}" aria-label="删除">✕</button>
          </div>`,
        )
        .join('')}</div>`
    : emptyState('还没有导入教材', '选一对同名 .mp3 与 .lrc，或只选一个 .mp3')

  return `
    <div class="glass glass--pad" style="margin-bottom:12px">
      <div style="font-size:14px;font-weight:700">导入我的教材</div>
      <p class="text-dim" style="font-size:12.5px;margin-top:4px;line-height:1.6">
        音频与文本只存在本机 IndexedDB，不上传。请使用自己拥有正版的内容。
      </p>
      <label class="btn btn--primary btn--sm" style="margin-top:10px;display:inline-flex">
        选择文件
        <input id="import-audio" type="file" accept="audio/*,.lrc,.txt" multiple hidden>
      </label>
    </div>
    ${list}
  `
}

/** 导入：按 basename 把 mp3 与 lrc 配对。
 * 一次可选多个文件 —— 导入一整册（24 课）是最常见的使用方式，
 * 一门一门选会让人放弃。
 */
async function onImportFiles(evt) {
  const files = [...(evt.target.files || [])]
  if (!files.length) return
  const groups = new Map()
  for (const file of files) {
    const base = file.name.replace(/\.[^.]+$/, '')
    if (!groups.has(base)) groups.set(base, {})
    const slot = groups.get(base)
    if (/\.(lrc|txt)$/i.test(file.name)) slot.lrc = await file.text()
    else if (/^audio\//.test(file.type) || /\.(mp3|m4a|wav|ogg|aac)$/i.test(file.name)) slot.audio = file
  }

  let added = 0
  for (const [base, slot] of groups) {
    if (!slot.audio) continue
    await idbPut(STORES.materials, {
      id: base,
      name: base,
      audio: slot.audio,
      lrc: slot.lrc || '',
      at: Date.now(),
    })
    added += 1
  }
  toast(added ? `已导入 ${added} 份` : '没有识别到音频文件')
  if (added) location.hash = '#/read?tab=mine'
  // 同一批文件重选时 change 不会触发，清掉 value 让它下次还能选
  evt.target.value = ''
}

/* ---------------- 课文页 ---------------- */

export async function renderLesson(ctx, params) {
  const lesson = await loadLesson(params)
  if (!lesson) {
    return {
      title: '课文加载失败',
      html: emptyState(
        '这段课文没拿到',
        '新概念资源站可能不稳定或已下线。可以先用内置示例，或在设置里换成自己的镜像地址。',
        '<button class="btn btn--primary btn--sm" data-go="#/read/demo">打开示例</button>',
      ),
    }
  }

  const sentences = lesson.sentences
  const savedCount = store.getSavedList().length
  const html = `
    <div class="glass glass--pad" style="margin-top:4px">
      <div style="font-size:15px;font-weight:700;line-height:1.35" class="break-anywhere">${escapeHtml(
        lesson.title,
      )}</div>
      <div class="text-dim" style="font-size:12.5px;margin-top:2px">
        ${sentences.length} 句${lesson.audioUrl ? ' · 有音频' : ' · 无音频（点句用语音合成）'}
      </div>
      <div class="btn-row" style="margin-top:10px">
        <button class="btn btn--primary btn--sm" data-act="play-all">整篇朗读</button>
        <button class="btn btn--ghost btn--sm" data-act="stop-audio">停止</button>
      </div>
    </div>

    <div class="section" id="sentence-area">
      ${sentences
        .map(
          (s, i) => `<button class="sentence glass glass--flat" data-sentence="${i}">
            <div class="sentence__time num">${formatClock(s.time)}</div>
            <div class="sentence__text">${sentenceHtml(s.text)}</div>
          </button>`,
        )
        .join('')}
    </div>

    <div class="section">
      <div class="section__head">
        <div class="section__title">练习</div>
        <div class="section__hint">跟读 · 句型 · 听写 · 短写</div>
      </div>
      <div class="btn-row">
        <button class="btn btn--ghost btn--sm" data-act="drill-pattern">句型</button>
        <button class="btn btn--ghost btn--sm" data-act="drill-dictation">听写</button>
        <button class="btn btn--ghost btn--sm" data-act="drill-writing">短写</button>
      </div>
      <div id="grade-area" style="margin-top:12px"></div>
    </div>

    <div class="section" id="shadow-area" hidden>
      <div class="section__head">
        <div class="section__title">跟读</div>
        <div class="section__hint" id="shadow-line"></div>
      </div>
      <div class="glass glass--pad">
        <p class="text-dim" style="font-size:12.5px;line-height:1.6">
          先听原音，再录音。录音只存在本机内存，刷新即清，不会上传。
        </p>
        <div class="btn-row" style="margin-top:10px">
          <button class="btn btn--ghost btn--sm" data-act="shadow-listen">听原音</button>
          <button class="btn btn--primary btn--sm rec-btn" data-act="shadow-record">开始录音</button>
          <button class="btn btn--ghost btn--sm" data-act="shadow-replay" disabled>回听</button>
        </div>
        <audio id="shadow-audio" controls hidden style="width:100%;margin-top:10px"></audio>
      </div>
    </div>
    ${savedCount === 0 ? '' : ''}
  `

  const mount = (root) => mountLesson(root, ctx, lesson)

  return {
    title: lesson.title,
    sub: lesson.subtitle || '',
    html,
    mount,
  }
}

function formatClock(seconds) {
  const s = Math.max(0, Math.round(Number(seconds) || 0))
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

/** 取课文。三种来源：内置示例、新概念公开资源、我的教材。
 * 任何一条失败都返回 null，让上层显示可操作的错误页 ——
 * 而不是把 fetch 的堆栈甩给用户。
 */
async function loadLesson(params) {
  if (params.kind === 'demo' || (!params.kind && !params.id && !params.book)) {
    return {
      id: DEMO_LESSON.id,
      title: DEMO_LESSON.title,
      subtitle: '内置示例 · 无音频',
      sentences: DEMO_LESSON.sentences,
      audioUrl: '',
    }
  }

  if (params.kind === 'mine' && params.id) {
    const material = await idbGet(STORES.materials, params.id)
    if (!material) return null
    let sentences = []
    if (material.lrc) sentences = parseLrc(material.lrc)
    if (!sentences.length) sentences = fallbackSentences(material.lrc || material.name)
    const audioUrl = material.audio ? URL.createObjectURL(material.audio) : ''
    return {
      id: `mine-${material.id}`,
      title: material.name,
      subtitle: '我的教材',
      sentences,
      audioUrl,
    }
  }

  if (params.kind === 'nce' && params.book && params.lesson) {
    const base = store.getNceBase() || NCE_DEFAULT_BASE
    const rel = nceLessonPath(params.book, params.lesson)
    const bookName = NCE_BOOKS.find((b) => b.id === params.book)?.name || `第 ${params.book} 册`
    try {
      const lrc = await fetchText(`${base}/${rel}.lrc`)
      const sentences = parseLrc(lrc)
      if (!sentences.length) throw new Error('LRC 里没有句子')
      return {
        id: `nce-${params.book}-${params.lesson}`,
        title: `${bookName} · 第 ${params.lesson} 课`,
        subtitle: '新概念 · 公开资源',
        sentences,
        audioUrl: `${base}/${rel}.mp3`,
      }
    } catch (err) {
      return null
    }
  }

  return null
}

/** 没有 LRC 时的兜底：把文件名当一句话，至少让练习面板能跑 */
function fallbackSentences(text) {
  const cleaned = String(text || '')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  const parts = cleaned.split(/(?<=[.!?])\s+/).filter((s) => s.length > 8)
  if (!parts.length) return [{ time: 0, text: cleaned || 'No text available.' }]
  return parts.map((sentence, i) => ({ time: i * 4, text: sentence }))
}

/* ---------------- 交互 ---------------- */

function mountLesson(root, ctx, lesson) {
  const audio = document.createElement('audio')
  audio.preload = 'none'
  if (lesson.audioUrl) audio.src = lesson.audioUrl
  let current = -1
  let recorder = null
  let recordUrl = ''

  const sentencesEls = [...root.querySelectorAll('[data-sentence]')]
  const shadowArea = root.querySelector('#shadow-area')
  const shadowLine = root.querySelector('#shadow-line')
  const shadowAudio = root.querySelector('#shadow-audio')

  const setCurrent = (index) => {
    if (current === index) return
    current = index
    sentencesEls.forEach((el, i) => el.classList.toggle('is-current', i === index))
    const sentence = lesson.sentences[index]
    shadowLine.textContent = sentence ? sentence.text : ''
    // 换句时必须释放麦克风：否则录完第一句后第二句一直拿到旧的流
    stopRecording()
  }

  const playSentence = (index) => {
    const sentence = lesson.sentences[index]
    if (!sentence) return
    setCurrent(index)
    if (lesson.audioUrl) {
      audio.currentTime = sentence.time
      audio.play().catch(() => speak(sentence.text))
    } else {
      speak(sentence.text)
    }
  }

  const stopRecording = () => {
    if (!recorder) return
    recorder.dispose()
    recorder = null
    const btn = root.querySelector('[data-act="shadow-record"]')
    if (btn) {
      btn.classList.remove('is-rec')
      btn.textContent = '开始录音'
    }
  }

  // 整篇朗读：用 onEnd 串联，不能靠 forEach 连续 speak ——
  // speak() 每次都会 cancel() 上一句，结果只有最后一句读得出来。
  // token 用来「停止」：cancel 在部分浏览器会触发上一条的 onend，
  // 不打断的话点停止反而会继续往下读。
  let readToken = 0
  const readAll = (from) => {
    const token = ++readToken
    const step = (i) => {
      if (token !== readToken) return
      const sentence = lesson.sentences[i]
      if (!sentence) return
      setCurrent(i)
      speak(sentence.text, { onEnd: () => step(i + 1) })
    }
    step(from)
  }

  root.addEventListener('click', async (evt) => {
    const sentenceEl = evt.target.closest('[data-sentence]')
    if (sentenceEl) {
      const wordEl = evt.target.closest('[data-word]')
      if (wordEl) {
        evt.stopPropagation()
        const word = wordEl.dataset.word
        const sentence = lesson.sentences[Number(sentenceEl.dataset.sentence)]
        openWordSheet(
          { word, phonetic: '', meaning: `（课文里的词，释义请查词库）`, example: sentence?.text || '' },
          { type: 'lesson', id: lesson.id, name: lesson.title },
          ctx,
        )
        return
      }
      const index = Number(sentenceEl.dataset.sentence)
      playSentence(index)
      shadowArea.hidden = false
      return
    }

    const act = evt.target.closest('[data-act]')?.dataset.act
    if (!act) return

    if (act === 'play-all') {
      readAll(current > 0 ? current : 0)
      toast('整篇朗读中，可随时停止')
    }
    if (act === 'stop-audio') {
      readToken += 1
      stopSpeaking()
      audio.pause()
    }
    if (act === 'shadow-listen') {
      playSentence(current < 0 ? 0 : current)
    }
    if (act === 'shadow-record') {
      if (!current && current !== 0) {
        toast('先点一句课文')
        return
      }
      const btn = evt.target.closest('[data-act]')
      if (recorder) {
        recordUrl = await recorder.stop().then((r) => r.url).catch(() => '')
        stopRecording()
        if (recordUrl) {
          shadowAudio.src = recordUrl
          shadowAudio.hidden = false
          root.querySelector('[data-act="shadow-replay"]').disabled = false
        }
        return
      }
      if (!canRecord()) {
        toast(RECORD_HINT)
        return
      }
      try {
        recorder = createRecorder()
        await recorder.start()
        btn.classList.add('is-rec')
        btn.textContent = '停止录音'
      } catch (err) {
        recorder = null
        toast(describeMediaError(err))
      }
    }
    if (act === 'shadow-replay') {
      if (recordUrl) shadowAudio.play()
    }
    if (act === 'drill-pattern') openPatternDrill(root, lesson, current)
    if (act === 'drill-dictation') openDictationDrill(root, lesson)
    if (act === 'drill-writing') openWritingDrill(root, lesson)
  })

  audio.addEventListener('timeupdate', () => {
    if (!lesson.audioUrl) return
    const t = audio.currentTime
    let idx = -1
    lesson.sentences.forEach((s, i) => {
      if (s.time <= t + 0.15) idx = i
    })
    if (idx >= 0) setCurrent(idx)
  })
}

/* ---------------- 句型 ---------------- */

function openPatternDrill(root, lesson, currentIndex) {
  const source = currentIndex >= 0 ? [lesson.sentences[currentIndex]] : lesson.sentences
  const patterns = buildPatterns(source, 5)
  if (!patterns.length) {
    toast('这一课没抽出合适的句型，换一课试试')
    return
  }
  const drilled = store.getDrilled()

  openSheet({
    title: '句型练习',
    desc: '听模板 → 口头替换 → 勾选「练过」',
    body: `<div id="pattern-list">${patterns
      .map((pattern, i) => {
        const key = `${lesson.id}#${i}`
        return `<div class="qa-item glass glass--flat" data-pattern="${i}">
          <div style="font-size:15px;line-height:1.6" class="break-anywhere">${escapeHtml(pattern.template)}</div>
          <div class="text-dim" style="font-size:12px;margin-top:4px">${escapeHtml(pattern.hint)}</div>
          <div class="btn-row" style="margin-top:10px">
            <button class="btn btn--ghost btn--sm" data-act="pattern-speak" data-text="${escapeHtml(
              pattern.template,
            )}">听模板</button>
            <button class="btn ${drilled[key] ? 'btn--quiet' : 'btn--ghost'} btn--sm" data-act="pattern-done" data-index="${i}">
              ${drilled[key] ? '已练过' : '练过'}
            </button>
          </div>
        </div>`
      })
      .join('')}</div>`,
    onMount: (mask) => {
      mask.addEventListener('click', (evt) => {
        const act = evt.target.closest('[data-act]')?.dataset.act
        if (act === 'pattern-speak') {
          // 模板里的 ____ 读成 blank，否则语音合成会跳过或读成下划线
          speak(evt.target.closest('[data-act]').dataset.text.replace(/_{2,}/g, 'blank'))
        }
        if (act === 'pattern-done') {
          const index = Number(evt.target.closest('[data-act]').dataset.index)
          const on = store.toggleDrilled(lesson.id, index)
          evt.target.closest('[data-act]').textContent = on ? '已练过' : '练过'
          evt.target.closest('[data-act]').classList.toggle('btn--quiet', on)
        }
      })
    },
  })
}

/* ---------------- 听写 ---------------- */

function openDictationDrill(root, lesson) {
  const items = buildDictation(lesson.sentences, 6)
  if (!items.length) {
    toast('这一课没有可听写的实词')
    return
  }
  let checked = false

  openSheet({
    title: '听写',
    desc: '点「播放」听读音，写出单词；错词会进错词本',
    body: `<div id="dictation-list">${items
      .map(
        (item, i) => `<div class="qa-item glass glass--flat" data-row="${i}">
          <div style="display:flex;align-items:center;gap:8px">
            <span class="chip" style="background:var(--c-sep)">${i + 1}</span>
            <button class="btn btn--ghost btn--sm" data-act="say" data-index="${i}">播放</button>
            <span class="text-dim" style="font-size:12px">${escapeHtml(item.hint)}</span>
          </div>
          <input class="input" data-input="${i}" autocomplete="off" autocapitalize="off"
            spellcheck="false" style="margin-top:8px" placeholder="拼写这个单词">
          <div class="qa-answer" data-answer="${i}"></div>
        </div>`,
      )
      .join('')}</div>
      <div class="btn-row" style="margin-top:14px">
        <button class="btn btn--primary" data-act="check" style="flex:1">对答案</button>
        <button class="btn btn--ghost" data-act="again" style="flex:1">换一批</button>
      </div>`,
    onMount: (mask) => {
      mask.addEventListener('click', (evt) => {
        const btn = evt.target.closest('[data-act]')
        const act = btn?.dataset.act
        if (act === 'say') {
          const index = Number(btn.dataset.index)
          speak(items[index].word, { rate: 0.85 })
        }
        if (act === 'check' && !checked) {
          checked = true
          let wrong = 0
          items.forEach((item, i) => {
            const input = mask.querySelector(`[data-input="${i}"]`)
            const box = mask.querySelector(`[data-answer="${i}"]`)
            const result = gradeSpelling(input.value, item.word)
            const row = mask.querySelector(`[data-row="${i}"]`)
            row.classList.toggle('is-right', result === 'right')
            row.classList.toggle('is-wrong', result === 'wrong')
            box.innerHTML = `<span class="${result === 'right' ? 'text-ok' : 'text-bad'}">${
              result === 'right' ? '✓ 正确' : '✗ 正确拼写：' + escapeHtml(item.word)
            }</span>
            <button class="btn btn--quiet btn--sm" style="margin-left:8px"
              data-act="save-word" data-index="${i}">加入生词本</button>`
            if (result === 'wrong') {
              wrong += 1
              store.addMissed({ word: item.word, meaning: item.from }, lesson.title)
            }
          })
          toast(wrong ? `错 ${wrong} 个，已记入错词本` : '全对')
        }
        if (act === 'save-word') {
          const item = items[Number(btn.dataset.index)]
          if (store.findSaved(item.word)) {
            toast('已在生词本')
          } else {
            store.addSaved(
              { word: item.word, phonetic: '', meaning: '', example: item.from },
              { type: 'lesson', id: lesson.id, name: lesson.title },
            )
            store.ensureCard(item.word)
            toast('已加入生词本')
          }
        }
        if (act === 'again') {
          openDictationDrill(root, lesson)
        }
      })
    },
  })
}

/* ---------------- 短写 ---------------- */

function openWritingDrill(root, lesson) {
  const tasks = buildWritingTasks(lesson.sentences, lesson.title)
  const draft = store.getDraft(lesson.id) || {}

  openSheet({
    title: '短写',
    desc: '草稿按课存本地；「复制批改提示词」粘到 DeepSeek / ChatGPT 就能批改',
    body: tasks
      .map(
        (task, i) => `<div class="qa-item glass glass--flat">
          <div class="chip" style="background:var(--c-sep)">${escapeHtml(task.kind)}</div>
          <div style="margin-top:6px;font-size:14px;line-height:1.55" class="break-anywhere">${escapeHtml(
            task.prompt,
          )}</div>
          <textarea class="input" data-write="${i}" style="margin-top:8px;min-height:${
            i === 0 ? 80 : 140
          }px" placeholder="在这里写…">${escapeHtml(draft[task.id] || '')}</textarea>
          <div class="text-dim" style="font-size:12px;margin-top:4px" data-count="${i}">${
            countWords(draft[task.id] || '') ? `${countWords(draft[task.id] || '')} 词` : '　'
          }</div>
        </div>`,
      )
      .join('') +
      `<div class="btn-row" style="margin-top:14px">
        <button class="btn btn--ghost" data-act="save-draft" style="flex:1">存草稿</button>
        <button class="btn btn--primary" data-act="copy-prompt" style="flex:1">复制批改提示词</button>
      </div>
      <p class="text-dim" style="font-size:11.5px;margin-top:10px;line-height:1.6">
        可选：在设置里填本机批改地址后，这里会多出「本机批改」按钮（只在你自己的电脑上可用）。
      </p>`,
    onMount: (mask) => {
      const collect = () => tasks.map((t, i) => mask.querySelector(`[data-write="${i}"]`).value)

      const persist = () => {
        const values = collect()
        tasks.forEach((task, i) => store.saveDraft(lesson.id, { [task.id]: values[i] }))
      }

      mask.addEventListener('input', (evt) => {
        const area = evt.target.closest('[data-write]')
        if (!area) return
        const i = Number(area.dataset.write)
        const count = countWords(area.value)
        const hint = wordCountHint(count, tasks[i])
        mask.querySelector(`[data-count="${i}"]`).textContent = `${count} 词${hint ? ' · ' + hint : ''}`
        persist()
      })

      mask.addEventListener('click', async (evt) => {
        const act = evt.target.closest('[data-act]')?.dataset.act
        if (act === 'save-draft') {
          persist()
          toast('草稿已存本机')
        }
        if (act === 'copy-prompt') {
          persist()
          const prompt = buildGradePrompt(
            tasks,
            collect(),
            lesson.sentences.map((s) => s.text).join(' '),
          )
          try {
            await navigator.clipboard.writeText(prompt)
            toast('提示词已复制，粘贴给 AI 就能批改')
          } catch (err) {
            // 剪贴板在非安全上下文不可用，退回到「显示出来让用户自己选」
            openSheet({
              title: '复制失败，请手动全选复制',
              body: `<textarea class="input" style="min-height:260px" readonly>${escapeHtml(
                prompt,
              )}</textarea>`,
            })
          }
        }
      })
    },
  })
}
