// speech.js —— 语音合成（朗读）与录音（跟读）。
//
// 两个都是浏览器 API，都不可靠：
// - speechSynthesis 在 Chrome 里连续调用会卡死（speak 队列不消费），必须在每次 speak 前 cancel。
// - getUserMedia 需要 HTTPS（或 localhost）。局域网 http 下直接报 NotAllowedError，
//   这里要把错误翻译成用户能看懂的话，而不是抛 DOMException 名字。

let voicesReady = null

/** 取一个英文音色。有些系统（特别是安卓）默认是中文音色，
 * 读英文单词会拼接得很怪，所以必须显式挑 en-*。*/
export function pickVoice() {
  if (typeof speechSynthesis === 'undefined') return null
  const voices = speechSynthesis.getVoices()
  if (!voices.length) return null
  const pref = ['Samantha', 'Google US English', 'Microsoft Aria', 'Daniel']
  for (const name of pref) {
    const hit = voices.find((v) => v.name.includes(name))
    if (hit) return hit
  }
  return voices.find((v) => /^en[-_]US/i.test(v.lang)) || voices.find((v) => /^en/i.test(v.lang)) || null
}

/** 语种列表在部分浏览器是异步填充的，第一次调用可能是空的。
 * 这里等一次 voiceschanged，并加超时，避免永久 pending。*/
export function warmupVoices() {
  if (typeof speechSynthesis === 'undefined') return Promise.resolve()
  if (voicesReady) return voicesReady
  voicesReady = new Promise((resolve) => {
    if (speechSynthesis.getVoices().length) {
      resolve()
      return
    }
    let done = false
    const finish = () => {
      if (done) return
      done = true
      speechSynthesis.removeEventListener('voiceschanged', finish)
      resolve()
    }
    speechSynthesis.addEventListener('voiceschanged', finish)
    setTimeout(finish, 1500)
  })
  return voicesReady
}

export function canSpeak() {
  return typeof speechSynthesis !== 'undefined'
}

/** 读一段英文。rate 默认 0.92：
 * 单词朗读比默认语速稍慢一点听音标更准，但也不能慢到失真。*/
export function speak(text, { rate = 0.92, lang = 'en-US', onEnd } = {}) {
  if (!canSpeak() || !text) {
    onEnd?.()
    return false
  }
  // 连续点击时必须先清队列，否则第二次点击没声音、第三次才读出第一句
  speechSynthesis.cancel()
  const utter = new SpeechSynthesisUtterance(String(text))
  utter.lang = lang
  utter.rate = rate
  const voice = pickVoice()
  if (voice) utter.voice = voice
  if (onEnd) utter.onend = onEnd
  speechSynthesis.speak(utter)
  return true
}

export function stopSpeaking() {
  if (canSpeak()) speechSynthesis.cancel()
}

/* ---------------- 录音 ---------------- */

export function canRecord() {
  return Boolean(navigator.mediaDevices?.getUserMedia) && typeof MediaRecorder !== 'undefined'
}

/** 录音依赖的安全上下文提示（写在一处，避免两个页面各写一份文案）*/
export const RECORD_HINT =
  '麦克风需要 HTTPS 或 localhost。用局域网 IP（如 http://192.168.x.x）打开时浏览器会直接拒绝。'

export function describeMediaError(err) {
  const name = err?.name || ''
  if (name === 'NotAllowedError' || name === 'SecurityError') return `麦克风权限被拒绝。${RECORD_HINT}`
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') return '没有找到可用的麦克风。'
  if (name === 'NotReadableError') return '麦克风被其他应用占用，先关掉它再试。'
  return err?.message || '录音失败，请重试。'
}

/** 一个只有开始 / 停止的最小录音器。
 * 录下来的 blob 只存内存，刷新即清（PRD §7 隐私要求）。*/
export function createRecorder() {
  let recorder = null
  let chunks = []
  let stream = null
  let url = null

  function release() {
    stream?.getTracks().forEach((track) => track.stop())
    stream = null
  }

  async function start() {
    if (!canRecord()) throw new Error(RECORD_HINT)
    stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    chunks = []
    recorder = new MediaRecorder(stream)
    recorder.ondataavailable = (evt) => {
      if (evt.data && evt.data.size) chunks.push(evt.data)
    }
    recorder.start()
  }

  function stop() {
    return new Promise((resolve, reject) => {
      if (!recorder || recorder.state === 'inactive') {
        reject(new Error('还没开始录音'))
        return
      }
      recorder.onstop = () => {
        if (url) URL.revokeObjectURL(url)
        const blob = new Blob(chunks, { type: chunks[0]?.type || 'audio/webm' })
        url = URL.createObjectURL(blob)
        release()
        resolve({ blob, url })
      }
      recorder.stop()
    })
  }

  function dispose() {
    try {
      if (recorder && recorder.state !== 'inactive') recorder.stop()
    } catch (err) {
      /* 已停止时 stop 会抛，忽略 */
    }
    release()
    if (url) URL.revokeObjectURL(url)
    url = null
  }

  return { start, stop, dispose, get isRecording() { return recorder?.state === 'recording' } }
}
