import { test } from 'node:test'
import assert from 'node:assert/strict'

import {
  cleanText,
  dedupe,
  detectHeader,
  inferColumns,
  oneLine,
  parseSheetRows,
  parseTxt,
  splitSenses,
} from '../js/parse.js'

// 样本都是上游真实表格的形状，不是我编的：
// ① 四级高频词 2000：有表头 4 列
// ② 扇贝 IT 的 java 词表：无表头 2 列
// ③ 扇贝 txt：单词 + 词性 + 释义，中间用空格
const WITH_HEADER = [
  ['单词', '英音', '美音', '释义'],
  ['expand', '[ɪkˈspænd]', '[ɪkˈspɛnd]', 'vt. 扩张；使膨胀'],
  ['rotate', '[rəʊˈteɪt]', '[ˈroʊteɪt]', 'vt. 使旋转\nvi. 旋转'],
]

const NO_HEADER = [
  ['method', 'n.方法, 办法, 措施, 条理'],
  ['item', 'n.一件商品（或物品）；项目，条款'],
]

test('detectHeader 能认出“单词 + 释义”的表头行', () => {
  const header = detectHeader(WITH_HEADER)
  assert.ok(header)
  assert.equal(header.rowIndex, 0)
  assert.equal(header.cols.word, 0)
  assert.equal(header.cols.uk, 1)
  assert.equal(header.cols.us, 2)
  assert.equal(header.cols.meaning, 3)
})

test('detectHeader 对无表头数据返回 null', () => {
  assert.equal(detectHeader(NO_HEADER), null)
})

test('detectHeader 只看前 6 行（说明页在前时不至于把标题当列名）', () => {
  const rows = [
    ['说明', '本表来自 xx'],
    [],
    [],
    [],
    [],
    [],
    ['单词', '释义'],
    ['apple', '苹果'],
  ]
  assert.equal(detectHeader(rows), null)
})

test('有表头时取当前列值，并保留释义原文（多行不压）', () => {
  const entries = parseSheetRows(WITH_HEADER)
  assert.equal(entries.length, 2)
  assert.equal(entries[0].word, 'expand')
  // 有美音时优先取美音（上游表里美音列更完整，缺英音的行很多）
  assert.equal(entries[0].phonetic, '[ɪkˈspɛnd]')
  assert.match(entries[1].meaning, /\n/)
})

test('无表头时按位置约定推断：首列单词，次列释义', () => {
  const entries = parseSheetRows(NO_HEADER)
  assert.equal(entries.length, 2)
  assert.equal(entries[0].word, 'method')
  assert.match(entries[0].meaning, /方法/)
})

test('inferColumns 能把音标列认出来（而不是当成释义）', () => {
  const rows = [
    ['apple', '/ˈæpl/', 'n. 苹果'],
    ['banana', '/bəˈnɑːnə/', 'n. 香蕉'],
    ['cherry', '/ˈtʃeri/', 'n. 樱桃'],
  ]
  const cols = inferColumns(rows, 0)
  assert.equal(cols.word, 0)
  assert.equal(cols.phonetic, 1)
  assert.equal(cols.meaning, 2)
})

test('parseTxt 靠词性标记切分', () => {
  const entries = parseTxt('instrumental adj.起作用的, 有帮助的\nemerge v.出现；兴起\n')
  assert.equal(entries.length, 2)
  assert.equal(entries[0].word, 'instrumental')
  assert.match(entries[0].meaning, /^adj\./)
})

test('parseTxt 没有词性标记时退回第一个空白切分', () => {
  const entries = parseTxt('influence 影响，作用')
  assert.equal(entries[0].word, 'influence')
  assert.equal(entries[0].meaning, '影响，作用')
})

test('parseTxt 跳过无空白的脏行与纯标签行', () => {
  const entries = parseTxt('\n\n不合法行\n\nabandon 放弃\n')
  assert.equal(entries.length, 1)
  assert.equal(entries[0].word, 'abandon')
})

test('不是单词的行会被过滤（编号行、中文行）', () => {
  const rows = [
    ['单词', '释义'],
    ['1', '第一单元'],
    ['第一单元 词汇', '单元标题'],
    ['valid', '有效的'],
  ]
  const entries = parseSheetRows(rows)
  assert.equal(entries.length, 1)
  assert.equal(entries[0].word, 'valid')
})

test('词组要保留（上游词表里有大量 abandon oneself to 这类词条）', () => {
  const rows = [
    ['单词', '释义'],
    ['abandon oneself to', 'na. 悠意'],
    ['account for', 'na. 证明；由于'],
  ]
  const entries = parseSheetRows(rows)
  assert.equal(entries.length, 2)
  assert.equal(entries[1].word, 'account for')
})

test('dedupe 按小写去重，保留第一条', () => {
  const out = dedupe([
    { word: 'Abandon', meaning: '①' },
    { word: 'abandon', meaning: '②' },
  ])
  assert.equal(out.length, 1)
  assert.equal(out[0].meaning, '①')
})

test('oneLine 把多行释义压成一行用分号连', () => {
  assert.equal(oneLine('vt. 使旋转\nvi. 旋转'), 'vt. 使旋转；vi. 旋转')
})

/* splitSenses 是释义对齐的基础：只有把词性单独拆出来，
 * DOM 才能排成「词性一列 + 释义一列」。拆错的话，界面上就是左缘参差。*/
test('splitSenses 把每个词性拆成一条义项', () => {
  const senses = splitSenses('num. 第十四\nn. 第十四；十四分之一\nadj. 第十四的')
  assert.deepEqual(
    senses.map((s) => s.pos),
    ['num.', 'n.', 'adj.'],
  )
  assert.equal(senses[0].text, '第十四')
  assert.equal(senses[2].text, '第十四的')
})

test('splitSenses 对没有词性的行留空 pos（列宽才不跳）', () => {
  const senses = splitSenses('vt. 使旋转\n另起一行的说明')
  assert.equal(senses.length, 2)
  assert.equal(senses[1].pos, '')
  assert.equal(senses[1].text, '另起一行的说明')
})

test('splitSenses 不会把句首英文单词当词性', () => {
  // 超过 6 个字母的必然不是词性标记；`is` 这种两字母的也不算（必须带点）
  const senses = splitSenses('something went wrong')
  assert.equal(senses[0].pos, '')
  assert.equal(senses[0].text, 'something went wrong')
})

test('splitSenses 只有词性没有内容时整行按正文处理（不显示孤立「n.」）', () => {
  const senses = splitSenses('n.')
  assert.equal(senses.length, 1)
  assert.equal(senses[0].pos, '')
  assert.equal(senses[0].text, 'n.')
})

test('splitSenses 吞掉空行与 CRLF', () => {
  const senses = splitSenses('a. 一\r\n\r\n  \r\nb. 二')
  assert.equal(senses.length, 2)
  assert.deepEqual(
    senses.map((s) => s.pos),
    ['a.', 'b.'],
  )
})

test('splitSenses 对空释义返回空数组', () => {
  assert.deepEqual(splitSenses(''), [])
  assert.deepEqual(splitSenses(null), [])
  assert.deepEqual(splitSenses('   \n  '), [])
})

test('cleanText 吃掉不间断空格与多余空白', () => {
  assert.equal(cleanText('  a\u00a0\u00a0b  '), 'a b')
})

test('空输入不报错，返回空数组', () => {
  assert.deepEqual(parseSheetRows([]), [])
  assert.deepEqual(parseSheetRows(null), [])
  assert.deepEqual(parseTxt(''), [])
  assert.deepEqual(parseTxt(null), [])
})
