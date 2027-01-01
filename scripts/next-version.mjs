// next-version.mjs —— 推算 / 写入下一个版本号。规则见 docs/versioning.md。
//
// 设计要点（都是为了「一条提交带完改动 + 版本号」）：
// 1. 输出的是**绝对值**（从基线版本开始算到哪个版本），不是「在当前文件上加一级」。
//    这样 --write 之后反复跑结果恒定，不会又升一级。
// 2. 基线 = 最近一条改过 package.json 版本号的提交。
// 3. 待分类集合 = 基线之后、非 merge 的提交；若为空但工作区有改动，
//    用 --type 显式指定。两者都为空 = 已发布，直接退出。
// 4. merge commit 必须过滤：`Merge pull request #N` 是发布产物、不是改动。
//
// 用法：
//   npm run next-version
//   npm run next-version -- --write
//   npm run next-version -- --write --type feat

import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const PKG = join(ROOT, 'package.json')

const VALID_TYPES = new Set(['feat', 'fix', 'docs', 'chore', 'refactor', 'style', 'perf', 'test', 'content'])

function git(args) {
  // stderr 一律丢棓：findBaseline 会对根提交跑 `git show <sha>^:package.json`，
  // 而根提交没有父提交，git 会往 stderr 写一行 `fatal: invalid object name`。
  // 那是预期内的探测失败（已经被 try/catch 处理），漏出来只会让人以为脚本坏了。
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
}

function arg(name) {
  const i = process.argv.indexOf(name)
  return i > 0 ? process.argv[i + 1] : null
}

const hasFlag = (name) => process.argv.includes(name)

function parseSemver(version) {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(version).trim())
  if (!m) throw new Error(`版本号不是 MAJOR.MINOR.PATCH：${version}`)
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]) }
}

function bump(version, type) {
  const { major, minor, patch } = parseSemver(version)
  if (type === 'major') return `${major + 1}.0.0`
  if (type === 'feat') return `${major}.${minor + 1}.0`
  return `${major}.${minor}.${patch + 1}`
}

/** 从提交标题 + 正文推断类型。多位命中时取最高位。 */
function typeOf(subject, body) {
  if (/BREAKING CHANGE:/.test(body)) return 'major'
  const m = /^([a-z]+)(\([^)]*\))?(!)?:/.exec(subject)
  if (!m) return 'patch'
  if (m[3]) return 'major'
  return VALID_TYPES.has(m[1]) && m[1] === 'feat' ? 'feat' : 'patch'
}

function rank(type) {
  return type === 'major' ? 3 : type === 'feat' ? 2 : 1
}

/** 找基线：最近一条真的改过 version 字段的提交 */
function findBaseline() {
  let shas = []
  try {
    shas = git(['log', '--no-merges', '--format=%H', '--', 'package.json']).split('\n').filter(Boolean)
  } catch (err) {
    return null
  }
  for (const sha of shas) {
    let current = null
    let parent = null
    try {
      current = JSON.parse(git(['show', `${sha}:package.json`])).version
    } catch (err) {
      continue
    }
    try {
      parent = JSON.parse(git(['show', `${sha}^:package.json`])).version
    } catch (err) {
      parent = null
    }
    if (parent == null || parent !== current) return { sha, version: current }
  }
  return null
}

function isDirty() {
  try {
    return Boolean(git(['status', '--porcelain']))
  } catch (err) {
    return false
  }
}

function main() {
  const pkg = JSON.parse(readFileSync(PKG, 'utf8'))
  const explicitType = arg('--type')
  if (explicitType && !VALID_TYPES.has(explicitType)) {
    console.error(`✗ --type 只能是：${[...VALID_TYPES].join(' / ')}`)
    process.exit(1)
  }

  const baseline = findBaseline()
  const baseVersion = baseline?.version || pkg.version

  let pending = []
  if (baseline) {
    try {
      const raw = git(['log', '--no-merges', '--format=%s%x00%b%x01', `${baseline.sha}..HEAD`])
      pending = raw
        .split('\x01')
        .map((chunk) => chunk.trim())
        .filter(Boolean)
        .map((chunk) => {
          const [subject, ...rest] = chunk.split('\x00')
          return { subject: subject.trim(), body: rest.join('\x00').trim() }
        })
    } catch (err) {
      pending = []
    }
  }

  const types = pending.map((c) => typeOf(c.subject, c.body))
  let reason = ''

  if (types.length) {
    reason = `按 ${types.length} 个提交判定：${types.join(' / ')}`
  } else if (explicitType && isDirty()) {
    types.push(explicitType === 'feat' ? 'feat' : 'patch')
    reason = `工作区有改动，按 --type ${explicitType} 判定`
  } else {
    console.log(`已经是最新：v${pkg.version}（基线 v${baseVersion} 之后没有待发布的提交）`)
    return
  }

  const top = types.reduce((best, t) => (rank(t) > rank(best) ? t : best), 'patch')
  const next = bump(baseVersion, top)

  if (next === pkg.version) {
    console.log(`已经是最新：v${pkg.version}（基数 v${baseVersion}，${reason}）`)
    return
  }

  if (hasFlag('--write')) {
    pkg.version = next
    writeFileSync(PKG, JSON.stringify(pkg, null, 2) + '\n', 'utf8')
    console.log(`✓ 已写入 v${next}（基数 v${baseVersion}，${reason}）`)
    console.log('  别忘了同步 sw.js 的 SW_VERSION（npm run check:sw 会校验）')
  } else {
    console.log(`v${pkg.version} → v${next}（基数 v${baseVersion}，${reason}）`)
    console.log('  加 --write 才会写回 package.json')
  }
}

main()
