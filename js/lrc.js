// lrc.js —— LRC 解析。纯函数，可在 Node 里测。
//
// 为什么不引库：LRC 只比「正则抽时间戳」复杂一点点，
// 而真实 LRC 里处处是脏数据（多时间戳、空行、只有标签没有正文），
// 自己写反而能按实际遇到的情况处理。

const TIME_RE = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g

/** 时间标签；返回秒。
 * 毫秒位位数不定：.5 / .50 / .500 都见过，按实际位数缩放。*/
export function toSeconds(min, sec, frac) {
  const m = Number(min) || 0
  const s = Number(sec) || 0
  let ms = 0
  if (frac != null && frac !== '') {
    const digits = String(frac)
    ms = Number(digits) / Math.pow(10, digits.length)
  }
  return m * 60 + s + ms
}

/** 解析 LRC 文本，返回 [{ time, text }]（按时间升序）。
 * 同一行带多个时间戳（重复句）会展开成多条 —— 课文朗读里很常见。*/
export function parseLrc(source) {
  if (!source) return []
  const out = []
  for (const rawLine of String(source).split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) continue
    TIME_RE.lastIndex = 0
    const stamps = []
    let match
    let lastEnd = 0
    while ((match = TIME_RE.exec(line)) !== null) {
      stamps.push(toSeconds(match[1], match[2], match[3]))
      lastEnd = TIME_RE.lastIndex
    }
    if (!stamps.length) continue
    const text = line.slice(lastEnd).trim()
    // 只有时间标签、没有正文的行（有些 LRC 用它标间奏）直接丢掉，
    // 否则列表里会出现一堆空白行。
    if (!text) continue
    for (const time of stamps) out.push({ time, text })
  }
  return out.sort((a, b) => a.time - b.time)
}

/** 传入当前播放秒数，返回正在读的那一句的下标；没有则 -1。*/
export function indexAt(sentences, seconds) {
  if (!Array.isArray(sentences) || !sentences.length) return -1
  let lo = 0
  let hi = sentences.length - 1
  let found = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (sentences[mid].time <= seconds) {
      found = mid
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }
  return found
}

/** 秒 → mm:ss */
export function formatTime(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0))
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

/** 把课文拆成「可点读的句子」。
 * 优先用 LRC；LRC 缺失时把整段文本按句号切成估算时间轴，
 * 让「我的教材只有 mp3 没有 lrc」也能点。
 * 估算按 2.6 词/秒 的朗读速度。*/
export function sentencesFromPlainText(text, startAt = 0) {
  if (!text) return []
  const parts = String(text)
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean)
  let t = startAt
  return parts.map((sentence) => {
    const words = sentence.split(/\s+/).filter(Boolean).length
    const item = { time: t, text: sentence }
    t += Math.max(1.5, words / 2.6)
    return item
  })
}
