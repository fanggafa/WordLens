// review.js —— 生词本 + 间隔复习 + 错词本。
//
// 两个列表长得像但取数逻辑不同：
// - 生词本按「加入时间倒序」（用户想找刚才存的那个词）
// - 复习按「到期时间升序」（最久没见的先来）
// 所以不复用同一个排序函数。

import { dueCards } from './srs.js'
import { emptyState, escapeHtml, openSheet, since, toast } from './ui.js'
import { canSpeak, speak } from './speech.js'
import * as store from './store.js'

/* ---------------- 生词本 ---------------- */

export async function renderSaved(ctx) {
  const saved = store.getSavedList()
  const missed = store.getMissed()
  const due = dueCards(store.getCards())

  const sourceLabel = (source) => {
    if (!source) return '未知来源'
    if (source.type === 'book') return source.name || '词书'
    if (source.type === 'lesson') return source.name || '课文'
    return '未知来源'
  }

  const html = `
    <div class="stat-row" style="margin-top:4px">
      <div class="stat glass glass--flat">
        <div class="stat__num">${saved.length}</div>
        <div class="stat__label">生词</div>
      </div>
      <div class="stat glass glass--flat">
        <div class="stat__num">${due.length}</div>
        <div class="stat__label">待复习</div>
      </div>
      <div class="stat glass glass--flat">
        <div class="stat__num">${missed.length}</div>
        <div class="stat__label">错词</div>
      </div>
    </div>

    <div class="btn-row" style="margin-top:12px">
      <button class="btn btn--primary btn--sm" data-go="#/review/due">
        开始复习${due.length ? `（${due.length}）` : ''}
      </button>
      <button class="btn btn--ghost btn--sm" data-act="open-missed">听写错词本</button>
    </div>

    <div class="section">
      <div class="section__head">
        <div class="section__title">生词本</div>
        <div class="section__hint">${saved.length ? '按加入时间倒序' : ''}</div>
      </div>
      ${
        saved.length
          ? `<div class="list glass glass--flat">${saved
              .map(
                (item) => `<div class="row">
                  <button class="row__main" style="text-align:left;min-width:0" data-word="${escapeHtml(
                    item.word,
                  )}">
                    <div class="row__title">${escapeHtml(item.word)}
                      <span class="chip" style="background:var(--c-sep);margin-left:6px">${escapeHtml(
                        sourceLabel(item.source),
                      )}</span>
                    </div>
                    <div class="row__desc">${escapeHtml(item.meaning || '（无释义）')}</div>
                  </button>
                  <button class="icon-btn" data-del="${escapeHtml(item.word)}" aria-label="删除">✕</button>
                </div>`,
              )
              .join('')}</div>`
          : emptyState('生词本还是空的', '在词库或课文里点词，「加入生词本」就会出现在这里')
      }
    </div>
  `

  const mount = (root) => {
    root.addEventListener('click', (evt) => {
      const del = evt.target.closest('[data-del]')
      if (del) {
        const word = del.dataset.del
        store.removeSaved(word)
        store.dropCard(word)
        toast('已删除')
        ctx.refresh()
        return
      }

      const wordBtn = evt.target.closest('[data-word]')
      if (wordBtn) {
        const word = wordBtn.dataset.word
        const item = store.getSavedList().find((x) => x.word === word)
        if (!item) return
        openSheet({
          title: '生词',
          body: `<div style="text-align:center;padding:6px 0 12px">
            <div style="font-size:26px;font-weight:750" class="break-anywhere">${escapeHtml(item.word)}</div>
            ${item.phonetic ? `<div class="text-dim" style="margin-top:4px">${escapeHtml(item.phonetic)}</div>` : ''}
            <div style="margin-top:10px;white-space:pre-wrap;line-height:1.6" class="break-anywhere">${escapeHtml(
              item.meaning || '',
            )}</div>
            ${item.example ? `<div class="flip__example" style="text-align:left">${escapeHtml(item.example)}</div>` : ''}
            <div class="text-dim" style="font-size:11.5px;margin-top:10px">
              加入于 ${since(item.at)} · 来源：${escapeHtml(sourceLabel(item.source))}
            </div>
          </div>
          <div class="btn-row">
            <button class="btn btn--ghost" data-listen style="flex:1">发音</button>
          </div>`,
          onMount: (mask) => {
            mask.addEventListener('click', (evt2) => {
              if (evt2.target.closest('[data-listen]')) {
                if (!canSpeak()) {
                  toast('这个浏览器不支持语音合成')
                  return
                }
                speak(item.word)
              }
            })
          },
        })
      }

      if (evt.target.closest('[data-act="open-missed"]')) {
        const missedNow = store.getMissed()
        openSheet({
          title: '听写错词本',
          desc: missedNow.length ? '按最近出错排序' : '',
          body: missedNow.length
            ? `<div class="list glass glass--flat">${missedNow
                .map(
                  (item) => `<div class="row">
                    <div class="row__main">
                      <div class="row__title">${escapeHtml(item.word)}</div>
                      <div class="row__desc">${escapeHtml(item.lesson || '')} · ${since(item.at)}</div>
                    </div>
                  </div>`,
                )
                .join('')}</div>
              <div class="btn-row" style="margin-top:14px">
                <button class="btn btn--ghost btn--block" data-clear-missed>清空错词本</button>
              </div>`
            : emptyState('还没有错词', '听写错过的词会自动出现在这里'),
          onMount: (mask) => {
            mask.addEventListener('click', (evt2) => {
              if (evt2.target.closest('[data-clear-missed]')) {
                store.clearMissed()
                mask.remove()
                toast('错词本已清空')
                ctx.refresh()
              }
            })
          },
        })
      }
    })
  }

  return { title: '生词', sub: `${saved.length} 词 · ${due.length} 待复习`, html, mount }
}

/* ---------------- 复习会话 ---------------- */

export async function renderSession(ctx, mode = 'due') {
  const queue = dueCards(store.getCards())
  if (!queue.length) {
    return {
      title: '复习',
      html: emptyState(
        '现在没有到期要复习的词',
        '间隔复习只在到期后才出现。先去词库存几个新词，或者完成今日任务。',
        '<button class="btn btn--ghost btn--sm" data-go="#/saved">回生词本</button>',
      ),
    }
  }

  let index = 0
  let revealed = false

  const html = `
    <div style="display:flex;align-items:center;gap:10px;margin:6px 2px 10px">
      <button class="icon-btn" data-go="#/saved" aria-label="退出复习">✕</button>
      <div style="flex:1;min-width:0">
        <div style="font-size:14px;font-weight:700">间隔复习</div>
        <div class="text-dim num" style="font-size:11.5px" id="review-pos">1 / ${queue.length}</div>
      </div>
    </div>
    <div id="review-area"></div>
  `

  const mount = (root) => {
    const area = root.querySelector('#review-area')
    const pos = root.querySelector('#review-pos')

    const paint = () => {
      const card = queue[index]
      if (!card) {
        area.innerHTML = emptyState(
          '这一轮复习完了',
          '下一次到期时再来。',
          '<button class="btn btn--primary btn--sm" data-go="#/saved">回生词本</button>',
        )
        pos.textContent = `${queue.length} / ${queue.length}`
        return
      }
      const entry = store.getSavedList().find((x) => x.word.toLowerCase() === card.word.toLowerCase())
      pos.textContent = `${index + 1} / ${queue.length}`
      area.innerHTML = `
        <div class="glass glass--pad flip-stage" style="padding:22px 18px;text-align:center">
          <div style="font-size:28px;font-weight:750" class="break-anywhere">${escapeHtml(card.word)}</div>
          ${entry?.phonetic ? `<div class="text-dim" style="margin-top:6px">${escapeHtml(entry.phonetic)}</div>` : ''}
          ${
            revealed
              ? `<div style="margin-top:14px;line-height:1.6;white-space:pre-wrap" class="break-anywhere">${escapeHtml(
                  entry?.meaning || '（没有释义）',
                )}</div>`
              : `<div class="text-dim" style="font-size:12.5px;margin-top:14px">想一想释义，再翻开</div>`
          }
        </div>
        <div class="btn-row" style="margin-top:14px">
          ${
            revealed
              ? `<button class="btn btn--ghost" data-grade="2" style="flex:1">忘了</button>
                 <button class="btn btn--ghost" data-grade="4" style="flex:1">勉强</button>
                 <button class="btn btn--primary" data-grade="5" style="flex:1">熟</button>`
              : `<button class="btn btn--primary btn--block" data-reveal>翻开释义</button>`
          }
        </div>
        <div class="btn-row" style="margin-top:10px">
          <button class="btn btn--ghost btn--sm" data-listen style="flex:1">发音</button>
        </div>
      `
    }

    root.addEventListener('click', (evt) => {
      if (evt.target.closest('[data-reveal]')) {
        revealed = true
        paint()
        return
      }
      const gradeBtn = evt.target.closest('[data-grade]')
      if (gradeBtn) {
        const card = queue[index]
        store.gradeWord(card.word, Number(gradeBtn.dataset.grade))
        revealed = false
        index += 1
        paint()
        return
      }
      if (evt.target.closest('[data-listen]')) {
        speak(queue[index]?.word || '')
      }
    })

    paint()
  }

  return {
    title: '复习',
    sub: mode === 'due' ? `${queue.length} 个到期` : mode,
    html,
    mount,
  }
}
