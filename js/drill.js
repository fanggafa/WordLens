// drill.js —— 句型 / 听写 / 短写的「出题」逻辑。纯函数，可单测。
//
// 为什么用启发式抽题而不是调大模型：
// 本项目无后端、无 API Key（README 的定位），要的就是打开即用。
// 启发式抽出来的句型和词不一定最优，但「当场能练」比「等一个接口」有用。

export const STOPWORDS = new Set(
  (`a an the and or but if so to of in on at for with from by as is are was were be been being
    this that these those it its they them he she we you i my your his her our their not no do does
    did have has had will would can could should may might must there here what which who whom
    when where why how than then too very just also all any some more most such only own same`).split(
    /\s+/,
  ),
)

/** 切出拉丁词（小写、保留内部省号）*/
export function tokens(text) {
  return String(text || '')
    .toLowerCase()
    .split(/[^a-z'’-]+/)
    .map((w) => w.replace(/^[-']+|[-']+$/g, ''))
    .filter(Boolean)
}

/** 实词：长度 ≥ 4 且不是停用词。
 * 长度下限 4 是经验值：3 字母的实词（dog/run）拼写难度太低，听写没意义。*/
export function contentWords(text) {
  const seen = new Set()
  const out = []
  for (const word of tokens(text)) {
    if (word.length < 4) continue
    if (STOPWORDS.has(word)) continue
    if (/^[0-9]+$/.test(word)) continue
    if (seen.has(word)) continue
    seen.add(word)
    out.push(word)
  }
  return out
}

function shuffle(list, rand = Math.random) {
  const pool = [...list]
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[pool[i], pool[j]] = [pool[j], pool[i]]
  }
  return pool
}

/** 从课文中抽听写词。
 * 优先跨句不重复的实词。*/
export function buildDictation(sentences, count = 6, rand = Math.random) {
  const pool = []
  const seen = new Set()
  for (const item of sentences || []) {
    for (const word of contentWords(item.text)) {
      if (seen.has(word)) continue
      seen.add(word)
      pool.push({ word, from: item.text })
    }
  }
  const shuffled = shuffle(pool, rand)
  return shuffled.slice(0, Math.max(0, Math.min(count, shuffled.length))).map((item) => ({
    ...item,
    hint: `${item.word[0].toUpperCase()}···· ${item.word.length} 个字母`,
  }))
}

function escapeRe(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** 从课文启发式抽 3~5 条可替换句型。
 * 做法：把句中一个实词换成 ____，得到「模板」。
 * 过滤条件都是踩过的坑：
 * - 句长 < 5 词不抽：太短的句子换一个词就不是句子了
 * - 模板里必须有 ____：有些句子全由停用词构成
 * - 模板去重：同一种结构在一课里会反复出现
 */
export function buildPatterns(sentences, limit = 5) {
  const out = []
  const seen = new Set()
  for (const item of sentences || []) {
    const words = tokens(item.text)
    if (words.length < 5) continue
    const candidates = contentWords(item.text)
    if (!candidates.length) continue
    for (const word of candidates) {
      const blanked = item.text.replace(new RegExp(`\\b${escapeRe(word)}\\b`, 'i'), '____')
      if (!blanked.includes('____')) continue
      const key = blanked.toLowerCase().replace(/[^a-z_ ]+/g, '')
      if (seen.has(key)) continue
      seen.add(key)
      out.push({
        template: blanked,
        hint: '试着把 ____ 换成另一个名词 / 动词',
        source: item.text,
        word,
      })
      break
    }
    if (out.length >= limit) break
  }
  return out
}

/** 短写任务：1 道造句 + 1 道 40~60 词小作文（PRD §3.2）*/
export function buildWritingTasks(sentences, title = '') {
  const all = (sentences || []).map((s) => s.text).join(' ')
  const words = contentWords(all)
  const seed = words[0] || 'practice'
  const theme = title || (sentences?.[0]?.text ?? '').slice(0, 40) || 'My study day'
  return [
    {
      id: 'sentence',
      kind: '造句',
      prompt: `用 “${seed}” 造一个句子（至少 6 个词，尽量用上课文里的结构）。`,
      minWords: 6,
      maxWords: 0,
    },
    {
      id: 'essay',
      kind: '小作文',
      prompt: `围绕「${theme}」写 40~60 词的短文。要求：① 用上本课至少 3 个词；② 有明确的开头与结尾。`,
      minWords: 40,
      maxWords: 60,
    },
  ]
}

/** 词数统计：英语写作按空白切词，连字符算一个词 */
export function countWords(text) {
  return String(text || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean).length
}

/** 拼写判定：忽略首尾空格与大小写，不忽略内部拼写 */
export function gradeSpelling(input, answer) {
  const a = String(input || '').trim().toLowerCase()
  const b = String(answer || '').trim().toLowerCase()
  return a === b ? 'right' : 'wrong'
}

/** 批改提示词：拷给 DeepSeek / ChatGPT 用。
 * 不直接调 API 是因为大多数用户没有 Key，而复制粘贴成本极低。*/
export function buildGradePrompt(tasks, answers, contextText = '') {
  const parts = [
    '你是英语写作老师。请批改下面的学生作业，按「语法 / 用词 / 结构 / 字数」四项各给出问题与修改，',
    '最后给一段改后范例（保持学生原有意思）。中文点评，英文范例。异常简洁，不要客套。',
    '',
  ]
  if (contextText) parts.push(`参考课文：${contextText}`, '')
  tasks.forEach((task, i) => {
    parts.push(`【${task.kind}】题目：${task.prompt}`)
    parts.push(`学生作答：${answers?.[i] || '（未作答）'}`, '')
  })
  return parts.join('\n')
}

/** 字数是否达标（小作文用）*/
export function wordCountHint(count, task) {
  if (!task?.minWords) return ''
  if (count < task.minWords) return `还差 ${task.minWords - count} 词`
  if (task.maxWords && count > task.maxWords) return `超了 ${count - task.maxWords} 词`
  return '字数达标'
}
