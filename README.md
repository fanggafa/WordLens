# 词镜 WordLens

> 手机优先的英语词库 PWA · 967 本词书 · 点读 · 跟读 · 听写 · 短写 · 间隔复习 · 纸面词典主题

- 形态：纯静态 HTML/CSS/JS（ESM），**无构建、零运行依赖、无后端、无账号、无 API Key**
- 词库：19 个分类 / **967 本词书**（数据源 lilinji/English，按需拉，**不打包进仓库**）
- UI：**纸面词典**（衬线词头 + 朱墨双色 + 顶部索引条 + 编号条目）；
  面板与弹层保留半透明毛玻璃材质，完整深色模式 + `@supports` 降级
- 可部署到任意静态托管；已带 GitHub Pages 工作流
- **线上地址：[https://fanggafa.github.io/WordLens/](https://fanggafa.github.io/WordLens/)**

> ⚠️ **必须带 `#` 访问子页**：GitHub Pages 不支持 rewrite，
> `https://fanggafa.github.io/WordLens/vault` 这种地址一定 404，
> 正确形式是 `https://fanggafa.github.io/WordLens/#/vault/c05/c05-001`。
> 根地址不带 `#` 是正常的（它直接返回 `index.html`）。

> **装到手机桌面**：iPhone 用 **Safari** → 分享 → 「添加到主屏幕」；
> Android 用 **Chrome** → 菜单 → 「安装应用」。装完是全屏、可离线。
> 详细步骤与坑见 [deployment](docs/deployment.md#安装到手机桌面)。

---

## 快速开始

```bash
npm run dev      # http://127.0.0.1:5387（零依赖静态服务器）
```

| 命令 | 作用 |
|---|---|
| `npm run dev` | 本地预览（127.0.0.1:5387；端口被占时用 `PORT=xxxx npm run dev`） |
| `npm test` | `node --test`，不需要安装任何包 |
| `npm run verify` | **提交前跑这个**：编码 + 目录 + SW + 多时区测试 |
| `npm run catalog` | 重生成 `data/catalog.json`（上游增书时用） |
| `npm run icons` | 重生成 PWA 图标 |
| `npm run check:encoding` | 编码守卫（防中文被写坏） |
| `npm run check:catalog` | 词库目录 / 学习路径结构校验 |
| `npm run check:sw` | Service Worker 校验（版本号 + 预缓存清单） |
| `npm run stamp` | 生成 `js/version.js`（版本 / 短 sha / 构建时间，改版本号后要跑） |
| `npm run check:version` | 校验 `js/version.js` 与 `package.json` 一致 |
| `npm run check:tz` | 在 UTC / 东八 / 西八各跑一遍测试（防「本地绿 CI 红」） |
| `npm run next-version` | 按提交类型推算下个版本号（见 [versioning](docs/versioning.md)） |

环境要求：Node.js ≥ 18。**无需 `npm install`**（没有任何依赖）。

---

## 功能一览

| Tab | 说明 |
|---|---|
| **词库** | 分类 → 词书 → 词表；书内筛词；全局搜词书；词条弹层；**卡片模式** |
| **点读** | 子 Tab：新概念 / 我的教材；课文页支持**跟读录音** 与**句型 / 听写 / 短写** |
| **今日** | 四级路径（入门→基础→进阶→高阶）；每日一课；完成推进 + 连续天数 |
| **生词** | 生词本（带来源标签）；SM-2 简化间隔复习；听写错词本 |

### 词库与卡片模式

- 词表释义一行截断，点开看完整释义 / 音标 / 例句
- **卡片模式**：大卡片正面英文 → 点翻面看音标 + 释义；上/下一词；
  键盘 `←` `→` 切词、`空格`/`回车` 翻面
- 发音用浏览器 `speechSynthesis`，无音频文件依赖
- 加入生词本会写入 `source`（词书 / 课文），生词页显示来源标签

### 点读与跟读

- **新概念**：按课号拉公开资源的 LRC + MP3（地址可在设置里换）
- **内置示例课文**：不依赖网络，保证四条练习链路永远能验
- **我的教材**：导入自有正版 `.mp3` + 同名 `.lrc`，存 IndexedDB，点句播放、点词查词
- **跟读**：点句 → 听原音 → 录音 → 停止回听；录音只存内存，刷新即清，不上传

### 句型 / 听写 / 短写

- **句型**：从本课句子启发式抽 3～5 条带 `____` 的模板；听模板、口头替换、勾「练过」
- **听写**：抽 5～8 个实词，听 TTS 再拼写；即时判对错；错词入错词本，可加入生词本
- **短写**：1 道造句 + 1 道 40～60 词小作文；草稿按课存本地；
  「复制批改提示词」粘给 DeepSeek / ChatGPT 即可批改

### 今日学习

1. 四阶段路径（`data/path.json`）：入门 → 基础 → 进阶 → 高阶
2. 每天显示当前阶段一课 + 建议记词数 + 阶段进度
3. 三个入口：开始今日课文 / 今日练习 / 今日短写
4. 「完成今日」推进一课并累计连续天数（**同一天重复点不刷天数**）
5. 底部可手动「选择起点阶段」

---

## 文档索引

文档按职责拆分，**不要把内容全塞进 README**：

| 文档 | 职责 |
|---|---|
| [PRD](docs/wordlens-PRD.md) | 需求规格、功能边界、明确不做的项、验收标准 |
| [architecture](docs/architecture.md) | 目录结构、数据流、纯函数边界、存储、SW 策略 |
| [conventions](docs/conventions.md) | 代码风格、测试要求、提交与 PR 流程、编码守卫 |
| [deployment](docs/deployment.md) | 部署、HTTPS 限制、PWA 安装、故障速查 |
| [versioning](docs/versioning.md) | 版本号、分支命名、发版流程 |

**改动前的必读顺序**：改交互 → PRD；改数据 → architecture §3；
改样式 → PRD §4；要提交 → conventions；要上线 → deployment。

---

## 项目结构

```
wordlens/
├── index.html              # 唯一 HTML（外壳：顶栏 + #view + TabBar）
├── css/
│   ├── glass.css           # 纸面词典：颜色 / 规则线 / 字体族 / 圆角集中在 :root
│   └── base.css            # 布局、排版、无障碍（不写材质）
├── js/                     # 16 个 ESM 模块（详见 architecture）
├── data/
│   ├── catalog.json        # 19 分类 / 967 词书的路径表（无词条）
│   └── path.json           # 今日学习四阶段
├── vendor/xlsx.full.min.js # SheetJS 0.20.3（按需加载）
├── icons/                  # PWA 图标（脚本生成）
├── scripts/                # 校验 / 生成脚本（Node .mjs）
├── tests/                  # node:test，零依赖
├── docs/                   # 见上方索引
├── sw.js                   # Service Worker
└── manifest.webmanifest
```

---

## 几个关键约定（速查）

| 项 | 约定 |
|---|---|
| **构建** | 没有构建。仓库根目录就是产物 |
| **路由** | hash（`#/vault/c05/c05-001`）；用真路径刷新必 404 |
| **词书数据** | 绝不入库；只存路径表 `data/catalog.json` |
| **加新的 js/css** | 必须同步 `sw.js` 的 `SHELL`，否则离线白屏（有测试） |
| **改版本号** | 必须同步 `sw.js` 的 `SW_VERSION`（有检查） |
| **测试** | `node:test`，不装 vitest；纯函数优先；**不许依赖机器时区**（沙箱：本地跑了绿、CI 可能红） |
| **主基准宽度** | 375×667；布局结论必须带宽度 |
| **注释** | 中文，写「为什么」，不写「做了什么」 |

**为什么这样定**：[architecture](docs/architecture.md) 与 [conventions](docs/conventions.md)
里有理由与踩坑记录。

---

## 常见问题

| 问题 | 答案 |
|---|---|
| 需要后端 / 登录吗 | 不需要。纯静态托管，数据全在本机 |
| 学习记录会丢吗 | 存在浏览器 localStorage，清缓存 / 换设备即丢失（无后端，属预期） |
| 能离线用吗 | 能。外壳全预缓存，拉过的词书也会缓存 |
| 词书打开失败 | GitHub raw 在中国大陆不稳。重试几次，或开代理 |
| 为什么默认课文打不开 | 新概念公开资源站已下线（实测 404）。内置示例可用，也可在设置里填自己的镜像 |
| 手机上跟读没声音 / 报错 | 麦克风需要 HTTPS。局域网 `http://192.168.x.x` 会被浏览器拒绝，用 Pages 链接 |
| 能商用吗 | 本项目仅供个人学习。词库内容遵循上游 CC BY-NC-SA 4.0 |

---

## 数据来源与声明

- 词库：[lilinji/English](https://github.com/lilinji/English)（CC BY-NC-SA 4.0，非商业）
- 新概念资源：`nce.mleo.site`（公开站点，**已下线**，仅作为默认值保留）
- 表格解析：SheetJS 0.20.3
- 内置示例课文为本项目自写，无版权问题
- 四级 / 星火 / 真题听力请自行购买正版后导入；本站只提供播放与点读能力

## 许可

代码 MIT；词库内容归上游及原版权方。
