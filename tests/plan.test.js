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

const at = (iso) => new Date(iso)

test('dayKey 用本地日期，不能拿 toISOString 的 UTC 日期', () => {
  // 北京时间 1 月 1 日 07:30 在 UTC 下是去年 12 月 31 日
  assert.equal(dayKey(at('2027-01-01T07:30:00+08:00')), '2027-01-01')
  assert.equal(dayKey(at('2027-01-01T23:30:00+08:00')), '2027-01-01')
})

test('daysBetween 按本地零点算，不受时区攻变影响', () => {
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
  state = completeToday(PATH, state, at('2027-01-01T20:00:00+08:00'))
  assert.equal(state.lesson, 2)
  assert.equal(state.streak, 1)
  assert.equal(state.totalDays, 1)
  assert.ok(doneToday(state, at('2027-01-01T23:00:00+08:00')))
})

test('同一天重复点“完成今日”是幂等的（不能刷连续天数）', () => {
  let state = completeToday(PATH, createState('starter'), at('2027-01-01T09:00:00+08:00'))
  const again = completeToday(PATH, state, at('2027-01-01T21:00:00+08:00'))
  assert.equal(again.streak, state.streak)
  assert.equal(again.lesson, state.lesson)
  assert.equal(again.totalDays, state.totalDays)
})

test('连续两天完成时 streak 累加', () => {
  let state = completeToday(PATH, createState('starter'), at('2027-01-01T09:00:00+08:00'))
  state = completeToday(PATH, state, at('2027-01-02T09:00:00+08:00'))
  assert.equal(state.streak, 2)
  assert.equal(state.lesson, 3)
})

test('中间断一天时 streak 重置为 1（而不是继续加）', () => {
  let state = completeToday(PATH, createState('starter'), at('2027-01-01T09:00:00+08:00'))
  state = completeToday(PATH, state, at('2027-01-03T09:00:00+08:00'))
  assert.equal(state.streak, 1)
})

test('liveStreak 在断签后显示 0（但 state.streak 保留）', () => {
  const state = completeToday(PATH, createState('starter'), at('2027-01-01T09:00:00+08:00'))
  assert.equal(liveStreak(state, at('2027-01-02T09:00:00+08:00')), 1)
  assert.equal(liveStreak(state, at('2027-01-05T09:00:00+08:00')), 0)
  assert.equal(state.streak, 1)
})

test('阶段学完后停在最后一课，不自动跳阶段（跳阶段应由用户决定）', () => {
  let state = createState('starter')
  for (const day of ['2027-01-01', '2027-01-02', '2027-01-03']) {
    state = completeToday(PATH, state, at(`${day}T09:00:00+08:00`))
  }
  const task = currentTask(PATH, state)
  assert.equal(task.stage.id, 'starter')
  assert.equal(task.lesson, 3)
  assert.equal(task.finished, true)
})

test('switchStage 从新阶段第一课开始，连续天数不清零', () => {
  const before = completeToday(PATH, createState('starter'), at('2027-01-01T09:00:00+08:00'))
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
