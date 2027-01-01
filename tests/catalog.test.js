import { test } from 'node:test'
import assert from 'node:assert/strict'

import { getBook, getCategory, pickRandom, rawUrl, searchBooks, searchEntries } from '../js/catalog.js'

const CATALOG = {
  source: { rawBase: 'https://raw.example/base/' },
  totalBooks: 3,
  categories: [
    {
      id: 'c05',
      name: '四级',
      dir: '3.四级',
      count: 2,
      books: [
        { id: 'c05-001', name: '四级高频词汇2000', file: '3.四级/四级高频词汇2000.xlsx', ext: 'xlsx', size: 100 },
        { id: 'c05-002', name: '四级词汇闪过', file: '3.四级/四级词汇闪过.xlsx', ext: 'xlsx', size: 200 },
      ],
    },
    {
      id: 'c12',
      name: '雅思',
      dir: '7.雅思',
      count: 1,
      books: [
        { id: 'c12-001', name: '7天搞定雅思高频核心词', file: '7.雅思/7天搞定雅思高频核心词.xlsx', ext: 'xlsx', size: 50 },
      ],
    },
  ],
}

test('getCategory / getBook 按 id 取', () => {
  assert.equal(getCategory(CATALOG, 'c05').name, '四级')
  assert.equal(getCategory(CATALOG, 'nope'), null)
  const found = getBook(CATALOG, 'c05', 'c05-002')
  assert.equal(found.book.name, '四级词汇闪过')
  assert.equal(found.category.id, 'c05')
})

test('getBook 在分类存在但词书不存在时返回 null（不能拿错书）', () => {
  assert.equal(getBook(CATALOG, 'c05', 'c12-001'), null)
})

test('rawUrl 逐段编码中文与空格（抛 URI 错误的真原因）', () => {
  const url = rawUrl(CATALOG, '3.四级/我的 词书.xlsx')
  assert.equal(url, 'https://raw.example/base/3.%E5%9B%9B%E7%BA%A7/%E6%88%91%E7%9A%84%20%E8%AF%8D%E4%B9%A6.xlsx')
  // 不能把斜杠一起编码掉，否则 raw 上找不到路径
  assert.equal(url.split('/').length, 6)
})

test('rawUrl 缺 source 时回退到默认 raw 地址', () => {
  const url = rawUrl({}, 'a/b.xlsx')
  assert.match(url, /^https:\/\/raw\.githubusercontent\.com\/lilinji\/English\/main\/a\/b\.xlsx$/)
})

test('searchBooks 同时匹配词书名与分类名', () => {
  assert.equal(searchBooks(CATALOG, '闪过').length, 1)
  assert.equal(searchBooks(CATALOG, '雅思').length, 1)
  // 「四级」既是分类名也出现在两本书名里，去重后应为 3 条（两条书名 + 分类内另一条）
  assert.equal(searchBooks(CATALOG, '四级').length, 2)
})

test('searchBooks 空查询返回全部（目录页默认展示用）', () => {
  assert.equal(searchBooks(CATALOG, '').length, 3)
  assert.equal(searchBooks(CATALOG, '   ').length, 3)
})

test('searchEntries 只按英文单词匹配（不搜释义）', () => {
  const entries = [
    { word: 'abandon', meaning: '放弃' },
    { word: 'ability', meaning: '能力' },
  ]
  assert.equal(searchEntries(entries, 'aban').length, 1)
  assert.equal(searchEntries(entries, '放弃').length, 0)
})

test('searchEntries 空查询返回空（不返回全库）', () => {
  assert.deepEqual(searchEntries([{ word: 'a' }], ''), [])
})

test('searchEntries 遵守 limit（词书里几千条，不能一次全渲染）', () => {
  const entries = Array.from({ length: 500 }, (_, i) => ({ word: `word${i}` }))
  assert.equal(searchEntries(entries, 'word', 10).length, 10)
})

test('pickRandom 取指定数量且不重复', () => {
  const entries = Array.from({ length: 20 }, (_, i) => ({ word: `w${i}` }))
  const picked = pickRandom(entries, 5)
  assert.equal(picked.length, 5)
  assert.equal(new Set(picked.map((p) => p.word)).size, 5)
})

test('pickRandom 不改原数组', () => {
  const entries = [{ word: 'a' }, { word: 'b' }]
  const snapshot = entries.map((e) => e.word).join(',')
  pickRandom(entries, 2)
  assert.equal(entries.map((e) => e.word).join(','), snapshot)
})

test('pickRandom 数量超过总数时全给', () => {
  assert.equal(pickRandom([{ word: 'a' }], 10).length, 1)
})
