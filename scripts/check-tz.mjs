// check-tz.mjs —— 在多个时区下各跑一遍测试。
//
// 为什么需要它（2027-01 真实事故）：
// GitHub Actions 的 runner 是 **UTC**，而开发机通常在北京（+08:00）。
// tests/plan.test.js 里写了一句
//
//   dayKey(new Date('2027-01-01T07:30:00+08:00')) === '2027-01-01'
//
// 它在北京成立（就是本地 1 月 1 日 07:30），在 UTC 下那个时刻是
// 2026-12-31T23:30，于是返回 '2026-12-31' —— 本地 104 个用例全绿，
// CI 的「单元测试」连红四次，而报错看起来像「dayKey 实现写坏了」。
//
// 单跑一个时区永远发现不了这类问题，因为开发机和 runner 恰好在不同时区。
// 三个时区覆盖「东八 / UTC / 西八」，一天的头部、中部、尾部都盖住了。

import { spawnSync } from 'node:child_process'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const ZONES = ['UTC', 'Asia/Shanghai', 'America/Los_Angeles']

const failed = []

for (const tz of ZONES) {
  // 用 process.execPath 而不是 'node'：确保跑的就是当前这个版本，
  // 不依赖 PATH 里恰好是哪一个 node。
  const result = spawnSync(process.execPath, ['--test'], {
    cwd: ROOT,
    env: { ...process.env, TZ: tz },
    encoding: 'utf8',
  })

  const out = `${result.stdout || ''}${result.stderr || ''}`
  const pass = /pass (\d+)/.exec(out)
  const fail = /fail (\d+)/.exec(out)
  const summary = `pass ${pass?.[1] ?? '?'} / fail ${fail?.[1] ?? '?'}`

  if (result.status === 0) {
    console.log(`✓ TZ=${tz}  ${summary}`)
  } else {
    console.log(`✗ TZ=${tz}  ${summary}`)
    // 只把失败的用例段贴出来，不然三份完整输出很难扫
    const lines = out.split(/\r?\n/)
    const start = lines.findIndex((line) => line.includes('failing tests:'))
    console.log(lines.slice(start >= 0 ? start : 0, start >= 0 ? start + 24 : 24).join('\n'))
    failed.push(tz)
  }
}

if (failed.length) {
  console.log(`\n✗ 多时区测试失败：${failed.join(', ')}`)
  console.log('  常见原因：测试里写了带时区偏移的绝对时刻（如 +08:00），')
  console.log('  而它断言的是「本地日期」。改用 new Date(y, m-1, d, h, min) 造日期。')
  process.exit(1)
}

console.log(`✓ 多时区测试通过：${ZONES.length} 个时区`)
