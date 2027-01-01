// today.js —— 今日学习：分级路径 + 每日一课 + 连续天数。
//
// 路径数据在 data/path.json，不在代码里：导学顺序是会调的东西，
// 换一个阶段的范围不应该要求改 JS。

import { completeToday, createState, currentTask, doneToday, liveStreak, stagePercent, switchStage } from './plan.js'
import { emptyState, escapeHtml, openSheet, toast } from './ui.js'
import { dueCards } from './srs.js'
import * as store from './store.js'

let pathCache = null

export async function loadPath() {
  if (pathCache) return pathCache
  const res = await fetch('data/path.json')
  if (!res.ok) throw new Error(`path.json 读取失败（HTTP ${res.status}）`)
  pathCache = await res.json()
  return pathCache
}

export async function render(ctx) {
  let path
  try {
    path = await loadPath()
  } catch (err) {
    return { title: '今日', html: emptyState('学习路径没加载出来', err.message) }
  }

  const state = store.getPathState() || createState(path.stages[0]?.id || 'starter')
  const task = currentTask(path, state)
  const streak = liveStreak(state)
  const done = doneToday(state)
  const cards = store.getCards()
  const due = dueCards(cards)
  const missed = store.getMissed()

  const html = `
    <div class="glass glass--pad" style="margin-top:4px">
      <div style="display:flex;align-items:baseline;gap:8px">
        <div style="font-size:15px;font-weight:700">${escapeHtml(task.stage.name)}</div>
        <div class="text-dim num" style="font-size:12px">第 ${task.stageIndex + 1} / ${path.stages.length} 阶段</div>
      </div>
      <div class="bar" style="margin-top:10px">
        <div class="bar__fill" style="width:${stagePercent(task)}%"></div>
      </div>
      <div class="text-dim num" style="font-size:11.5px;margin-top:6px">
        阶段进度 ${stagePercent(task)}% · 第 ${task.lesson} / ${task.to} 课
      </div>
    </div>

    <div class="stat-row" style="margin-top:12px">
      <div class="stat glass glass--flat">
        <div class="stat__num">${streak}</div>
        <div class="stat__label">连续天数</div>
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

    <div class="section">
      <div class="section__head">
        <div class="section__title">今日任务</div>
        <div class="section__hint">${done ? '今天已完成' : '一课 + 建议记词'}</div>
      </div>
      <div class="glass glass--pad">
        <div style="font-size:16px;font-weight:700">${escapeHtml(task.stage.name)} · 第 ${task.lesson} 课</div>
        <div class="text-dim" style="font-size:12.5px;margin-top:4px;line-height:1.6">
          建议记词 ${task.wordsPerDay} 个${task.source ? ` · 教材：${escapeHtml(task.source)}` : ''}
        </div>
        <div class="btn-row" style="margin-top:12px">
          <button class="btn btn--primary btn--sm" data-act="start">开始今日课文</button>
          <button class="btn btn--ghost btn--sm" data-act="practice">今日练习</button>
          <button class="btn btn--ghost btn--sm" data-act="write">今日短写</button>
        </div>
        <button class="btn ${done ? 'btn--quiet' : 'btn--primary'} btn--block" data-act="complete"
          style="margin-top:10px" ${done ? 'disabled' : ''}>
          ${done ? '今日已完成' : '完成今日'}
        </button>
      </div>
    </div>

    <div class="section">
      <div class="section__head">
        <div class="section__title">复习</div>
        <div class="section__hint">SM-2 简化调度</div>
      </div>
      <div class="btn-row">
        <button class="btn btn--ghost btn--sm" data-go="#/review/due">开始复习${due.length ? `（${due.length}）` : ''}</button>
        <button class="btn btn--ghost btn--sm" data-go="#/saved">生词本</button>
      </div>
    </div>

    <div class="section" style="padding-bottom:20px">
      <button class="btn btn--ghost btn--block btn--sm" data-act="pick-stage">选择起点阶段</button>
    </div>
  `

  const mount = (root) => {
    root.addEventListener('click', async (evt) => {
      const act = evt.target.closest('[data-act]')?.dataset.act
      if (!act) return

      if (act === 'start') {
        ctx.go('#/read/demo')
      }
      if (act === 'practice') {
        ctx.go('#/read/demo')
        toast('打开课文后点「句型」或「听写」')
      }
      if (act === 'write') {
        ctx.go('#/read/demo')
        toast('打开课文后点「短写」')
      }
      if (act === 'complete') {
        const next = completeToday(path, state)
        store.savePathState(next)
        toast(`完成！连续 ${next.streak} 天`)
        ctx.refresh()
      }
      if (act === 'pick-stage') {
        openStagePicker(path, state, ctx)
      }
    })
  }

  return {
    title: '今日',
    sub: done ? '今天已完成 · 明天继续' : `${streak} 天连续`,
    html,
    mount,
  }
}

function openStagePicker(path, state, ctx) {
  openSheet({
    title: '选择起点阶段',
    desc: '换阶段会从该阶段第一课开始，连续天数不清零',
    body: `<div class="list glass glass--flat">${path.stages
      .map(
        (stage) => `<button class="row" data-act="pick" data-stage="${escapeHtml(stage.id)}"
          data-from="${stage.from}">
          <div class="row__main">
            <div class="row__title">${escapeHtml(stage.name)}</div>
            <div class="row__desc">第 ${stage.from}–${stage.to} 课 · 每课 ${stage.wordsPerDay} 词</div>
          </div>
          <div class="row__tail">${state.stageId === stage.id ? '当前' : '›'}</div>
        </button>`,
      )
      .join('')}</div>`,
    onMount: (mask) => {
      mask.addEventListener('click', (evt) => {
        const btn = evt.target.closest('[data-act="pick"]')
        if (!btn) return
        const next = switchStage(state, btn.dataset.stage, Number(btn.dataset.from) || 1)
        store.savePathState(next)
        openSheet({ title: '已切换', body: '<p class="sheet__desc">从新阶段第一课开始。</p>' })
        toast('已切换阶段')
        ctx.refresh()
      })
    },
  })
}
