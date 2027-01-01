import { test } from 'node:test'
import assert from 'node:assert/strict'

import { formatTime, indexAt, parseLrc, sentencesFromPlainText, toSeconds } from '../js/lrc.js'

const SAMPLE = `[ti:Lesson 1]\n[ar:New Concept]\n[00:00.00]Excuse me?\n[00:02.50]Yes?\n[00:04.00][00:30.00]Is this your handbag?\n[00:06.00]Pardon?\n`

test('toSeconds 正确处理毫秒位（.5 / .50 / .500 都见过）', () => {
  assert.equal(toSeconds('1', '02', '5'), 62.5)
  assert.equal(toSeconds('1', '02', '50'), 62.5)
  assert.equal(toSeconds('1', '02', '500'), 62.5)
  assert.equal(toSeconds('0', '03', undefined), 3)
})

test('parseLrc 抽正文，丢掉只有标签或没有时间戳的行', () => {
  const out = parseLrc(SAMPLE)
  assert.equal(out.length, 5)
  assert.deepEqual(out[0], { time: 0, text: 'Excuse me?' })
})

test('parseLrc 把同一行多个时间戳展开成多条（重复句）', () => {
  const out = parseLrc(SAMPLE)
  const repeated = out.filter((s) => s.text === 'Is this your handbag?')
  assert.equal(repeated.length, 2)
  assert.deepEqual(
    repeated.map((s) => s.time),
    [4, 30],
  )
})

test('parseLrc 按时间升序返回（源文件不一定有序）', () => {
  const out = parseLrc('[00:10.00]late\n[00:02.00]early\n')
  assert.equal(out[0].text, 'early')
})

test('parseLrc 对空输入 / null 返回空数组', () => {
  assert.deepEqual(parseLrc(''), [])
  assert.deepEqual(parseLrc(null), [])
})

test('indexAt 返回“当前正在读的那一句”', () => {
  const sentences = parseLrc(SAMPLE)
  assert.equal(indexAt(sentences, 0), 0)
  assert.equal(indexAt(sentences, 2.4), 0)
  assert.equal(indexAt(sentences, 2.5), 1)
  assert.equal(indexAt(sentences, 3.9), 1)
  assert.equal(indexAt(sentences, 4), 2)
})

test('indexAt 在开头之前返回 -1（否则会误标第一句为“当前”）', () => {
  const sentences = parseLrc('[00:05.00]hello\n')
  assert.equal(indexAt(sentences, 1), -1)
})

test('indexAt 对空数组不抛错', () => {
  assert.equal(indexAt([], 10), -1)
  assert.equal(indexAt(null, 10), -1)
})

test('formatTime 输出 mm:ss', () => {
  assert.equal(formatTime(0), '00:00')
  assert.equal(formatTime(9), '00:09')
  assert.equal(formatTime(65), '01:05')
  assert.equal(formatTime(-3), '00:00')
})

test('sentencesFromPlainText 无 LRC 时也能切句（按句号）', () => {
  const out = sentencesFromPlainText('Hello there. This is a test! Is it?')
  assert.equal(out.length, 3)
  assert.equal(out[0].text, 'Hello there.')
  assert.ok(out[1].time > out[0].time)
})

test('sentencesFromPlainText 每个句子至少间隔 1.5 秒（太短的句子不能堆在同一秒）', () => {
  const out = sentencesFromPlainText('Hi. Ok. Yes.')
  for (let i = 1; i < out.length; i++) {
    assert.ok(out[i].time - out[i - 1].time >= 1.5)
  }
})
