// make-icons.mjs —— 生成 PWA 图标（纯 Node，不引依赖）。
//
// 为什么不用设计稿：图标只是“能安装到桌面”的必要条件，
// 真正的品牌图应该后续用设计工具替掉。这里生成的是与玻璃主题同色系的底图，
// 保证不出现白底/黑底空图标。
//
// 用法：node scripts/make-icons.mjs

import { deflateSync } from 'node:zlib'
import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const OUT_DIR = join(ROOT, 'icons')

function crc32(buf) {
  let c
  const table = new Int32Array(256)
  for (let n = 0; n < 256; n++) {
    c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c
  }
  let crc = -1
  for (let i = 0; i < buf.length; i++) crc = (crc >>> 8) ^ table[(crc ^ buf[i]) & 0xff]
  return (crc ^ -1) >>> 0
}

function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length, 0)
  const typeBuf = Buffer.from(type, 'ascii')
  const body = Buffer.concat([typeBuf, data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body), 0)
  return Buffer.concat([len, body, crc])
}

/** 画一个圆角渐变方块 + 中心亮环的图标。
 * 手写 PNG 是因为这个仓库不装图形库：为一个 3 张图标引入 canvas 不划算。*/
function renderIcon(size) {
  const raw = Buffer.alloc(size * (size * 4 + 1))
  const cx = size / 2
  const cy = size / 2
  const ringOuter = size * 0.34
  const ringInner = size * 0.24
  const radius = size * 0.22 // 圆角半径

  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1)
    raw[rowStart] = 0 // filter: none
    for (let x = 0; x < size; x++) {
      const i = rowStart + 1 + x * 4

      // 圆角矩形遮罩（四角透明）
      const dx = Math.max(radius - x, x - (size - radius), 0)
      const dy = Math.max(radius - y, y - (size - radius), 0)
      const cornerDist = Math.sqrt(dx * dx + dy * dy)
      if (cornerDist > radius) {
        raw[i] = 0
        raw[i + 1] = 0
        raw[i + 2] = 0
        raw[i + 3] = 0
        continue
      }

      // 底：从左上紫到右下青的对角渐变（与 glass.css 的 --c-accent / --bg-c 同色系）
      const t = (x / size + y / size) / 2
      let r = Math.round(90 + (56 - 90) * t)
      let g = Math.round(79 + (246 - 79) * t)
      let b = Math.round(243 + (240 - 243) * t)

      // 中心亮环：白环表示“词镜”的镜
      const dist = Math.sqrt((x - cx) ** 2 + (y - cy) ** 2)
      if (dist <= ringOuter && dist >= ringInner) {
        const edge = Math.min(ringOuter - dist, dist - ringInner)
        const alpha = Math.min(1, edge / (size * 0.012))
        r = Math.round(r + (255 - r) * alpha)
        g = Math.round(g + (255 - g) * alpha)
        b = Math.round(b + (255 - b) * alpha)
      }

      raw[i] = r
      raw[i + 1] = g
      raw[i + 2] = b
      raw[i + 3] = 255
    }
  }

  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // color type: RGBA
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

mkdirSync(OUT_DIR, { recursive: true })
const targets = [
  { file: 'icon-192.png', size: 192 },
  { file: 'icon-512.png', size: 512 },
  { file: 'apple-touch-icon.png', size: 180 },
]

for (const { file, size } of targets) {
  const png = renderIcon(size)
  writeFileSync(join(OUT_DIR, file), png)
  console.log(`✓ icons/${file} (${size}×${size}, ${png.length} B)`)
}
