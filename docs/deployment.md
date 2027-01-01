# 部署与 PWA

> 本项目**没有构建步骤**。仓库根目录就是可部署产物（除了 `tests/ docs/ scripts/`）。

## 1. 为什么不需要构建

`index.html` 直接用 `<script type="module" src="js/app.js">` 加载源码：

- 没有 JSX / TS / CSS 预处理，浏览器原生能跑
- 零依赖，不需要打包去重
- 代价：首屏会发多个小请求（约 20 个模块）。HTTP/2 下这是毫秒级开销，
  而 PWA 装到桌面后它们全部走 Service Worker 本地缓存

如果将来引入了需要编译的东西（比如 `.vue`），才需要补构建。

## 2. 本地预览

```bash
npm run dev          # http://127.0.0.1:5387
PORT=8080 npm run dev  # 端口被占时换一个
```

`scripts/serve.mjs` 是零依赖静态服务器（不用 python：Windows 上 `python` 命令常常不存在）。

> 默认端口是 **5387**，不是更常见的 5273/8080：那台开发机上 5273 已被另一个项目占着，
> 撞端口时报出的 `EADDRINUSE` 看起来像「服务器坏了」，实际只是端口冲突。
> 真需要换就用 `PORT` 覆盖，**不要改源码里的默认值** —— 改了之后看文档的人又对不上了。

### 2.1 麦克风与 Service Worker 的硬限制

两者都需要**安全上下文**：

| 访问方式 | Service Worker | 麦克风（跟读） |
|---|---|---|
| `http://localhost:5387` | ✅ | ✅ |
| `http://127.0.0.1:5387` | ✅ | ✅ |
| `http://192.168.x.x:5387`（手机同 Wi-Fi） | ❌ | ❌ |
| HTTPS（GitHub Pages） | ✅ | ✅ |

> 所以「手机连电脑局域网 IP 试跟读」是走不通的，浏览器会直接拒。
> 要真机验跟读，用 GitHub Pages 链接（或任意 HTTPS 隧道）。

## 3. 部署到 GitHub Pages

仓库已带 `.github/workflows/deploy-pages.yml`，合并进 `main` 就自动部署。

**当前状态：已部署** —— <https://fanggafa.github.io/WordLens/>

**一次性设置**（本仓库已做完，新仓库照做）：

1. 仓库 Settings → Pages → Source 选 **GitHub Actions**
2. 首次 push `main` 后，Actions 里会出现 `Deploy to GitHub Pages`
3. 地址是 `https://<用户名>.github.io/<仓库名>/`

### 3.1 先选 Pages Source，再推代码 —— 顺序不能反

实测走过的弯路（本仓库 run #1~#3 全部失败）：

| 顺序 | 结果 |
|---|---|
| 先 push、后开 Pages | 工作流报 `Get Pages site failed: Not Found`，改完设置也不会自动补跑 |
| 给 `configure-pages` 加 `enablement: true` 想自动开 Pages | 报 `Create Pages site failed. Resource not accessible by integration` —— 建 Pages 站点不是一个普通 `GITHUB_TOKEN` 能干的事 |
| **先在 Settings 里选 `GitHub Actions`，再 push** | ✅ |

> 开了 Pages 之后，已经失败的那次**不会自动重跑**。要么在 Actions 页点 **Re-run jobs**，
> 要么推一个空提交（`git commit --allow-empty -m "chore: 重新触发 Pages 部署"`）。
> 本项目用的是后者，所以 `main` 上会看到一条空提交 —— 它不是噪音，是当时唯一能触发的手段。

> `deploy-pages.yml` 里**已经去掉了** `enablement: true`，并在原处留了原因。
> 别再加回去：它错误信息指向 REST 文档，看起来像工作流写错，实际是权限边界。

### 3.2 部署内容是一份白名单

`deploy-pages.yml` 里只拷这些进 `_site`：

```
index.html  manifest.webmanifest  sw.js
css/  js/  data/  icons/  vendor/
```

`tests/ scripts/ docs/ .github/` 都不上 CDN。

### 3.3 为什么用 hash 路由（以及为什么不能改）

GitHub Pages **不支持 rewrite**：请求 `/vault` 时它去找 `vault` 这个文件，
找不到就是 404。hash 路由下服务器永远只看到 `index.html`，零配置就能上线。

> 直接后果：分享出去的链接必须带 `#`，例如
> `https://x.github.io/wordlens/#/vault/c05/c05-001`。
> 把 `#` 去掉的链接一定 404，这不是 bug。

### 3.4 子目录部署

因为所有资源引用都是**相对路径**（`css/glass.css`、`data/catalog.json`，
不带开头的 `/`），部署到 `https://x.github.io/wordlens/` 这种子目录直接可用，无需配置。

> 有测试守着：`tests/structure.test.js` 会报出任何 `fetch('/...')` 形式的绝对路径。

## 4. 安装到手机桌面

| 平台 | 步骤 |
|---|---|
| iPhone | **Safari** 打开 → 分享 → 「添加到主屏幕」 |
| Android | Chrome 打开 → 菜单 → 「安装应用」/「添加到主屏幕」 |

两件事容易被忽略：

- **iOS 只认 `apple-touch-icon`**，不认 manifest 里的 `icons`。缺了它桌面图标会退化成页面截图。
  已有测试和 CI 断言都守着这项。
- **iPhone 只能用 Safari**。微信 / Chrome for iOS 内建的是 WKWebView，
  「添加到主屏幕」出来的不是 PWA。

## 5. PWA 缓存策略

| 资源 | 策略 | 关键点 |
|---|---|---|
| 外壳（HTML/CSS/JS/目录/图标） | 安装时逐条预缓存 + 运行时 **NetworkFirst** | 单条失败只 warn，不阻断安装 |
| 词书原始文件（raw.githubusercontent.com） | **CacheFirst** + 上限 60 本 | 否则安装会吞几十 MB |
| 导航请求 | 失败时回退 `index.html` | hash 路由刷新子页靠它 |

### 5.0 为什么外壳是 NetworkFirst（2027-01 改）

首版外壳用的是 CacheFirst + 版本号换缓存名。它有个致命前提：
**改任何 css/js 都必须同时改版本号**，否则浏览器永远读旧缓存。

实际的代价是：改了整套视觉，本地截图却还是旧设计 —— 因为忘了升版本号，
SW 一直在拿 `1.0.5` 那份缓存。这个坑太容易踩，不能靠自觉守。

现在的分工：

- **同源资源**（HTML / CSS / JS / data）→ 先走网络，成功就顺手更新缓存；
  失败才读缓存。在线时永远是最新代码，离线时仍能打开。
- **词书源**（`raw.githubusercontent.com`）→ 仍是 CacheFirst。它内容几乎不变，
  每次重下既慢又费流量。

代价是每次在线打开多一次网络往返（外壳只有几百 KB），换来的是
「改了就能看到」。`SW_VERSION` 仍然保留，但作用降级为「让旧缓存被清掉」。

### 5.1 发版仍要换缓存名

缓存名是 `wordlens-shell-${SW_VERSION}`，而 `SW_VERSION` 必须等于 `package.json` 的
`version` —— `npm run check:sw` 会拦住不一致的提交。

即使有了 NetworkFirst，这条仍然要守：旧缓存不清会一直占着存储，
而且离线时会读到很久以前的内容。两种情况：

| 事故 | 现象 |
|---|---|
| cacheName 不变 | 旧缓存越积越多，离线时可能读到几个版本前的内容 |
| 词书缓存无上限 | 越缓越多，手机存储被吃满 |

### 5.2 验证发版真的生效

打开 DevTools → Application：

1. **Cache Storage** 里应该只有一个 `wordlens-shell-<新版本号>`
2. **Service Workers** 里状态是 `activated and is running`
3. 硬刷新一次，确认文件列表里变成了新版本

看不到新缓存名 = 没发出去（或浏览器还在用旧 SW，关掉所有标签页重开）。

## 6. 故障速查

| 现象 | 原因 | 处理 |
|---|---|---|
| 页面空白，Console 报 `Failed to fetch dynamically imported module` | 某个 js 文件 404 | 看 `sw.js` 的 `SHELL` 是否漏了新文件 |
| 改了代码刷新没变化 | Service Worker 在用旧缓存 | DevTools → Application → Unregister，或换版本号 |
| 分类页空白但控制台无错 | `data/catalog.json` 没进预缓存 | 跑 `npm run check:sw` |
| 词书一直转圈/失败 | GitHub raw 不可达（大陆常见） | 重试；多次失败开代理 |
| 卡片模式无法翻面 | `transform-style: preserve-3d` 被父层 `overflow:hidden` 阻断 | 看 `.flip` 的祖先有没有 `overflow` |
| 跟读按钮报错 | 非安全上下文 | 用 localhost 或 HTTPS |
| 深色下白底黑字发灰 | 固定深色容器里用了主题变量 | 固定背景区域内部的文字必须用固定色 |
| 部署后刷新 404 | 缺 rewrite | 本项目用 hash 路由，不应出现；检查链接是否丢了 `#` |

## 7. 回滚

Pages 部署没有版本目录。回滚 = 在 `main` 上 revert 那笔提交，再推一次。
大约 1 分钟后线上回到旧版。

> 用户的本地数据（生词本 / 进度）不会因为回滚丢失 —— 它们在 localStorage 里，
> 而回滚不会改存储键。
