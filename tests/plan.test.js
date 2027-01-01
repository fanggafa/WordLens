import { test } from 'node:test'
import assert from 'node:assert/strict'

import {
  completeToday,
  createState,
  currentTask,
  dayKey,
  daysBetween,
  doneToday,
  liveStreak,
  stagePercent,
  switchStage,
} from '../js/plan.js'

const PATH = {
  stages: [
    { id: 'starter', name: '入门', from: 1, to: 3, wordsPerDay: 8 },
    { id: 'basic', name: '基础', from: 4, to: 6, wordsPerDay: 12 },
  ],
}

/** 用「本地时间分量」造日期，不要写 `+08:00` 这种绝对时刻。
 *
 * 为什么（2027-01 真实事故）：原先写的是 new Date('2027-01-01T07:30:00+08:00')，
 * 它在北京是 1 月 1 日 07:30，在 UTC 却是 2026-12-31T23:30 —— 于是同一条断言
 * 在本地（Asia/Shanghai）绿、在 CI（UTC）红，看起来像「实现坏了」。
 * CI 的单元测试就是这么连红四次的。
 *
 * new Date(y, m-1, d, h, min) 不涉及时区：拿到的是「本地时间的那个时刻」，
 * 所以任何时区下 dayKey() 的期望值都一样 —— 而这正是这些用例要验证的东西。
 */
const at = (y, m, d, h = 9, min = 0) => new Date(y, m - 1, d, h, min)

test('dayKey 取本地日期分量，不因时刻靠近零点而跨到前一天或后一天', () => {
  // 0:05 与 23:55 都必须是同一天。
  // 若实现改成 toISOString().slice(0,10)，正向时区下 0:05 会变成前一天。
  assert.equal(dayKey(at(2027, 1, 1, 0, 5)), '2027-01-01')
  assert.equal(dayKey(at(2027, 1, 1, 7, 30)), '2027-01-01')
  assert.equal(dayKey(at(2027, 1, 1, 23, 55)), '2027-01-01')
  // 月初 / 年末补零
  assert.equal(dayKey(at(2027, 9, 5)), '2027-09-05')
  assert.equal(dayKey(at(2026, 12, 31, 23, 59)), '2026-12-31')
})

test('daysBetween 按本地零点算，不受时刻影响', () => {
  assert.equal(daysBetween('2027-01-01', '2027-01-02'), 1)
  assert.equal(daysBetween('2027-01-01', '2027-01-08'), 7)
  assert.equal(daysBetween('2027-01-02', '2027-01-01'), -1)
  assert.equal(daysBetween(null, '2027-01-01'), Infinity)
})

test('currentTask 返回当前阶段与当前课', () => {
  const task = currentTask(PATH, createState('starter'))
  assert.equal(task.stage.id, 'starter')
  assert.equal(task.lesson, 1)
  assert.equal(task.totalInStage, 3)
  assert.equal(task.finished, false)
})

test('currentTask 把超出范围的课号夹回阶段区间', () => {
  const task = currentTask(PATH, { ...createState('starter'), lesson: 99 })
  assert.equal(task.lesson, 3)
})

test('完成今日推进一课并带上连续天数', () => {
  let state = createState('starter')
  state = completeToday(PATH, state, at(2027, 1, 1, 20, 0))
  assert.equal(state.lesson, 2)
  assert.equal(state.streak, 1)
  assert.equal(state.totalDays, 1)
  assert.ok(doneToday(state, at(2027, 1, 1, 23, 0)))
})

test('同一天重复点“完成今日”是幂等的（不能刷连续天数）', () => {
  let state = completeToday(PATH, createState('starter'), at(2027, 1, 1, 9, 0))
  const again = completeToday(PATH, state, at(2027, 1, 1, 21, 0))
  assert.equal(again.streak, state.streak)
  assert.equal(again.lesson, state.lesson)
  assert.equal(again.totalDays, state.totalDays)
})

test('连续两天完成时 streak 累加', () => {
  let state = completeToday(PATH, createState('starter'), at(2027, 1, 1))
  state = completeToday(PATH, state, at(2027, 1, 2))
  assert.equal(state.streak, 2)
  assert.equal(state.lesson, 3)
})

test('中间断一天时 streak 重置为 1（而不是继续加）', () => {
  let state = completeToday(PATH, createState('starter'), at(2027, 1, 1))
  state = completeToday(PATH, state, at(2027, 1, 3))
  assert.equal(state.streak, 1)
})

test('liveStreak 在断签后显示 0（但 state.streak 保留）', () => {
  const state = completeToday(PATH, createState('starter'), at(2027, 1, 1))
  assert.equal(liveStreak(state, at(2027, 1, 2)), 1)
  assert.equal(liveStreak(state, at(2027, 1, 5)), 0)
  assert.equal(state.streak, 1)
})

test('阶段学完后停在最后一课，不自动跳阶段（跳阶段应由用户决定）', () => {
  let state = createState('starter')
  for (const day of [1, 2, 3]) {
    state = completeToday(PATH, state, at(2027, 1, day))
  }
  const task = currentTask(PATH, state)
  assert.equal(task.stage.id, 'starter')
  assert.equal(task.lesson, 3)
  assert.equal(task.finished, true)
})

test('switchStage 从新阶段第一课开始，连续天数不清零', () => {
  const before = completeToday(PATH, createState('starter'), at(2027, 1, 1))
  const after = switchStage(before, 'basic', 4)
  assert.equal(after.stageId, 'basic')
  assert.equal(after.lesson, 4)
  assert.equal(after.streak, before.streak)
})

test('stagePercent 取整并在 0~100 之间', () => {
  const task = currentTask(PATH, createState('starter'))
  assert.equal(stagePercent(task), 0)
  const done = currentTask(PATH, { ...createState('starter'), lesson: 4 })
  assert.equal(stagePercent(done), 100)
  assert.equal(stagePercent(null), 0)
})

test('路径为空时不崩', () => {
  assert.equal(currentTask({ stages: [] }, createState('x')), null)
  assert.equal(currentTask(null, createState('x')), null)
})
