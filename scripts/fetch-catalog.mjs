#!/usr/bin/env node
// 生成 data/catalog.json：从 lilinji/English 拿到「分类 → 词书」文件清单。
//
// 为什么要有这个脚本：
// 词库有 960+ 本词书，全部打包进仓库会撑爆体积（PRD §3.1 明确不打包）；
// 但浏览器又不能列目录（GitHub raw 只支持按已知路径取文件）。
// 所以中间必须有一份「只有路径与体积」的目录表 —— 它不含任何词条内容，
// 体积约 100KB，可以安全地进仓库。
//
// 为什么不用 GitHub REST：
// /git/trees?recursive=1 是未认证 60 次/小时，开发时很容易撞 403。
// ungh.cc 提供同样的一份扁平文件清单且不限速，失败时再回退到 GitHub REST。
//
// 用法：
//   npm run catalog                 # 从网络重新拉一份
//   node scripts/fetch-catalog.mjs --from-json .files.json   # 用本地已缓存的全量清单

import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = join(ROOT, 'data', 'catalog.json')

const REPO = 'lilinji/English'
const BRANCH = 'main'
const RAW_BASE = `https://raw.githubusercontent.com/${REPO}/${BRANCH}/`

// 词书扩展名。docx/pdf/png 是讲义与海报，不是词表，不进目录。
const BOOK_EXT = new Set(['xlsx', 'xls', 'txt', 'csv'])

// 分类顺序跟前置数字一致：先按学段/考试，9.x 兜底。
// 显式写死而不是用 sort，是因为「2.中考」和「2.高考」的字典序反直觉，
// 而目录顺序直接决定 App 里 Tab 的顺序。
const CATEGORY_ORDER = [
  '1.全国各大教材版本中小学同步',
  '2.中考',
  '2.高考',
  '3.大学英语',
  '3.四级',
  '3.专四',
  '4.六级',
  '4.专八',
  '5.考研',
  '6.研究生',
  '6.考博',
  '7.雅思',
  '7.托福',
  '8.商务英语',
  '8.国际英语',
  '8.新世纪英专',
  '8.新概念英语',
  '9.扇贝英语（IT）',
  '9.其他（更多）',
]

function extOf(path) {
  const i = path.lastIndexOf('.')
  return i < 0 ? '' : path.slice(i + 1).toLowerCase()
}

function stripNumberPrefix(name) {
  // '3.四级' → '四级'；'1.全国各大教材版本中小学同步' → '全国各大教材版本中小学同步'
  return name.replace(/^\d+\./, '')
}

/** 稳定、可寻址的词书 id：不含中文，只由下标构成，改文件名也不影响配色。 */
function bookId(catId, index) {
  return `${catId}-${String(index + 1).padStart(3, '0')}`
}

function catId(index) {
  // 用下标而不是目录名：'2.中考' 与 '2.高考' 去掉数字后没有 ASCII 可区分，
  // 汉字转拼音又得引一个依赖。下标 + 固定顺序数组就够了 ——
  // 顺序变了就代表分类改版，id 跟着变是合理的。
  return `c${String(index + 1).padStart(2, '0')}`
}

async function loadFileList(fromJson) {
  if (fromJson) {
    // 去掉 BOM：PowerShell 的 Set-Content -Encoding utf8 会写 BOM，
    // 而 JSON.parse 不认它（报 Unexpected token '\uFEFF'）
    const raw = JSON.parse((await readFile(fromJson, 'utf8')).replace(/^\uFEFF/, ''))
    return { files: raw.files, sha: raw.meta?.sha ?? null }
  }

  // ① ungh.cc：扁平全量清单，不限速
  try {
    const res = await fetch(`https://ungh.cc/repos/${REPO}/files/${BRANCH}`)
    if (res.ok) {
      const json = await res.json()
      if (Array.isArray(json.files) && json.files.length) {
        return { files: json.files, sha: json.meta?.sha ?? null }
      }
    }
    console.warn(`ungh.cc 返回 ${res.status}，改用 GitHub REST`)
  } catch (err) {
    console.warn(`ungh.cc 失败：${err.message}，改用 GitHub REST`)
  }

  // ② GitHub REST（未认证 60 次/小时，能用但有配额）
  const headers = { 'user-agent': 'wordlens-build' }
  if (process.env.GITHUB_TOKEN) headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`
  const res = await fetch(`https://api.github.com/repos/${REPO}/git/trees/${BRANCH}?recursive=1`, { headers })
  if (!res.ok) {
    throw new Error(`GitHub REST 返回 ${res.status}（配额用尽时可设 GITHUB_TOKEN）`)
  }
  const json = await res.json()
  return { files: json.tree.filter((n) => n.type === 'blob'), sha: json.sha ?? null }
}

async function main() {
  const fromJsonIdx = process.argv.indexOf('--from-json')
  const fromJson = fromJsonIdx > 0 ? process.argv[fromJsonIdx + 1] : null
  const { files, sha } = await loadFileList(fromJson)

  const byDir = new Map()
  for (const f of files) {
    const path = f.path
    if (!path.includes('/')) continue
    const ext = extOf(path)
    if (!BOOK_EXT.has(ext)) continue
    const top = path.split('/')[0]
    const rest = path.slice(top.length + 1)
    // 跳过隐藏目录与幻灯片素材
    if (top.startsWith('.')) continue
    if (!byDir.has(top)) byDir.set(top, [])
    byDir.get(top).push({ path, name: rest, ext, size: f.size ?? null })
  }

  const known = new Set(CATEGORY_ORDER)
  const extra = [...byDir.keys()].filter((d) => !known.has(d)).sort()
  const dirs = [...CATEGORY_ORDER.filter((d) => byDir.has(d)), ...extra]

  const categories = dirs.map((dir, i) => {
    const id = catId(i)
    const books = byDir
      .get(dir)
      .sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN', { numeric: true }))
      .map((b, j) => ({
        id: bookId(id, j),
        name: b.name.replace(/\.(xlsx|xls|txt|csv)$/i, ''),
        file: b.path,
        ext: b.ext,
        size: b.size,
      }))
    return { id, name: stripNumberPrefix(dir), dir, count: books.length, books }
  })

  const total = categories.reduce((n, c) => n + c.count, 0)
  const catalog = {
    source: { repo: REPO, branch: BRANCH, sha, rawBase: RAW_BASE },
    totalBooks: total,
    categories,
  }

  await mkdir(dirname(OUT), { recursive: true })
  await writeFile(OUT, JSON.stringify(catalog, null, 1) + '\n', 'utf8')
  console.log(`✓ ${categories.length} 个分类 / ${total} 本词书 → data/catalog.json`)
}

main().catch((err) => {
  console.error('✗ 生成目录失败：' + err.message)
  process.exit(1)
})
