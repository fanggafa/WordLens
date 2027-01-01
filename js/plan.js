// plan.js —— 「今日学习」路径推进的纯函数。
//
// 为什么不用日期推导「今天该学第几课」：
// 一旦缺席一天，日期推导会让后面的课全部错位，用户回来看到的是第 5 课而不是第 3 课。
// 所以进度是一个「计数器」，日期只用来算连续天数。

export const DAY = 24 * 60 * 60 * 1000

/** 本地日期键 YYYY-MM-DD。
 * 刻意不用 toISOString() —— 它转成 UTC，北京时间早上 8 点前会退到前一天，
 * 导致「今天完成了」在第二天凌晨又被计一次。*/
export function dayKey(date = new Date()) {
  const d = new Date(date)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

/** 两个日期键相差的天数（按本地零点计算）*/
export function daysBetween(a, b) {
  if (!a || !b) return Infinity
  const [ay, am, ad] = a.split('-').map(Number)
  const [by, bm, bd] = b.split('-').map(Number)
  const t1 = new Date(ay, am - 1, ad).getTime()
  const t2 = new Date(by, bm - 1, bd).getTime()
  return Math.round((t2 - t1) / DAY)
}

export function createState(stageId = 'starter') {
  return { stageId, lesson: 1, streak: 0, best: 0, lastDone: null, totalDays: 0 }
}

/** 当前应该学哪一课。
 * 路径走完时保持停在最后一课，不自动跳阶段 —— 阶段切换应该由用户决定，
 * 否则一个阶段学完会默默跳到下一本教材，用户完全无感。*/
export function currentTask(path, state) {
  const stages = path?.stages ?? []
  if (!stages.length) return null
  const index = Math.max(0, stages.findIndex((s) => s.id === state.stageId))
  const stage = stages[index] || stages[0]
  const from = stage.from ?? 1
  const to = stage.to ?? from
  const raw = Math.max(state.lesson ?? from, from)
  const lesson = Math.min(raw, to)
  return {
    stage,
    stageIndex: index,
    lesson,
    from,
    to,
    wordsPerDay: stage.wordsPerDay ?? 10,
    source: stage.source ?? '',
    // 用未夹紧的 raw 算完成数：否则学完一阶段（lesson 已到 to+1）
    // 会被夹回 to，进度永远停在 (to-from)/(to-from+1)，连 100% 都摸不到。
    doneInStage: Math.min(raw - from, to - from + 1),
    totalInStage: to - from + 1,
    finished: raw > to,
  }
}

/** 标记今日完成：推进一课 + 维护连续天数。
 * 同一天重复调用不重复计数（幂等），否则连点两下按钮就能刷天数。*/
export function completeToday(path, state, now = new Date()) {
  const today = dayKey(now)
  const task = currentTask(path, state)
  if (!task) return { ...state }
  if (state.lastDone === today) {
    return { ...state }
  }

  const gap = daysBetween(state.lastDone, today)
  const streak = gap === 1 ? (state.streak || 0) + 1 : 1
  const nextLesson = Math.min(task.lesson + 1, task.to + 1)

  return {
    ...state,
    lesson: nextLesson,
    streak,
    best: Math.max(state.best || 0, streak),
    lastDone: today,
    totalDays: (state.totalDays || 0) + 1,
  }
}

/** 今天是否已完成（用 lastDone 判定，不用「上一课号」）*/
export function doneToday(state, now = new Date()) {
  return state?.lastDone === dayKey(now)
}

/** 连续天数：隔了不止一天就归零显示（但 state.streak 保留，下次完成时重置）*/
export function liveStreak(state, now = new Date()) {
  if (!state?.lastDone) return 0
  const gap = daysBetween(state.lastDone, dayKey(now))
  if (gap <= 0) return state.streak || 0
  if (gap === 1) return state.streak || 0
  return 0
}

/** 换阶段：从目标阶段的起始课重新开始，连续天数不归零 */
export function switchStage(state, stageId, from = 1) {
  return { ...state, stageId, lesson: from }
}

/** 阶段进度百分比 */
export function stagePercent(task) {
  if (!task || !task.totalInStage) return 0
  return Math.min(100, Math.round((task.doneInStage / task.totalInStage) * 100))
}
