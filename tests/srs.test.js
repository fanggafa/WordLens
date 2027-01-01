import { test } from 'node:test'
import assert from 'node:assert/strict'

import { DAY, EASE_MAX, EASE_MIN, STEPS, dueCards, gradeCard, isDue, newCard, upcoming } from '../js/srs.js'

const T0 = new Date('2027-01-01T08:00:00+08:00').getTime()

test('newCard 把到期时间设为现在（新词立即可复习）', () => {
  const card = newCard('apple', T0)
  assert.equal(card.word, 'apple')
  assert.equal(card.reps, 0)
  assert.equal(card.due, T0)
  assert.ok(isDue(card, T0))
})

test('gradeCard 不改原对象（纯函数）', () => {
  const card = newCard('apple', T0)
  const frozen = JSON.stringify(card)
  gradeCard(card, 5, T0)
  assert.equal(JSON.stringify(card), frozen)
})

test('答对一次后间隔进到第 1 档（1 天）', () => {
  const next = gradeCard(newCard('a', T0), 5, T0)
  assert.equal(next.interval, STEPS[1])
  assert.equal(next.due, T0 + STEPS[1] * DAY)
  assert.equal(next.reps, 1)
})

test('连续答对时档位递增，但有上限', () => {
  let card = newCard('a', T0)
  const intervals = []
  for (let i = 0; i < 12; i++) {
    card = gradeCard(card, 5, T0)
    intervals.push(card.interval)
  }
  assert.equal(card.interval, STEPS[STEPS.length - 1])
  // 单调不减：固定档位表不允许“答对了间隔反而变短”
  for (let i = 1; i < intervals.length; i++) {
    assert.ok(intervals[i] >= intervals[i - 1])
  }
})

test('“忘了”把 reps 归零、lapses 加一，间隔回到 1 天', () => {
  let card = gradeCard(newCard('a', T0), 5, T0)
  card = gradeCard(card, 5, T0)
  assert.ok(card.reps >= 2)
  const lapsed = gradeCard(card, 2, T0)
  assert.equal(lapsed.reps, 0)
  assert.equal(lapsed.lapses, 1)
  assert.equal(lapsed.interval, STEPS[1])
})

test('ease 始终夹在 [EASE_MIN, EASE_MAX]', () => {
  let card = newCard('a', T0)
  for (let i = 0; i < 100; i++) card = gradeCard(card, 5, T0)
  assert.ok(card.ease <= EASE_MAX)

  let low = newCard('b', T0)
  for (let i = 0; i < 100; i++) low = gradeCard(low, 2, T0)
  assert.ok(low.ease >= EASE_MIN)
})

test('“勉强”不跳档（与“熟”区分开）', () => {
  const start = gradeCard(newCard('a', T0), 5, T0)
  const hard = gradeCard(start, 4, T0)
  assert.equal(hard.reps, start.reps + 1)
  assert.ok(hard.ease < start.ease)
})

test('isDue 对 null 返回 false', () => {
  assert.equal(isDue(null, T0), false)
})

test('dueCards 只回到期的，并按到期时间升序', () => {
  const cards = [
    { word: 'c', due: T0 + 2 * DAY },
    { word: 'a', due: T0 - DAY },
    { word: 'b', due: T0 - 2 * DAY },
  ]
  assert.deepEqual(
    dueCards(cards, T0).map((c) => c.word),
    ['b', 'a'],
  )
})

test('upcoming 按天分桶，超过窗口的不计', () => {
  const cards = [
    { due: T0 },
    { due: T0 + DAY },
    { due: T0 + 3 * DAY },
    { due: T0 + 30 * DAY },
  ]
  const buckets = upcoming(cards, T0, 7)
  assert.equal(buckets.length, 7)
  assert.equal(buckets[0], 1)
  assert.equal(buckets[1], 1)
  assert.equal(buckets[3], 1)
  assert.equal(buckets.reduce((a, b) => a + b, 0), 3)
})
