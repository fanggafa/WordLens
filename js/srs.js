// srs.js —— 间隔复习调度的纯函数（PRD 3.4：SM-2 简化算法）。
//
// 与教科书 SM-2 的差异，以及为什么要这样改：
// 1. 间隔档位改成固定表。原版的 interval = interval * ease 会让一个词
//    在第 6 次复习时跳到 200 天以上，而这是一个「备考 + 碎片时间」的工具，
//    用户只需要在考试前反复见到它，不需要半年后还准时提醒。
// 2. 反馈只有 3 个（忘了 / 勉强 / 熟），不是 0~5 分。
//    手机上让用户选六个等第是没法用的，而且用户会惯性选同一档，评分就失去信息。
// 3. 结果仍然存 ease，为了「勉强」这一类以后能自动变简单或变难。

export const DAY = 24 * 60 * 60 * 1000

/** 固定间隔（天）。下标 = 连续答对次数。*/
export const STEPS = [0, 1, 2, 4, 7, 15, 30, 60]

export const EASE_DEFAULT = 2.5
export const EASE_MIN = 1.3
export const EASE_MAX = 2.9

/** 三个反馈按钮 → 内部评分 */
export const GRADES = [
  { id: 'again', label: '忘了', quality: 2, hint: '重新从 1 天开始' },
  { id: 'hard', label: '勉强', quality: 4, hint: '间隔不跳档' },
  { id: 'good', label: '熟', quality: 5, hint: '间隔跳到下一档' },
]

export function newCard(word, now = Date.now()) {
  return {
    word,
    ease: EASE_DEFAULT,
    reps: 0,
    lapses: 0,
    interval: 0,
    due: now,
    last: null,
  }
}

function clampEase(value) {
  return Math.min(EASE_MAX, Math.max(EASE_MIN, Number(value.toFixed(2))))
}

/** 根据反馈推进一张卡片，返回新卡片（不改原对象）。*/
export function gradeCard(card, quality, now = Date.now()) {
  const base = card ? { ...card } : newCard('', now)
  const q = Number(quality)
  if (q < 3) {
    base.reps = 0
    base.lapses = (base.lapses || 0) + 1
    base.interval = STEPS[1]
    base.ease = clampEase((base.ease || EASE_DEFAULT) - 0.2)
  } else if (q === 4) {
    // 「勉强」：档位不跳，只把当前间隔再走一遍，并轻微降低 ease
    base.reps = (base.reps || 0) + 1
    base.interval = STEPS[Math.min(base.reps, STEPS.length - 1)]
    base.ease = clampEase((base.ease || EASE_DEFAULT) - 0.05)
  } else {
    base.reps = (base.reps || 0) + 1
    base.interval = STEPS[Math.min(base.reps, STEPS.length - 1)]
    base.ease = clampEase((base.ease || EASE_DEFAULT) + 0.05)
  }
  base.last = now
  base.due = now + base.interval * DAY
  return base
}

export function isDue(card, now = Date.now()) {
  if (!card) return false
  return (card.due ?? 0) <= now
}

/** 今日待复习：到期卡片，按到期时间升序（最久没见的优先）*/
export function dueCards(cards, now = Date.now()) {
  return (cards || []).filter((c) => isDue(c, now)).sort((a, b) => (a.due ?? 0) - (b.due ?? 0))
}

/** 未来 7 天的到期数量，用于「今日」页展示工作量 */
export function upcoming(cards, now = Date.now(), days = 7) {
  const buckets = new Array(days).fill(0)
  for (const card of cards || []) {
    const delta = Math.floor(((card.due ?? 0) - now) / DAY)
    if (delta >= 0 && delta < days) buckets[delta] += 1
  }
  return buckets
}
