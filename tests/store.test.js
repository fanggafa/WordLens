import { test } from 'node:test'
import assert from 'node:assert/strict'

/** 假 localStorage：模拟「存得进去」的正常环境。
 * 不引 jsdom：store.js 只用到 getItem / setItem / removeItem 三个方法，
 * 手写一个 20 行的替身比装 2MB 的依赖干净。 */
class FakeStorage {
  constructor() {
    this.map = new Map()
    this.throwOnSet = false
  }
  getItem(key) {
    return this.map.has(key) ? this.map.get(key) : null
  }
  setItem(key, value) {
    if (this.throwOnSet) {
      const err = new Error('QuotaExceededError')
      err.name = 'QuotaExceededError'
      throw err
    }
    this.map.set(key, value)
  }
  removeItem(key) {
    this.map.delete(key)
  }
  clear() {
    this.map.clear()
  }
}

const fake = new FakeStorage()
globalThis.window = { localStorage: fake }

const store = await import('../js/store.js')

function reset() {
  fake.clear()
  store.clearAll()
}

test('KEYS 与 PRD §6 的键名逐字一致（换设备靠它迁移）', () => {
  assert.equal(store.KEYS.saved, 'wordlens-saved')
  assert.equal(store.KEYS.progress, 'wordlens-progress')
  assert.equal(store.KEYS.path, 'wordlens-path-progress')
  assert.equal(store.KEYS.drilled, 'wordlens-drill-practiced')
  assert.equal(store.KEYS.missed, 'wordlens-missed')
  assert.equal(store.KEYS.drafts, 'wordlens-write-drafts')
  assert.equal(store.KEYS.endpoint, 'wordlens-dsh-endpoint')
})

test('readJSON 对不存在的键返回 fallback', () => {
  reset()
  assert.deepEqual(store.readJSON('nope', []), [])
})

test('readJSON 对存坏的 JSON 返回 fallback 而不是抛错', () => {
  reset()
  fake.setItem('wordlens-saved', '{not json')
  assert.deepEqual(store.getSavedList(), [])
})

test('addSaved 写入并带上来源与时间', () => {
  reset()
  const item = store.addSaved(
    { word: 'apple', phonetic: '/ˈæpl/', meaning: 'n. 苹果' },
    { type: 'book', id: 'c05-001', name: '四级高频' },
  )
  assert.ok(item)
  const list = store.getSavedList()
  assert.equal(list.length, 1)
  assert.equal(list[0].source.name, '四级高频')
  assert.ok(list[0].at > 0)
})

test('重复加入同一个词返回 null（木不重复入本）', () => {
  reset()
  store.addSaved({ word: 'apple', meaning: 'n. 苹果' })
  assert.equal(store.addSaved({ word: 'Apple', meaning: 'n. 苹果' }), null)
  assert.equal(store.getSavedList().length, 1)
})

test('findSaved 忽略大小写', () => {
  reset()
  store.addSaved({ word: 'Apple', meaning: '苹果' })
  assert.ok(store.findSaved('apple'))
  assert.equal(store.findSaved('banana'), null)
})

test('removeSaved 返回是否真的删掉了', () => {
  reset()
  store.addSaved({ word: 'apple', meaning: '苹果' })
  assert.equal(store.removeSaved('apple'), true)
  assert.equal(store.removeSaved('apple'), false)
})

test('ensureCard 幂等：重复调用不重置已有进度', () => {
  reset()
  store.ensureCard('apple', 1000)
  store.gradeWord('apple', 5, 1000)
  const before = store.getCard('apple')
  store.ensureCard('apple', 2000)
  assert.equal(store.getCard('apple').reps, before.reps)
})

test('gradeWord 推进调度并落盘', () => {
  reset()
  store.ensureCard('apple', 1000)
  const card = store.gradeWord('apple', 5, 1000)
  assert.equal(card.reps, 1)
  assert.ok(card.due > 1000)
  assert.equal(store.getCards().length, 1)
})

test('dropCard 把卡一起删掉（否则它会一直卡在待复习里）', () => {
  reset()
  store.ensureCard('apple', 1000)
  store.dropCard('apple')
  assert.equal(store.getCard('apple'), null)
  assert.equal(store.getCards().length, 0)
})

test('addMissed 同一个词不重复累积，且按最近排序', () => {
  reset()
  store.addMissed({ word: 'library', meaning: 'x' }, '第一课')
  store.addMissed({ word: 'library', meaning: 'x' }, '第一课')
  store.addMissed({ word: 'morning', meaning: 'y' }, '第一课')
  const list = store.getMissed()
  assert.equal(list.length, 2)
  assert.equal(list[0].word, 'morning')
})

test('错词本最多留 300 条（不无限长）', () => {
  reset()
  for (let i = 0; i < 320; i++) store.addMissed({ word: `w${i}` }, 'L')
  assert.equal(store.getMissed().length, 300)
})

test('toggleDrilled 切换勾选状态', () => {
  reset()
  assert.equal(store.toggleDrilled('demo', 0), true)
  assert.equal(store.drilledCount('demo'), 1)
  assert.equal(store.toggleDrilled('demo', 0), false)
  assert.equal(store.drilledCount('demo'), 0)
})

test('drilledCount 只算当前课（不同课的勾选不能串）', () => {
  reset()
  store.toggleDrilled('demo', 0)
  store.toggleDrilled('nce-1-1', 0)
  assert.equal(store.drilledCount('demo'), 1)
  assert.equal(store.drilledCount('nce-1-1'), 1)
})

test('草稿按 lessonId 隔离，且可增量更新', () => {
  reset()
  store.saveDraft('demo', { sentence: 'a' })
  store.saveDraft('demo', { essay: 'b' })
  store.saveDraft('other', { sentence: 'c' })
  const demo = store.getDraft('demo')
  assert.equal(demo.sentence, 'a')
  assert.equal(demo.essay, 'b')
  assert.ok(demo.updatedAt > 0)
  assert.equal(store.getDraft('other').sentence, 'c')
  assert.equal(store.draftCount(), 2)
})

test('endpoint / nceBase 存取与去除首尾空白', () => {
  reset()
  assert.equal(store.getEndpoint(), '')
  assert.equal(store.getNceBase(), '')
  store.setEndpoint('  http://localhost:8787/grade  ')
  assert.equal(store.getEndpoint(), 'http://localhost:8787/grade')
  store.setNceBase('https://x/y')
  assert.equal(store.getNceBase(), 'https://x/y')
})

test('路径进度读写与“未设置”区分', () => {
  reset()
  assert.equal(store.getPathState(), null)
  store.savePathState({ stageId: 'starter', lesson: 3 })
  assert.equal(store.getPathState().lesson, 3)
})

test('写入超配额时不抛错，只是返回 false（否则整页会白）', () => {
  reset()
  fake.throwOnSet = true
  try {
    assert.equal(store.writeJSON('any', { a: 1 }), false)
    // 内存里仍然留一份：同一会话内界面不能因为写不进去而丢掉刚加的词
    assert.deepEqual(store.readJSON('any', null), { a: 1 })
  } finally {
    fake.throwOnSet = false
  }
})

test('clearAll 把全部键都清掉', () => {
  reset()
  store.addSaved({ word: 'apple', meaning: '' })
  store.ensureCard('apple', 1)
  store.addMissed({ word: 'x' }, 'L')
  store.saveDraft('demo', { sentence: 'a' })
  store.savePathState({ lesson: 1 })
  store.clearAll()
  assert.equal(store.getSavedList().length, 0)
  assert.equal(store.getCards().length, 0)
  assert.equal(store.getMissed().length, 0)
  assert.equal(store.draftCount(), 0)
  assert.equal(store.getPathState(), null)
})
