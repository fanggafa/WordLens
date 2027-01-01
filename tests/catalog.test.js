import { test } from 'node:test'
import assert from 'node:assert/strict'

import {
  PAGE_SIZE,
  getBook,
  getCategory,
  paginate,
  pickRandom,
  rawUrl,
  searchBooks,
  searchEntries,
} from '../js/catalog.js'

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

/* 分页是「几千行不分页」那个问题的修法，逻辑必须钉死：
 * 页码越界、总数为 0、恰好整除，三种边界都得对，
 * 否则界面上会出现「没有匹配」但其实有数据。 */

const makeList = (n) => Array.from({ length: n }, (_, i) => ({ word: `w${i + 1}` }))

test('paginate 第一页返回前 50 条，边界与计数正确', () => {
  const view = paginate(makeList(120), 1)
  assert.equal(view.items.length, PAGE_SIZE)
  assert.equal(view.page, 1)
  assert.equal(view.pageCount, 3)
  assert.equal(view.total, 120)
  assert.equal(view.start, 0)
  assert.equal(view.end, 50)
  assert.equal(view.hasPrev, false)
  assert.equal(view.hasNext, true)
  assert.equal(view.items[0].word, 'w1')
})

test('paginate 末页只返回剩余条数', () => {
  const view = paginate(makeList(120), 3)
  assert.equal(view.items.length, 20)
  assert.equal(view.start, 100)
  assert.equal(view.end, 120)
  assert.equal(view.hasPrev, true)
  assert.equal(view.hasNext, false)
  assert.equal(view.items[0].word, 'w101')
})

test('paginate 把越界页码夹回合法范围（不回空列表）', () => {
  // 筛选后结果变少时页码会越界，不夹紧就会显示「没有匹配」
  assert.equal(paginate(makeList(120), 99).page, 3)
  assert.equal(paginate(makeList(120), 99).items.length, 20)
  assert.equal(paginate(makeList(120), 0).page, 1)
  assert.equal(paginate(makeList(120), -5).page, 1)
  assert.equal(paginate(makeList(120), 'abc').page, 1)
})

test('paginate 对空列表返回 1 页而不是 0 页（避免「1 / 0」）', () => {
  const view = paginate([], 3)
  assert.equal(view.items.length, 0)
  assert.equal(view.page, 1)
  assert.equal(view.pageCount, 1)
  assert.equal(view.total, 0)
  assert.equal(view.hasPrev, false)
  assert.equal(view.hasNext, false)
})

test('paginate 恰好整除时不多出一个空页', () => {
  const view = paginate(makeList(100), 2)
  assert.equal(view.pageCount, 2)
  assert.equal(view.items.length, 50)
  assert.equal(view.hasNext, false)
})

test('paginate 支持自定义 pageSize，且非法值回落到默认', () => {
  assert.equal(paginate(makeList(10), 1, 5).items.length, 5)
  assert.equal(paginate(makeList(10), 1, 5).pageCount, 2)
  // 0 / 负数 / NaN 不能让 size 变成 0 或 Infinity
  assert.equal(paginate(makeList(10), 1, 0).items.length, Math.min(10, PAGE_SIZE))
  assert.equal(paginate(makeList(10), 1, -3).items.length, Math.min(10, PAGE_SIZE))
  assert.equal(paginate(makeList(10), 1, 'x').items.length, Math.min(10, PAGE_SIZE))
})

test('paginate 不改原数组', () => {
  const list = makeList(10)
  const snapshot = list.map((e) => e.word).join(',')
  paginate(list, 2, 3)
  assert.equal(list.map((e) => e.word).join(','), snapshot)
})

test('paginate 对非数组输入不崩（视图层可能传 undefined）', () => {
  assert.equal(paginate(null).items.length, 0)
  assert.equal(paginate(undefined).page, 1)
})
