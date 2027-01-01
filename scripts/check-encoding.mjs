// check-encoding.mjs —— 编码守卫。
//
// 为什么需要它：本项目曾用 PowerShell 批量改文件，UTF-8 中文被按 GBK 读写，
// 整篇变乱码且无法回滚。那次事故的信息是**不可逆丢失**的，
// 所以宁可在提交前多跑一步。
//
// 四类问题，前三类阻断：
//   1. 非法 UTF-8 字节序列  → 文件已损坏
//   2. U+FFFD 替换字符      → 曾被错误解码，不可恢复
//   3. 疑似乱码（合法 UTF-8 但中文不是中文）→ 最隐蔽的一类
//   4. UTF-8 BOM            → 只提醒（某些 Windows 工具会自动加）

import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, dirname, relative, extname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

// 只扫文本类文件。图片/字体/表格是二进制，解码失败是正常的。
const TEXT_EXT = new Set([
  '.html', '.css', '.js', '.mjs', '.json', '.md', '.txt', '.yml', '.yaml',
  '.webmanifest', '.svg', '.gitattributes', '.gitignore', '.editorconfig',
])

// 正常中文里这几个高频字占 CJK 字符的比例通常在 8%~20%。
// GBK 误解码产生的乱码里几乎为 0%（实测那次事故只有 0.2%）。
const COMMON = new Set('的了是在我有和就不人都一这中大为上个国到说们为子和你地出道也时年得')
const CJK_RE = /[\u4e00-\u9fa5]/g
const MOJIBAKE_MIN_CJK = 40 // 少于这么多汉字不做判定，避免误伤短样本
const MOJIBAKE_RATIO = 0.03

/** 不扫的路径：vendor/ 是第三方压缩产物（xlsx.full.min.js 里本来就有 U+FFFD 这类字符）。
 * 它不是我们写的，也不应该被改 —— 报出来只会逼人去“修”引用的库。*/
function isIgnored(rel) {
  const posix = rel.replace(/\\/g, '/')
  return posix.startsWith('vendor/') || /\.min\.js$/.test(posix)
}

function listTrackedFiles() {
  try {
    const out = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' })
    return out
      .split('\0')
      .filter(Boolean)
      .filter((p) => TEXT_EXT.has(extname(p).toLowerCase()) || p.startsWith('.git'))
      .filter((p) => !isIgnored(p))
      .map((p) => join(ROOT, p))
      .filter((p) => {
        try {
          return statSync(p).isFile()
        } catch (err) {
          return false
        }
      })
  } catch (err) {
    // 不是 git 仓库（比如刚解压的包）：退回目录遍历
    const out = []
    const walk = (dir) => {
      for (const name of readdirSync(dir)) {
        if (name === 'node_modules' || name === '.git' || name === 'vendor') continue
        const full = join(dir, name)
        const st = statSync(full)
        if (st.isDirectory()) walk(full)
        else if (TEXT_EXT.has(extname(name).toLowerCase())) out.push(full)
      }
    }
    walk(ROOT)
    return out
  }
}

function checkFile(file) {
  const problems = []
  const buf = readFileSync(file)
  const name = relative(ROOT, file).replace(/\\/g, '/')

  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    problems.push({ level: 'warn', name, message: '带 UTF-8 BOM（项目约定不用 BOM）' })
  }

  let text
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(buf)
  } catch (err) {
    problems.push({ level: 'error', name, message: '非法 UTF-8 字节序列（文件已损坏）' })
    return problems
  }

  if (text.includes('\uFFFD')) {
    const line = text.slice(0, text.indexOf('\uFFFD')).split('\n').length
    problems.push({ level: 'error', name, message: `第 ${line} 行附近有 U+FFFD 替换字符（曾被错误解码）` })
    return problems
  }

  const cjk = text.match(CJK_RE)
  if (cjk && cjk.length >= MOJIBAKE_MIN_CJK) {
    const common = cjk.filter((ch) => COMMON.has(ch)).length
    const ratio = common / cjk.length
    if (ratio < MOJIBAKE_RATIO) {
      problems.push({
        level: 'error',
        name,
        message: `疑似乱码（${cjk.length} 个汉字里高频字仅占 ${(ratio * 100).toFixed(1)}%）`,
      })
    }
  }

  return problems
}

const files = listTrackedFiles()
const problems = files.flatMap(checkFile)
const errors = problems.filter((p) => p.level === 'error')
const warns = problems.filter((p) => p.level === 'warn')

for (const p of problems) {
  const mark = p.level === 'error' ? '✗' : '⚠'
  console.log(`${mark} ${p.name}：${p.message}`)
}

if (errors.length) {
  console.log(`\n✗ 编码检查未通过：${errors.length} 个文件有问题（共扫描 ${files.length} 个）`)
  process.exit(1)
}

console.log(
  `✓ 编码检查通过：${files.length} 个文件，${warns.length ? `${warns.length} 个提醒` : '无提醒'}`,
)
