// idb.js —— 极简 IndexedDB 封装。
//
// 只做四件事：get / put / del / all。不做游标分页、不做索引、不做事务嵌套 ——
// 用到的场景只有两个（用户教材 mp3+lrc、词表本地缓存），用不到那么多。
//
// 为什么不直接用 localStorage 存词表：
// 一本词书解析后有几千条，JSON 动辄 300KB，
// localStorage 一共只有 5MB，存两三本就会把生词本一起拖下水。

const DB_NAME = 'wordlens'
const DB_VERSION = 1

export const STORES = {
  materials: 'materials', // 用户教材：{ id, name, audio: Blob, lrc: string, at }
  wordlists: 'wordlists', // 词表缓存：{ id, entries, at }
}

let dbPromise = null

export function openDb() {
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('当前环境不支持 IndexedDB'))
      return
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      for (const name of Object.values(STORES)) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: 'id' })
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error || new Error('IndexedDB 打开失败'))
  })
  return dbPromise
}

function run(storeName, mode, fn) {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, mode)
        const store = tx.objectStore(storeName)
        let result
        try {
          result = fn(store)
        } catch (err) {
          reject(err)
          return
        }
        tx.oncomplete = () => resolve(result?.result ?? result)
        tx.onerror = () => reject(tx.error)
        tx.onabort = () => reject(tx.error)
      }),
  )
}

export function idbGet(storeName, id) {
  return run(storeName, 'readonly', (store) => store.get(id)).catch(() => null)
}

export function idbAll(storeName) {
  return run(storeName, 'readonly', (store) => store.getAll()).catch(() => [])
}

export function idbPut(storeName, value) {
  return run(storeName, 'readwrite', (store) => store.put(value)).catch(() => null)
}

export function idbDel(storeName, id) {
  return run(storeName, 'readwrite', (store) => store.delete(id)).catch(() => null)
}
