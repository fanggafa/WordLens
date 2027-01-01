// stamp-version.mjs —— 把版本 / commit sha / 构建时间写成一份前端可读的常量。
//
// 为什么需要它：
// 本项目没有构建步骤，浏览器拿不到 package.json 里的 version，
// 也拿不到 git 信息。而「我的页 / 设置页显示当前版本」是排查问题的第一条线索 ——
// 用户说「改了没生效」时，先要能确认手机上跑的是哪一版。
//
// 参考的做法（另一个项目）是构建期注入 define；这里没有构建，
// 所以退化成「生成一个 js 模块并提交」：
//   - 本地 / CI 都能用，不需要额外工具；
//   - tests/structure.test.js 会比对它的 APP_VERSION 与 package.json，
//     忘了重新生成就直接红，不会静默漂移。
//
// 用法：
//   npm run stamp            # 升完版本号后跑一次
//   node scripts/stamp-version.mjs --check   # 只检查是否一致，不写文件

import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const PKG = join(ROOT, 'package.json')
const OUT = join(ROOT, 'js', 'version.js')

const checkOnly = process.argv.includes('--check')

const pkg = JSON.parse(readFileSync(PKG, 'utf8'))

/** 取短 sha。拿不到就是 'dev' —— 比如打包后的压缩包里没有 .git。
 * 刻意不用 git describe：CI 是 fetch-depth: 1 的浅克隆，没有 tag 历史。*/
function shortSha() {
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
  } catch (err) {
    return 'dev'
  }
}

const sha = shortSha()
// 用 UTC 的 ISO 串，前端按本地时区格式化。
// SOURCE_DATE_EPOCH 是「可复现构建」的通用变量，CI 想固定时间时可以设它。
const epoch = Number(process.env.SOURCE_DATE_EPOCH)
const builtAt = epoch
  ? new Date(epoch * 1000).toISOString()
  : new Date().toISOString()

const body = `// 由 scripts/stamp-version.mjs 生成 —— 不要手改。
//
// 改了 package.json 的 version 之后要跑一次 npm run stamp，
// 否则 tests/structure.test.js 会因为两者不一致而红。
export const APP_VERSION = '${pkg.version}'
export const APP_SHA = '${sha}'
export const APP_BUILT_AT = '${builtAt}'
`

if (checkOnly) {
  let current = ''
  try {
    current = readFileSync(OUT, 'utf8')
  } catch (err) {
    console.error('✗ js/version.js 不存在，跑 npm run stamp')
    process.exit(1)
  }
  const found = /APP_VERSION = '([^']+)'/.exec(current)
  if (!found || found[1] !== pkg.version) {
    console.error(
      `✗ js/version.js 是 ${found?.[1] ?? '?'}，package.json 是 ${pkg.version} —— 跑 npm run stamp`,
    )
    process.exit(1)
  }
  console.log(`✓ 版本戳一致：v${pkg.version}`)
  process.exit(0)
}

writeFileSync(OUT, body, 'utf8')
console.log(`✓ js/version.js：v${pkg.version} · ${sha} · ${builtAt}`)
