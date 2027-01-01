// check-sw.mjs —— Service Worker 守卫。
//
// 它防的是三个具体事故（都是「本地看着正常、发版后才露」的）：
// 1. 新增了一个 js 文件但忘了加进 SHELL → 离线打开时报模块 404，整页白屏。
//    SW 不会因为少一个文件而报错，所以必须在这里比对。
// 2. SW_VERSION 没跟上 package.json → 缓存名不变，用户永远拿旧 JS。
// 3. SHELL 里写了不存在的文件 → 预缓存一条失败（已被 catch 吞掉），同样无声息。

import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { join, dirname, extname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

const errors = []
const fail = (msg) => errors.push(msg)

const sw = readFileSync(join(ROOT, 'sw.js'), 'utf8')
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))

/* 1. 版本号一致 */
const versionMatch = /const SW_VERSION = '([^']+)'/.exec(sw)
if (!versionMatch) {
  fail("sw.js 里找不到 const SW_VERSION = '...'" )
} else if (versionMatch[1] !== pkg.version) {
  fail(`sw.js 的 SW_VERSION=${versionMatch[1]} 与 package.json 的 ${pkg.version} 不一致`)
}

/* 2. SHELL 清单里列的文件必须真实存在 */
const shellBlock = /const SHELL = \[([\s\S]*?)\]/.exec(sw)
if (!shellBlock) {
  fail('sw.js 里找不到 SHELL 数组')
} else {
  const listed = [...shellBlock[1].matchAll(/'([^']+)'/g)].map((m) => m[1])
  for (const rel of listed) {
    const target = rel === './' ? 'index.html' : rel
    if (!existsSync(join(ROOT, target))) fail(`SHELL 里列了不存在的文件：${rel}`)
  }

  /* 3. 磁盘上的 js / css 必须全部被预缓存 */
  const need = []
  for (const dir of ['js', 'css']) {
    for (const name of readdirSync(join(ROOT, dir))) {
      if (extname(name) === '.js' || extname(name) === '.css') need.push(`${dir}/${name}`)
    }
  }
  for (const rel of need) {
    if (!listed.includes(rel)) {
      fail(`${rel} 没在 sw.js 的 SHELL 里 —— 离线时这个文件会 404`)
    }
  }
}

/* 4. 数据文件也要在清单里（不在就会「离线能打开但列表空白/今日空白」）*/
for (const rel of ['data/catalog.json', 'data/path.json']) {
  if (!sw.includes(`'${rel}'`)) fail(`sw.js 没预缓存 ${rel}`)
}

if (errors.length) {
  for (const msg of errors) console.log(`✗ ${msg}`)
  console.log(`\n✗ Service Worker 校验失败：${errors.length} 个问题`)
  process.exit(1)
}

console.log(`✓ Service Worker 校验通过：v${pkg.version}，外壳清单与目录一致`)
