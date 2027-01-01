import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8')

const JS_DIR = join(ROOT, 'js')
const jsFiles = readdirSync(JS_DIR).filter((n) => n.endsWith('.js'))

/* 下面几条守的都是「本地看着正常、发版后 404」的毛病。
 * 它们都不会在开发时报错，只会在用户手机上白屏。 */

test('每个 import 的相对路径都真实存在（拼错就是 404 白屏）', () => {
  const broken = []
  for (const name of jsFiles) {
    const src = read(`js/${name}`)
    for (const match of src.matchAll(/from\s+'(\.[^']+)'/g)) {
      const target = resolve(JS_DIR, match[1])
      if (!existsSync(target)) broken.push(`js/${name} → ${match[1]}`)
    }
  }
  assert.deepEqual(broken, [], `找不到的模块：\n${broken.join('\n')}`)
})

test('index.html 引用的 css / js 都存在', () => {
  const html = read('index.html')
  const refs = [...html.matchAll(/(?:href|src)="([^"#]+)"/g)].map((m) => m[1])
  const missing = refs.filter(
    (ref) => !/^https?:\/\//.test(ref) && !ref.startsWith('data:') && !existsSync(join(ROOT, ref)),
  )
  assert.deepEqual(missing, [], `index.html 引用了不存在的文件：${missing.join(', ')}`)
})

test('index.html 包含 iOS 主屏图标声明（缺了图标会退化成截图）', () => {
  const html = read('index.html')
  assert.match(html, /rel="apple-touch-icon"/)
  assert.match(html, /rel="manifest"/)
})

test('四个底部 Tab 都有对应的 hash 路由', () => {
  const html = read('index.html')
  const paths = [...html.matchAll(/data-path="#\/([a-z]+)"/g)].map((m) => m[1])
  assert.deepEqual(paths, ['vault', 'read', 'today', 'saved'])
})

test('sw.js 的 SW_VERSION 与 package.json 一致', () => {
  const sw = read('sw.js')
  const version = JSON.parse(read('package.json')).version
  const found = /const SW_VERSION = '([^']+)'/.exec(sw)
  assert.ok(found, 'sw.js 里找不到 SW_VERSION')
  assert.equal(found[1], version, '改了版本号必须同步 sw.js，否则用户永远拿旧 JS')
})

test('js/version.js 的 APP_VERSION 与 package.json 一致', () => {
  // 这个文件是 scripts/stamp-version.mjs 生成的，供设置页显示「当前跑的是哪一版」。
  // 忘了重新生成时它会停在旧版本号 —— 而版本行存在的唯一意义就是准确，
  // 所以宁可让测试红，也不能让它静默漂移。
  const src = read('js/version.js')
  const version = JSON.parse(read('package.json')).version
  const found = /APP_VERSION = '([^']+)'/.exec(src)
  assert.ok(found, 'js/version.js 里找不到 APP_VERSION')
  assert.equal(found[1], version, '改了版本号要跑 npm run stamp')
})

test('设置页展示版本行，且不做成可选（排查旧缓存要用）', () => {
  const app = read('js/app.js')
  assert.match(app, /APP_VERSION/, 'app.js 没引用版本常量')
  assert.match(app, /ver-line/, '设置页缺少版本行')
  assert.match(app, /copy-version/, '版本信息要能一键复制')
})

test('sw.js 预缓存了全部 js / css（漏一个就是离线白屏）', () => {
  const sw = read('sw.js')
  const missing = []
  for (const dir of ['js', 'css']) {
    for (const name of readdirSync(join(ROOT, dir))) {
      const rel = `${dir}/${name}`
      if (!/\.[jc]ss?$/.test(name)) continue
      if (!sw.includes(`'${rel}'`)) missing.push(rel)
    }
  }
  assert.deepEqual(missing, [], `未预缓存：${missing.join(', ')}`)
})

test('App 入口不直接依赖全局 XLSX（要按需加载）', () => {
  // vendor 里那个 950KB 的库如果进了首屏，手机上会多等好几秒
  const app = read('js/app.js')
  assert.ok(!/from\s+'[^']*xlsx/i.test(app))
  const catalog = read('js/catalog.js')
  assert.match(catalog, /vendor\/xlsx\.full\.min\.js/)
})

test('HTML 视图里没有裸插用户文本（每处都要过 escapeHtml）', () => {
  // 只查会拼 HTML 的那几个文件；drill.js / plan.js / srs.js 输出的是纯文本，
  // 不能拉进来 —— 否则报出一堆「日志里拼了 err.name」这种假阳性。
  const HTML_FILES = ['app.js', 'vault.js', 'reader.js', 'review.js', 'today.js', 'ui.js']
  const FIELDS = /\.(word|meaning|example|phonetic|text|prompt|hint|template)\b/
  const SAFE = /escapeHtml|encodeURIComponent|sentenceHtml|tokenize/
  const risky = []

  for (const name of HTML_FILES) {
    const src = read(`js/${name}`)
    for (const match of src.matchAll(/\$\{([^{}]*)\}/g)) {
      const inner = match[1]
      if (!FIELDS.test(inner)) continue
      if (SAFE.test(inner)) continue
      // 带括号的是函数调用（如 store.findSaved(entry.word)），不输出文本，不算风险
      if (inner.includes('(')) continue
      const line = src.slice(0, match.index).split('\n').length
      risky.push(`js/${name}:${line} → \${${inner}}`)
    }
  }

  assert.deepEqual(risky, [], `这些地方直接输出了未转义的用户文本：\n${risky.join('\n')}`)
})

test('数据源目录与服务 worker 的路径不带前导斜杠（否则子目录部署会穿）', () => {
  for (const name of jsFiles) {
    const src = read(`js/${name}`)
    // 允许以 http 开头的绝对地址，但本地资源必须用相对路径
    assert.ok(
      !/fetch\('\//.test(src),
      `js/${name} 用了以 / 开头的 fetch，部署到子目录（GitHub Pages 项目页）会 404`,
    )
  }
})
