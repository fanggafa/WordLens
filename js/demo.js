// demo.js —— 内置示例课文。
//
// 为什么需要它：
// PRD 里的新概念资源（nce.mleo.site）是一个公开静态站，随时可能下线（开发时已验证它返回 404）。
// 如果点读完全依赖外部资源，那「跟读 / 句型 / 听写 / 短写」这一整条链路就永远无法验证。
// 所以内置一段自写的短文：不依赖网络、不涉版权，打开就能把四个练习全跑一遍。
//
// 时间轴是「假」的：没有音频文件时，点句播放走 speechSynthesis，
// 这里的 time 只用来排序与显示，不控制音频。

export const DEMO_LESSON = {
  id: 'demo',
  title: '示例课文 · A Morning in the Library',
  sentences: [
    { time: 0, text: 'The library opens at eight in the morning.' },
    { time: 4, text: 'A young student walks in with a heavy blue bag.' },
    { time: 9, text: 'She finds a quiet corner near the window.' },
    { time: 14, text: 'On the table there is an old dictionary and a notebook.' },
    { time: 20, text: 'She opens the dictionary and looks up a difficult word.' },
    { time: 26, text: 'The word means “to become smaller in size or amount”.' },
    { time: 32, text: 'She writes the word down three times with a pencil.' },
    { time: 37, text: 'Then she reads the sentence aloud to remember it.' },
    { time: 43, text: 'Two hours pass quickly when the mind is busy.' },
    { time: 48, text: 'At noon she closes the book and says goodbye to the librarian.' },
    { time: 55, text: 'Reading every day makes a small habit.' },
    { time: 60, text: 'And a small habit can change a whole year.' },
  ],
}

export const NCE_BOOKS = [
  { id: '1', name: '新概念英语 第一册', lessons: 144 },
  { id: '2', name: '新概念英语 第二册', lessons: 96 },
  { id: '3', name: '新概念英语 第三册', lessons: 60 },
  { id: '4', name: '新概念英语 第四册', lessons: 48 },
]

/** 默认公开资源地址。PRD 写的是 nce.mleo.site，
 * 它下线后用户可在设置里换成自己的镜像（目录约定 /{book}/{lesson:3}.lrc + .mp3）。*/
export const NCE_DEFAULT_BASE = 'https://nce.mleo.site'

export function nceLessonPath(book, lesson) {
  return `${book}/${String(lesson).padStart(3, '0')}`
}
