// serve.mjs —— 零依赖静态服务器（本地预览用）。
//
// 为什么不用 python -m http.server 写进 npm 脚本：
// 这个仓库的 README 要能在 Windows / macOS / Linux 上照着跑，
// 而 Windows 上 `python` 命令经常不存在（只有 py 启动器）。
// 用 Node 写一份就没有环境差异。
//
// 注意：Service Worker 与 getUserMedia 都需要「安全上下文」。
// localhost / 127.0.0.1 算安全，局域网 IP（http://192.168.x.x）不算 ——
// 用手机试跟读必须用 HTTPS（GitHub Pages 或隧道），这一点写在 README 里。

import { createServer } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'
import { dirname, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
// 默认端口不取 5273：那台机器上已经有另一个项目占着它（同一个开发者常并行开几个前端），
// 撞端口时报的是 EADDRINUSE，看起来像「服务器坏了」。5387 目前没有冲突；
// 换机 / 换端口请用 PORT=xxxx npm run dev，不要改这个默认值。
const PORT = Number(process.env.PORT || 5387)
const HOST = process.env.HOST || '127.0.0.1'

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.mp3': 'audio/mpeg',
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`)
    let pathname = decodeURIComponent(url.pathname)
    if (pathname.endsWith('/')) pathname += 'index.html'

    // 路径穿越防护：normalize 后必须仍在 ROOT 下
    const target = normalize(join(ROOT, pathname))
    if (!target.startsWith(ROOT + sep) && target !== ROOT) {
      res.writeHead(403).end('Forbidden')
      return
    }

    let filePath = target
    const info = await stat(filePath).catch(() => null)
    if (!info || info.isDirectory()) {
      // hash 路由的兑底：子路径一律回 index.html
      filePath = join(ROOT, 'index.html')
    }

    const body = await readFile(filePath)
    const type = MIME[extname(filePath).toLowerCase()] || 'application/octet-stream'
    res.writeHead(200, {
      'content-type': type,
      // 本地预览绝不能缓存资源：改了 js 刷新还是旧的会让人怀疑自己没保存
      'cache-control': 'no-store',
    })
    res.end(body)
  } catch (err) {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('Not found')
  }
})

server.listen(PORT, HOST, () => {
  console.log(`词镜本地预览：http://${HOST}:${PORT}`)
  console.log('提示：跟读录音需要 HTTPS；局域网 IP 上用 http 会被浏览器拒绝麦克风。')
})
