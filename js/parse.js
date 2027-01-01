// parse.js —— 表格 / 文本 → 词条。纯函数，不碰 DOM，所以能在 Node 里直接测。
//
// 上游词库的真实形态（我抽了 3 个样本验证）：
//   ① xlsx 带表头：单词 | 英音 | 美音 | 释义
//   ② xlsx/xls 无表头：method | n.方法, 办法
//   ③ txt 纯文本：instrumental adj.起作用的, 有帮助的
//
// 所以不能写死列下标，也不能依赖表头一定存在。
// 策略：先找表头（命中已知列名），找不到就按「首列英文 = 单词」的位置约定推断，
// 再用「看起来像音标 / 像释义」做一次校验。

/** 表头别名：不同词书用词不一样，但指向同一列。 */
const HEADER_ALIASES = {
  word: ['单词', '词汇', '英文', '词条', '词语', 'word', 'words', 'english'],
  uk: ['英音', '英式音标', '英式', 'uk'],
  us: ['美音', '美式音标', '美式', 'us'],
  phonetic: ['音标', 'phonetic', 'ipa', '发音'],
  meaning: ['释义', '词义', '中文', '解释', '意思', '翻译', 'meaning', 'translation'],
  example: ['例句', '例句/短语', 'example', 'sentence', '例句与短语'],
}

/** 音标：英文词书里 [/.../] 与 [...]: 两种写法都有 */
const PHON_RE = /^\s*[/[\uFF08(]?([a-zA-Z\u02A8\u02D0\u02D1\u0259\u0251\u00E6\u028C\u0252\u03B8\u00F0\u0283\u0292\u014B\u02C8\u02CC\u02E5\u02E6\u02E7\u02E8\u02E9\u02D8\u02C0\u02C1\u02D2'’\s\-\u02D0\uFF1A:\u02C8]{2,40})[/\]\uFF09)]?\s*$/

/** 「n. / adj. / vt.」这类词性标记，用于把 txt 行切成单词与释义 */
const POS_RE = /\s(?:n|v|vt|vi|adj|adv|prep|conj|pron|num|art|int|aux|abbr|a)\.\s?/

const CJK_RE = /[\u4e00-\u9fa5]/

/** 单词必须是拉丁字母开头；限长 60 是为了挡掉把整句当单词的行 */
const WORD_RE = /^[A-Za-z][A-Za-z'’\-\s.]{0,59}$/

export function cleanText(value) {
  if (value == null) return ''
  return String(value).replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ').trim()
}

/** 把多行释义（xlsx 单元格里带 \n）压成一行，列表里用；卡片里仍用原文 */
export function oneLine(meaning) {
  return cleanText(String(meaning || '').replace(/\s*\n+\s*/g, '；'))
}

/** 行首的词性标记：num. / n. / adj. / vt. / prep. / abbr. …
 * 限 6 个字母是为了不把句首的英文单词误认成词性。*/
const POS_LINE_RE = /^([a-zA-Z]{1,6}\.)\s*/

/** 释义 → 义项数组 [{ pos, text }]。
 *
 * 为什么要拆：上游词书把每个词性写成一行（num. / n. / adj.），
 * 直接丢进一个居中容器里时，三行各自居中、长短不一，左边缘就是锯齿。
 * 拆出词性之后，DOM 能排成「词性一列 + 释义一列」，所有行从同一条线起头。
 *
 * 没有词性标记的行也保留（pos 为空串），这样混排时列宽不会跳。*/
export function splitSenses(meaning) {
  const lines = String(meaning ?? '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => cleanText(line))
    .filter(Boolean)

  return lines.map((line) => {
    const hit = POS_LINE_RE.exec(line)
    if (!hit) return { pos: '', text: line }
    const text = line.slice(hit[0].length).trim()
    // `n.` 后面什么都没有时不算词性，整行按正文处理，否则会显示一个孤立的「n.」
    if (!text) return { pos: '', text: line }
    return { pos: hit[1], text }
  })
}

function isWordLike(value) {
  const text = cleanText(value)
  return Boolean(text) && WORD_RE.test(text) && /[A-Za-z]{2}/.test(text)
}

function looksLikePhonetic(value) {
  const text = cleanText(value)
  return Boolean(text) && (PHON_RE.test(text) || /^\[.*\]$/.test(text) || /^\/.*\/$/.test(text))
}

/** 找表头行：前 6 行里命中「单词 + 释义」的那一行 */
export function detectHeader(rows) {
  const limit = Math.min(rows.length, 6)
  for (let i = 0; i < limit; i++) {
    const cells = (rows[i] || []).map((c) => cleanText(c).toLowerCase())
    const cols = {}
    for (const [key, aliases] of Object.entries(HEADER_ALIASES)) {
      const idx = cells.findIndex((c) => c && aliases.some((a) => c === a.toLowerCase()))
      if (idx >= 0) cols[key] = idx
    }
    if (cols.word != null && cols.meaning != null) {
      return { rowIndex: i, cols }
    }
  }
  return null
}

/** 没表头时的位置约定：0=单词，其余列里认音标与释义 */
export function inferColumns(rows, startRow) {
  const cols = { word: 0 }
  const sample = rows.slice(startRow, startRow + 8).filter((r) => r && r.length)
  const width = sample.reduce((n, r) => Math.max(n, r.length), 0)
  for (let c = 1; c < width; c++) {
    const values = sample.map((r) => r[c]).filter((v) => cleanText(v))
    if (!values.length) continue
    const phon = values.filter((v) => looksLikePhonetic(v)).length / values.length
    const cjk = values.filter((v) => CJK_RE.test(String(v))).length / values.length
    if (phon > 0.6 && cols.phonetic == null && cols.us == null && cols.uk == null) {
      cols.phonetic = c
    } else if (cjk > 0.3 && cols.meaning == null) {
      cols.meaning = c
    }
  }
  // 两列都认不出来时（纯英文注释表），默认第二列就是释义
  if (cols.meaning == null && width > 1) cols.meaning = 1
  return cols
}

function readCell(row, index) {
  if (index == null) return ''
  return cleanText(row[index])
}

/** 表格行 → 词条数组 */
export function parseSheetRows(rows) {
  if (!Array.isArray(rows) || !rows.length) return []
  const header = detectHeader(rows)
  const startRow = header ? header.rowIndex + 1 : 0
  const cols = header ? header.cols : inferColumns(rows, startRow)

  const out = []
  for (let i = startRow; i < rows.length; i++) {
    const row = rows[i]
    if (!row || !row.length) continue
    const word = readCell(row, cols.word)
    if (!isWordLike(word)) continue
    const meaning = readCell(row, cols.meaning)
    if (!meaning) continue
    const uk = readCell(row, cols.uk)
    const us = readCell(row, cols.us)
    const phonetic = readCell(row, cols.phonetic) || us || uk
    const example = readCell(row, cols.example)
    out.push({
      word: cleanText(word),
      phonetic,
      meaning: String(row[cols.meaning] ?? '').trim(),
      example: example || '',
    })
  }
  return dedupe(out)
}

/** txt 行 → 词条数组。
 * 切分靠两个锚点：词性标记（n. v. adj.）和第一个汉字。
 * 两者都没有时退回「第一个空白之后全算释义」。*/
export function parseTxt(text) {
  if (!text) return []
  const out = []
  for (const rawLine of String(text).split(/\r?\n/)) {
    const line = cleanText(rawLine)
    if (!line || line.length < 3) continue
    const posMatch = POS_RE.exec(line)
    const cjkMatch = CJK_RE.exec(line)
    let cut = -1
    if (posMatch) cut = posMatch.index
    if (cjkMatch && (cut < 0 || cjkMatch.index < cut)) cut = cjkMatch.index

    let word = ''
    let meaning = ''
    if (cut > 0) {
      word = cleanText(line.slice(0, cut))
      meaning = cleanText(line.slice(cut))
    } else {
      const space = line.indexOf(' ')
      if (space <= 0) continue
      word = cleanText(line.slice(0, space))
      meaning = cleanText(line.slice(space + 1))
    }
    if (!isWordLike(word) || !meaning) continue
    out.push({ word, phonetic: '', meaning, example: '' })
  }
  return dedupe(out)
}

/** 同书内去重：同一单词可能因不同词性出现多次，只保留第一条 */
export function dedupe(entries) {
  const seen = new Set()
  const out = []
  for (const entry of entries) {
    const key = entry.word.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(entry)
  }
  return out
}

/** 供 UI 判断：释义是不是只有词性没内容 */
export function isMeaningEmpty(meaning) {
  return !cleanText(meaning).replace(/[a-z]+\./gi, '').trim()
}
