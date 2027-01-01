// store.js —— 本地数据层（localStorage）。
//
// 两个硬约束：
// 1. 所有读写都可能失败（隐私模式、配额满）。失败必须静默降级，
//    不能让一个写不进去的生词把整个页面弄白。
// 2. 键名就是 PRD §6 那张表，不存在第二套叫法 —— 用户换设备时
//    「导出 / 导入」靠的就是这几个键。

import { newCard, gradeCard } from './srs.js'

export const KEYS = {
  saved: 'wordlens-saved',
  progress: 'wordlens-progress',
  path: 'wordlens-path-progress',
  drilled: 'wordlens-drill-practiced',
  missed: 'wordlens-missed',
  drafts: 'wordlens-write-drafts',
  endpoint: 'wordlens-dsh-endpoint',
  nceBase: 'wordlens-nce-base',
}

const memory = new Map()

function storage() {
  try {
    return window.localStorage
  } catch (err) {
    return null
  }
}

export function readJSON(key, fallback) {
  const ls = storage()
  let raw = memory.has(key) ? memory.get(key) : null
  if (ls) {
    try {
      // 只有真的读到东西才覆盖内存副本。
      // 若直接用 ls.getItem 的 null 盖掉内存，那么「写盘失败（配额满）+ 回读到内存」
      // 这条降级路径就永远不会生效 —— 用户刚加的生词会当场消失。
      const stored = ls.getItem(key)
      if (stored != null) raw = stored
    } catch (err) {
      raw = memory.get(key) ?? null
    }
  }
  if (!raw) return fallback
  try {
    return JSON.parse(raw)
  } catch (err) {
    // 存坏的 JSON 不要丢 —— 它可能是用户几个月的数据，留给导出路径
    console.warn(`localStorage.${key} 不是合法 JSON，已退回默认值`)
    return fallback
  }
}

export function writeJSON(key, value) {
  const raw = JSON.stringify(value)
  memory.set(key, raw)
  const ls = storage()
  if (!ls) return false
  try {
    ls.setItem(key, raw)
    return true
  } catch (err) {
    console.warn(`写入 localStorage.${key} 失败：${err.name}`)
    return false
  }
}

/* ---------------- 生词本 ---------------- */

/** 生词本条目：{ word, phonetic, meaning, example, source, at }
 * source = { type: 'book'|'lesson', id, name, path? }*/
export function getSavedList() {
  const list = readJSON(KEYS.saved, [])
  return Array.isArray(list) ? list : []
}

export function findSaved(word) {
  const key = String(word || '').toLowerCase()
  return getSavedList().find((item) => item.word.toLowerCase() === key) || null
}

export function addSaved(entry, source) {
  const word = String(entry?.word || '').trim()
  if (!word) return null
  const list = getSavedList()
  if (list.some((item) => item.word.toLowerCase() === word.toLowerCase())) {
    return null
  }
  const item = {
    word,
    phonetic: entry.phonetic || '',
    meaning: entry.meaning || '',
    example: entry.example || '',
    source: source || null,
    at: Date.now(),
  }
  list.unshift(item)
  writeJSON(KEYS.saved, list)
  return item
}

export function removeSaved(word) {
  const key = String(word || '').toLowerCase()
  const list = getSavedList()
  const next = list.filter((item) => item.word.toLowerCase() !== key)
  writeJSON(KEYS.saved, next)
  return next.length !== list.length
}

/* ---------------- 复习调度（存在 progress 键里） ---------------- */

function readProgress() {
  const raw = readJSON(KEYS.progress, {})
  return {
    cards: raw && typeof raw.cards === 'object' && raw.cards ? raw.cards : {},
    lastOpen: raw?.lastOpen ?? null,
  }
}

export function getCards() {
  const { cards } = readProgress()
  return Object.values(cards)
}

export function getCard(word) {
  const { cards } = readProgress()
  return cards[String(word || '').toLowerCase()] || null
}

/** 生词入本时同步建卡，保证「加入就进入复习队列」*/
export function ensureCard(word, now = Date.now()) {
  const progress = readProgress()
  const key = String(word || '').toLowerCase()
  if (!key) return null
  if (!progress.cards[key]) {
    progress.cards[key] = newCard(key, now)
    writeJSON(KEYS.progress, progress)
  }
  return progress.cards[key]
}

export function gradeWord(word, quality, now = Date.now()) {
  const progress = readProgress()
  const key = String(word || '').toLowerCase()
  if (!key) return null
  const card = progress.cards[key] || newCard(key, now)
  progress.cards[key] = gradeCard(card, quality, now)
  writeJSON(KEYS.progress, progress)
  return progress.cards[key]
}

/** 删除生词时同时清掉它的复习卡，否则会一直出现在「待复习」里*/
export function dropCard(word) {
  const progress = readProgress()
  delete progress.cards[String(word || '').toLowerCase()]
  writeJSON(KEYS.progress, progress)
}

export function touchProgress() {
  const progress = readProgress()
  progress.lastOpen = Date.now()
  writeJSON(KEYS.progress, progress)
}

/* ---------------- 听写错词 ---------------- */

export function getMissed() {
  const list = readJSON(KEYS.missed, [])
  return Array.isArray(list) ? list : []
}

export function addMissed(entry, lessonName) {
  const word = String(entry?.word || '').trim()
  if (!word) return
  const list = getMissed().filter((item) => item.word.toLowerCase() !== word.toLowerCase())
  list.unshift({
    word,
    meaning: entry.meaning || '',
    lesson: lessonName || '',
    at: Date.now(),
  })
  writeJSON(KEYS.missed, list.slice(0, 300))
}

export function clearMissed() {
  writeJSON(KEYS.missed, [])
}

/* ---------------- 今日路径 ---------------- */

export function getPathState() {
  const raw = readJSON(KEYS.path, null)
  if (!raw || typeof raw !== 'object') return null
  return raw
}

export function savePathState(state) {
  writeJSON(KEYS.path, state)
}

/* ---------------- 句型「练过」 ---------------- */

export function getDrilled() {
  const raw = readJSON(KEYS.drilled, {})
  return raw && typeof raw === 'object' ? raw : {}
}

export function toggleDrilled(lessonId, index) {
  const all = getDrilled()
  const key = `${lessonId}#${index}`
  if (all[key]) delete all[key]
  else all[key] = Date.now()
  writeJSON(KEYS.drilled, all)
  return Boolean(all[key])
}

export function drilledCount(lessonId) {
  const all = getDrilled()
  return Object.keys(all).filter((k) => k.startsWith(`${lessonId}#`)).length
}

/* ---------------- 短写草稿 ---------------- */

/** 草稿按 lessonId 存：{ [lessonId]: { sentence, essay, updatedAt } } */
export function getDraft(lessonId) {
  const all = readJSON(KEYS.drafts, {})
  return all?.[lessonId] || null
}

export function saveDraft(lessonId, patch) {
  const all = readJSON(KEYS.drafts, {}) || {}
  all[lessonId] = { ...(all[lessonId] || {}), ...patch, updatedAt: Date.now() }
  writeJSON(KEYS.drafts, all)
}

export function draftCount() {
  return Object.keys(readJSON(KEYS.drafts, {}) || {}).length
}

/* ---------------- 可选项：本机批改地址 / 新概念资源地址 ---------------- */

export function getEndpoint() {
  return readJSON(KEYS.endpoint, '') || ''
}

export function setEndpoint(url) {
  writeJSON(KEYS.endpoint, String(url || '').trim())
}

export function getNceBase() {
  return readJSON(KEYS.nceBase, '') || ''
}

export function setNceBase(url) {
  writeJSON(KEYS.nceBase, String(url || '').trim())
}

/* ---------------- 清空 ---------------- */

export function clearAll() {
  for (const key of Object.values(KEYS)) {
    const ls = storage()
    if (ls) {
      try {
        ls.removeItem(key)
      } catch (err) {
        /* 忽略：清不掉也不该报错 */
      }
    }
    memory.delete(key)
  }
}
