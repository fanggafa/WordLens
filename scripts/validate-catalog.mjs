// validate-catalog.mjs —— 校验 data/catalog.json 与 data/path.json 的结构。
//
// 目录是生成的（npm run catalog），但不是「生成了就一定对」：
// 上游改目录、排序抖动、id 重复都不会报错，只会在 App 里表现为
// 「点一本词书打开的是另一本」—— 这种 bug 很难从 UI 上看出来。
// 所以结构在提交前必须机检。

import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const BOOK_EXT = new Set(['xlsx', 'xls', 'txt', 'csv'])

const errors = []
const fail = (msg) => errors.push(msg)

function readJson(rel) {
  const raw = readFileSync(join(ROOT, rel), 'utf8')
  try {
    return JSON.parse(raw)
  } catch (err) {
    fail(`${rel} 不是合法 JSON：${err.message}`)
    return null
  }
}

/* ---------------- catalog ---------------- */

const catalog = readJson('data/catalog.json')
if (catalog) {
  if (!catalog.source?.rawBase) fail('catalog.source.rawBase 缺失')
  const cats = catalog.categories
  if (!Array.isArray(cats) || !cats.length) {
    fail('catalog.categories 为空')
  } else {
    const catIds = new Set()
    const bookIds = new Set()
    let sum = 0

    cats.forEach((cat, i) => {
      if (!/^c\d{2}$/.test(cat.id)) fail(`分类 #${i + 1} 的 id 格式不对：${cat.id}`)
      if (catIds.has(cat.id)) fail(`分类 id 重复：${cat.id}`)
      catIds.add(cat.id)

      if (!cat.name) fail(`分类 ${cat.id} 没有 name`)
      if (!Array.isArray(cat.books) || !cat.books.length) {
        fail(`分类 ${cat.id} 没有词书`)
        return
      }
      if (cat.count !== cat.books.length) {
        fail(`分类 ${cat.id} 的 count=${cat.count} 与 books.length=${cat.books.length} 不一致`)
      }
      sum += cat.books.length

      cat.books.forEach((book, j) => {
        if (!/^c\d{2}-\d{3}$/.test(book.id)) fail(`词书 id 格式不对：${book.id}`)
        if (bookIds.has(book.id)) fail(`词书 id 重复：${book.id}`)
        bookIds.add(book.id)
        if (!book.file) fail(`词书 ${book.id} 没有 file`)
        if (!book.name) fail(`词书 ${book.id} 没有 name`)
        if (!BOOK_EXT.has(book.ext)) fail(`词书 ${book.id} 扩展名不支持：${book.ext}`)
        if (!book.file.startsWith(`${cat.dir}/`)) {
          fail(`词书 ${book.id} 的路径 ${book.file} 不在分类目录 ${cat.dir}/ 下`)
        }
        // 同一分类内 id 应连续：跳号说明生成时排序变了，容易与其他分支出冲突
        if (book.id !== `${cat.id}-${String(j + 1).padStart(3, '0')}`) {
          fail(`分类 ${cat.id} 第 ${j + 1} 本的 id 不连续：${book.id}`)
        }
      })
    })

    if (catalog.totalBooks !== sum) {
      fail(`totalBooks=${catalog.totalBooks} 与分类合计 ${sum} 不一致`)
    }
    if (catalog.totalBooks < 100) fail(`词书总数只有 ${catalog.totalBooks}，疑似生成不完整`)
  }
}

/* ---------------- path.json ---------------- */

const path = readJson('data/path.json')
if (path) {
  const stages = path.stages
  if (!Array.isArray(stages) || !stages.length) {
    fail('path.stages 为空')
  } else {
    const ids = new Set()
    stages.forEach((stage, i) => {
      if (!stage.id) fail(`阶段 #${i + 1} 没有 id`)
      if (ids.has(stage.id)) fail(`阶段 id 重复：${stage.id}`)
      ids.add(stage.id)
      if (!(stage.from >= 1)) fail(`阶段 ${stage.id} 的 from 必须 ≥ 1`)
      if (!(stage.to >= stage.from)) fail(`阶段 ${stage.id} 的 to 小于 from`)
      if (!(stage.wordsPerDay >= 1)) fail(`阶段 ${stage.id} 的 wordsPerDay 必须 ≥ 1`)
      if (i > 0 && stage.from <= stages[i - 1].to) {
        fail(`阶段 ${stage.id} 的 from=${stage.from} 与上一阶段 to=${stages[i - 1].to} 重叠`)
      }
    })
  }
}

if (errors.length) {
  for (const msg of errors) console.log(`✗ ${msg}`)
  console.log(`\n✗ 目录/路径校验失败：${errors.length} 个问题`)
  process.exit(1)
}

console.log(
  `✓ 目录校验通过：${catalog.categories.length} 个分类 / ${catalog.totalBooks} 本词书 / ${path.stages.length} 个阶段`,
)
