import { test } from 'node:test'
import assert from 'node:assert/strict'

import {
  buildDictation,
  buildGradePrompt,
  buildPatterns,
  buildWritingTasks,
  contentWords,
  countWords,
  gradeSpelling,
  tokens,
  wordCountHint,
} from '../js/drill.js'

const SENTENCES = [
  { time: 0, text: 'The library opens at eight in the morning.' },
  { time: 4, text: 'A young student walks in with a heavy blue bag.' },
  { time: 9, text: 'She finds a quiet corner near the window.' },
  { time: 14, text: 'On the table there is an old dictionary and a notebook.' },
]

/* 固定随机源：用例一旦依赖 Math.random，失败就会时红时绿，没法当回归看。*/
const seeded = (() => {
  let seed = 42
  return () => {
    seed = (seed * 1103515245 + 12345) % 2147483648
    return seed / 2147483648
  }
})()

test('tokens 只切拉字母词，保留词内省号/连字符', () => {
  assert.deepEqual(tokens("It's a well-known fact."), ['it\'s', 'a', 'well-known', 'fact'])
})

test('contentWords 滤掉停用词与过短词', () => {
  const words = contentWords('The library opens at eight in the morning')
  assert.ok(!words.includes('the'))
  assert.ok(!words.includes('at'))
  assert.ok(words.includes('library'))
  assert.ok(words.includes('morning'))
  assert.ok(!words.includes('in'))
})

test('contentWords 内部去重（同一句里的重复词只留一个）', () => {
  const words = contentWords('book book books reading')
  assert.equal(words.filter((w) => w === 'book').length, 1)
})

test('buildDictation 默认抽 6 个，每项带首字母与长度提示', () => {
  const items = buildDictation(SENTENCES, 6, seeded)
  assert.ok(items.length > 0 && items.length <= 6)
  for (const item of items) {
    assert.match(item.hint, /^[A-Z]···· \d+ 个字母$/)
    assert.equal(item.hint.match(/\d+/)[0], String(item.word.length))
  }
})

test('buildDictation 不跨项重复（同一个词不会考两次）', () => {
  const items = buildDictation(SENTENCES, 20, seeded)
  const words = items.map((i) => i.word)
  assert.equal(new Set(words).size, words.length)
})

test('buildDictation 对空句子返回空数组', () => {
  assert.deepEqual(buildDictation([], 6, seeded), [])
  assert.deepEqual(buildDictation(null, 6, seeded), [])
})

test('buildPatterns 抽出的模板包含 ____，并保留原句作参考', () => {
  const patterns = buildPatterns(SENTENCES, 5)
  assert.ok(patterns.length >= 2)
  for (const p of patterns) {
    assert.ok(p.template.includes('____'))
    assert.ok(p.source.length > 0)
    assert.ok(p.word.length >= 4)
  }
})

test('buildPatterns 不会抽出重复模板', () => {
  const patterns = buildPatterns(SENTENCES, 10)
  const keys = patterns.map((p) => p.template.toLowerCase())
  assert.equal(new Set(keys).size, keys.length)
})

test('buildPatterns 跳过过短的句子（< 5 词换一个词就不成句）', () => {
  const patterns = buildPatterns([{ time: 0, text: 'Look at me.' }])
  assert.equal(patterns.length, 0)
})

test('buildWritingTasks 生成一道造句 + 一道 40~60 词小作文', () => {
  const tasks = buildWritingTasks(SENTENCES, 'Library')
  assert.equal(tasks.length, 2)
  assert.equal(tasks[0].kind, '造句')
  assert.equal(tasks[0].minWords, 6)
  assert.equal(tasks[1].kind, '小作文')
  assert.equal(tasks[1].minWords, 40)
  assert.equal(tasks[1].maxWords, 60)
})

test('countWords 按空白切词，忽略首尾空白', () => {
  assert.equal(countWords('  a b\tc\n d  '), 4)
  assert.equal(countWords(''), 0)
  assert.equal(countWords(null), 0)
})

test('gradeSpelling 忽略大小写与首尾空格，不忽略内部拼写', () => {
  assert.equal(gradeSpelling(' Apple ', 'apple'), 'right')
  assert.equal(gradeSpelling('aple', 'apple'), 'wrong')
  assert.equal(gradeSpelling('', 'apple'), 'wrong')
})

test('wordCountHint 给出还差 / 超出 / 达标', () => {
  const task = { minWords: 40, maxWords: 60 }
  assert.equal(wordCountHint(30, task), '还差 10 词')
  assert.equal(wordCountHint(70, task), '超了 10 词')
  assert.equal(wordCountHint(50, task), '字数达标')
  assert.equal(wordCountHint(10, null), '')
})

test('buildGradePrompt 把题目与学生作答都带进去（否则 AI 批什么）', () => {
  const tasks = buildWritingTasks(SENTENCES, 'Library')
  const prompt = buildGradePrompt(tasks, ['I go to the library.', 'My day at the library.'], 'context')
  assert.match(prompt, /造句/)
  assert.match(prompt, /I go to the library\./)
  assert.match(prompt, /参考课文：context/)
})

test('buildGradePrompt 对未作答显示占位而不是空白', () => {
  const tasks = buildWritingTasks(SENTENCES, 'Library')
  assert.match(buildGradePrompt(tasks, []), /未作答/)
})
