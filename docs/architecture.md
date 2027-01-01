# 架构与数据流

> 需求看 [PRD](wordlens-PRD.md)。本文只说「东西在哪里、数据怎么流」。

## 1. 目录结构

```
wordlens/
├── index.html              # 唯一 HTML；外壳（顶栏 + #view + TabBar）
├── css/
│   ├── glass.css           # 纸面词典：主题变量 + 组件外观（保留毛玻璃材质）
│   └── base.css            # 布局、排版、无障碍（不写材质）
├── js/
│   ├── app.js              # 路由、外壳、设置弹层、TabBar 透明
│   ├── vault.js            # 词库：分类→词书→词表 + 卡片模式 + 词条弹层
│   ├── reader.js           # 点读：课文页 + 跟读 + 句型/听写/短写
│   ├── today.js            # 今日：路径 + 连续天数
│   ├── review.js           # 生词本 + 复习会话 + 错词本
│   ├── catalog.js          # 目录加载、词书拉取、解析缓存、搜索
│   ├── parse.js            # 表格/文本 → 词条（纯函数）
│   ├── lrc.js              # LRC 解析、当前句定位（纯函数）
│   ├── srs.js              # SM-2 简化调度（纯函数）
│   ├── plan.js             # 路径推进、连续天数（纯函数）
│   ├── drill.js            # 句型/听写/短写出题（纯函数）
│   ├── store.js            # localStorage 数据层
│   ├── idb.js              # IndexedDB 极简封装
│   ├── speech.js           # 语音合成 + 录音
│   ├── ui.js               # 模板/Toast/弹层/转义
│   └── demo.js             # 内置示例课文 + 新概念册目
├── data/
│   ├── catalog.json        # 19 分类 / 967 词书的路径表（生成物，入库）
│   └── path.json           # 今日学习四阶段
├── vendor/xlsx.full.min.js # SheetJS 0.20.3（950KB，按需加载）
├── icons/                  # PWA 图标（由脚本生成）
├── scripts/                # 构建/校验脚本（Node .mjs）
├── tests/                  # node:test
├── docs/                   # 你正在看的文档
├── sw.js                   # Service Worker
└── manifest.webmanifest
```

## 2. 两种文件，一条红线

| 类型 | 例子 | 能否入库 |
|---|---|---|
| **我们写的** | `js/` `css/` `tests/` `docs/` | 必须入库 |
| **生成的** | `data/catalog.json` `icons/*.png` | 入库（产物小、部署需要） |
| **不写的** | 词书 `.xlsx`、新概念 `.mp3`、用户录音、用户教材 | **绝不入库** |

> 红线一句话：**仓库里不出现任何受版权保护的音频与整本词书**。
> `data/catalog.json` 里只有文件路径与体积，没有任何词条。

## 3. 数据流

### 3.1 打开一本词书（最重要的一条链路）

```
目录页（IndexedDB 无缓存）
  └─ loadCatalog()       → fetch data/catalog.json（本地，一次）
       └─ 分类页 → 词书页
            └─ loadBookWords(catalog, book)
                 ├─ ① IndexedDB 命中且 < 30 天 → 直接用（秒开）
                 └─ ② 未命中
                      ├─ .txt/.csv → fetch → parseTxt()
                      └─ .xlsx/.xls → fetch(arrayBuffer)
                                     → 按需加载 vendor/xlsx
                                     → 取行数最多的工作表
                                     → parseSheetRows()
                      └─ 写入 IndexedDB（下一次秒开）
```

**为什么取「行数最多的工作表」**：部分词书第一页是「说明」或「目录」，
第一张表不一定有词条。按行数取最多那张，不用判断表头长什么样。

### 3.2 渲染与事件

```
路由变化 → renderRoute()
  └─ 视图函数返回 { title, sub, html, mount }
       ├─ app.js 把 html 写进 #view，把 title/sub 写进顶栏
       └─ mount(root, ctx) 里绑事件
```

**为什么不是框架**：整个 App 只有一个可变区域（`#view`），
引入框架的收益比不上它带来的构建链。代价是自己解决两件事：

1. 字符串模板必须转义（`escapeHtml`）—— 有测试守着；
2. 重渲染后事件会丢，所以统一在容器上用**事件代理**（`data-act` / `data-go`）。

### 3.3 路由

hash 路由，`parseRoute()` 是纯函数：

| hash | 视图 |
|---|---|
| `#/` / `#/vault` | 词库首页 |
| `#/vault/:catId` | 分类页 |
| `#/vault/:catId/:bookId` | 词表页 |
| `#/cards/:catId/:bookId` | 卡片模式 |
| `#/read?tab=nce|mine` | 点读首页 |
| `#/read/demo` | 内置示例课文 |
| `#/read/nce/:book/:lesson` | 新概念课文 |
| `#/read/mine/:id` | 我的教材 |
| `#/today` | 今日 |
| `#/saved` | 生词本 |
| `#/review/due` | 复习会话 |

> 用 hash 而不是 History API：GitHub Pages 不支持 rewrite，
> 用真路径在「直接打开 / 刷新子页」时必 404。hash 下服务器永远只看到 `index.html`。

## 4. 纯函数边界

下面六个模块**不碰 DOM、不碰网络**，所以能在 Node 里直接测（不需要 jsdom）：

| 模块 | 职责 | 测试 |
|---|---|---|
| `parse.js` | 表格/文本 → 词条 | `tests/parse.test.js` |
| `lrc.js` | LRC → 句子数组；秒 → 当前句 | `tests/lrc.test.js` |
| `srs.js` | 反馈 → 下一次到期时间 | `tests/srs.test.js` |
| `plan.js` | 今日任务推进、连续天数 | `tests/plan.test.js` |
| `drill.js` | 听写词、句型模板、写作题 | `tests/drill.test.js` |
| `catalog.js` | 搜索、随机取词、raw 地址拼装 | `tests/catalog.test.js` |

**约定**：能写成纯函数的一律放这六个里。副作用（读写存储、弹面板）留在视图层。
这不是洁癖：纯函数才能用 `node --test` 秒级跑完，而带 DOM 的测试要装 jsdom，
安装体积比整个项目的源码还大。

## 5. 存储层

### 5.1 localStorage（`store.js`）

- 每个读写都包 `try/catch`：隐私模式 / 配额满不能把页面弄白
- 写盘失败时仍保留**内存副本**，同一会话内刚加的生词不会当场消失
- 存坏的 JSON 不丢、只 console.warn —— 它可能是用户几个月的进度

### 5.2 IndexedDB（`idb.js`）

只做 `get / put / del / all` 四件事。两个 store：`materials`（用户教材）、`wordlists`（词表缓存）。

**为什么词表不放 localStorage**：一本词书解析后上千条，JSON 约 300KB，
而 localStorage 总共 5MB —— 存两三本就会把生词本一起拖下水。

## 6. Service Worker 缓存策略

| 资源 | 策略 | 理由 |
|---|---|---|
| 外壳（HTML/CSS/JS/目录/图标） | 安装时逐条 `cache.add` 预缓存 + 运行时 **NetworkFirst** | 只有几十 KB，必须离线可开；在线时又要保证拿到最新代码 |
| 词书原始文件（raw.githubusercontent.com） | **CacheFirst** + 上限 60 本 | 内容几乎不变，重下既慢又费流量；全预缓存会卡住安装 |
| 导航请求 | 失败时回退 `index.html` | hash 路由下刷新子页只能靠它 |

**外壳为什么从 CacheFirst 改成 NetworkFirst（2027-01）**：
CacheFirst 的隐含前提是「改任何 css/js 都必须同时升 `SW_VERSION`」。
实际做视觉重构时忘了升版本，SW 一直拿旧缓存 —— 工作区文件名都改了，
浏览器里看到的还是上一版设计，本地截图也骗人。这种坑不能靠自觉守。
现在同源资源先走网络、成功就顺手更新缓存，失败才读缓存：在线永远最新，离线仍可打开。
代价是每次在线打开多一次往返（外壳几百 KB），换来「改了就能看到」。

**缓存名仍带版本号**（`wordlens-shell-${SW_VERSION}`）：
它的作用从「刷新缓存的唯一手段」降级为「让旧缓存被清掉」，但仍须与
`package.json` 一致 —— `npm run check:sw` 守着。旧缓存不清会一直占存储，
且离线时可能读到几个版本前的内容。

**逐条 `cache.add` 而不是 `addAll`**：一条 404 就让整个安装失败的话，
用户会永远拿不到新版本，排查还特别难。现在单条失败只 `console.warn`。

## 6.1 版本戳（`js/version.js`）

没有构建步骤，浏览器读不到 `package.json` 的 version 与 git 信息。
所以 `scripts/stamp-version.mjs` 生成一份常量模块，供设置页显示
「版本 / 短 sha / 构建时间」并支持一键复制 —— 用户报「改了没生效」时，
这是判断他手上是哪一版的第一条线索。

改了 `package.json` 的 `version` 后必须跑 `npm run stamp`；
忘了跑会被 `npm run check:version` 与 `tests/structure.test.js` 拦下。

## 7. 哪些东西故意没做

| 没做 | 换成什么 | 为什么 |
|---|---|---|
| 构建步骤 | 直接 ESM + 手写 CSS | 没有组件编译需求；有构建就得维护 build 脚本与产物一致性 |
| 依赖管理 | 零运行依赖，vendor 放一个 SheetJS | 不装包就没有 lockfile 冲突、没有供应链风险 |
| 虚拟列表 | **分页（50 条/页）** + 书内筛词 | 最大的词书 2798 词，一次全渲染首屏要等、滚动也拖；虚拟列表要自己处理滚动高度与复用，分页用 20 行代码解决同一问题 |
| 真正的 SM-2 | 固定间隔档位表 | 备考场景不需要半年后提醒；固定档位可预测、好解释 |
