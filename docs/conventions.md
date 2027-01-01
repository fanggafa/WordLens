# 编码约定与协作规范

> 说「代码怎么写、测试怎么加、改动怎么提交」。
> 架构看 [architecture](architecture.md)，部署看 [deployment](deployment.md)，
> 版本号与分支命名看 [versioning](versioning.md)。

## 1. 代码风格

| 项 | 约定 |
|---|---|
| 语言 | 纯 JavaScript（ESM），**不引入 TypeScript** |
| 模块 | `export function` / `export const`；一个文件一个职责 |
| 注释 | 中文，**说「为什么」而不是「做了什么」**；踩过的坑要写进去 |
| 命名 | 文件 kebab-case（`fetch-catalog.mjs`）；函数 camelCase；常量 UPPER_SNAKE |
| 纯函数 | 计算放 `js/parse|lrc|srs|plan|drill|catalog.js`，副作用留视图层 |

### 1.1 不引入重量级依赖

当前**零运行依赖**（`dependencies` 为空，`devDependencies` 也为空）。
唯一第三方代码是 `vendor/xlsx.full.min.js`（WordLens 无法自己解析 xlsx）。

加依赖前先问三个问题：

1. 现有手段能不能做？（图表 → CSS + 内联 SVG；测试 → `node:test`）
2. 它会不会进首屏？（900KB 的库不应阻塞首屏）
3. 它能不能 vendor 一份而不装包？

### 1.2 换行符：一律 LF（`.gitattributes` 管住）

```gitattributes
* text=auto eol=lf
*.png binary
```

- 没有它时，`core.autocrlf=input` **只在提交时**转 LF，checkout 不转换
- 后果：在编辑器里存过的文件会一直 CRLF，下次碰巧改到它 git 就报
  `CRLF will be replaced by LF the next time Git touches it`
- 那条警告**本身无害**，但它意味着「同一份代码在不同机器上换行符不同」
- 二进制文件必须显式标 `binary`，否则会被当文本做换行转换、内容损坏

> 加完 `.gitattributes` 要跑一次 `git add --renormalize .`。

### 1.3 注释要写「为什么」

这个项目的注释标准参考：

```js
// 逐条 cache.add 而不是 addAll：一条 404 就让整个安装失败的话，
// 用户会永远拿不到新版本，排查还特别难。
```

而不是：

```js
// 遍历 SHELL 列表并缓存
```

后者读代码就知道了，没有任何信息量；前者是下次改动前唯一能看到的警告。

## 2. 测试

```bash
npm test            # node --test（默认发现 **/*.test.js），跑当前时区
npm run check:tz    # 在 UTC / 东八 / 西八各跑一遍
npm run verify      # 编码 + 目录 + SW + 多时区测试
```

| 约定 | 说明 |
|---|---|
| 框架 | Node 内置 `node:test` + `node:assert/strict`，**不装 vitest** |
| 位置 | `tests/*.test.js` |
| 对象 | 优先测**纯函数**与**回归路径**（曾经坏过的行为必须有测试守住） |
| 随机 | 不允许依赖 `Math.random`；需要时传一个定值伪随机函数 |
| 时区 | 不允许依赖运行机器的时区（见 2.1） |
| 数量 | 104 个用例（`npm test` 的输出是唯一准数，别信文档里记的） |

### 2.1 ⚠️ 不要写带时区偏移的绝对时刻

**2027-01 真实事故**：`tests/plan.test.js` 里写

```js
const at = (iso) => new Date(iso)
at('2027-01-01T07:30:00+08:00')
```

那条用例断言的是 `dayKey()` 返回 `'2027-01-01'`。开发机在北京，成立；
**GitHub Actions 的 runner 是 UTC**，同一个时刻是 `2026-12-31T23:30`，返回 `'2026-12-31'`。

结果：本地 104 个用例全绿，CI 的「单元测试」**连红四次**，
而报错读起来像「`dayKey` 实现写坏了」—— 实际是测试写错了。

```js
// ✅ 用本地时间分量造日期：任何时区下期望值都相同
const at = (y, m, d, h = 9, min = 0) => new Date(y, m - 1, d, h, min)
at(2027, 1, 1, 7, 30)   // 「本地 1 月 1 日 7:30」，与机器时区无关
```

**凡是断言的量能拆到「日期 / 小时」层面的，一律用本地分量造。**
只有纯粹的毫秒差值计算（如 `srs` 的 `now + interval * DAY`）可以用绝对时刻，
因为它与日历无关。

两道防线：

1. 本地 `npm run verify` 里的 `check:tz`（UTC / Asia/Shanghai / America/Los_Angeles 各跑一遍）
2. CI 的「单元测试」步骤本身也跑这三个时区

> 单跑一个时区永远发现不了这类问题 —— 开发机和 runner 恰好在不同时区。
> 而这类红**只看得到 CI 红、看不到本地红**，极易被误判为环境问题而重跑覆盖。

### 2.2 不要把「数量」写进文档当事实

文档里的用例数会漂。写了就要有人改，没人改就变成错的。
需要准确数字时**跑一次**，不要引文档。

### 2.3 防御性测试：先证明它真的会红

新增守卫类测试时，故意把对应代码改坏，确认测试会失败，再改回来。
否则很容易写出「看起来守着、实际什么也没守」的断言。

### 2.4 源码级断言要避开两个陷阱

**① 注释会骗过断言**

```js
// ❌ 注释里也写着 margin-top: auto 时，误判通过
expect(src).toMatch(/margin-top:\s*auto/)
// ✅ 绑定到选择器，要求出现在这条规则的花括号内
expect(src).toMatch(/\.qcard__meta\s*\{[^}]*margin-top:\s*auto/)
```

**② 样式块会骗过断言**

`.vue` 里同一个类名会出现两次（模板一次、`<style>` 里一次）。
扫 `.js` 文件时没有这个问题，但扫 `index.html` 这种含 `<style>` 的文件时会。
断言「模板里有这个类」时，先问自己「这个字符串在样式里有没有同名规则」。

## 3. 提交与 PR

`main` 分支**开启保护**，直推会被拒（`GH006`）。完整流程：

```bash
# 1. 从最新 main 开分支
git checkout main && git pull
git checkout -b feat/你的改动

# 2. 改代码，本地跑全量校验（任一失败都不要提交）
npm run verify

# 3. 升版本号：显式指定本次类型
npm run next-version -- --write --type feat

# 4. 版本号与改动同一条提交
git add package.json sw.js 你的改动文件
git commit -m "feat: 一句话说明改了什么"
git push -u origin feat/你的改动
```

> **版本号必须和改动同一条提交**，不要单独提一条 `chore: 版本号 vX.Y.Z`：
> 那条提交没有信息量，只是把「这次发布是哪个版本」多记一遍 ——
> 而 tag 和 PR 标题已经记了。看 `git log` 时它只是噪音。
>
> ⚠️ 改了 `package.json` 的 `version` 就必须改 `sw.js` 的 `SW_VERSION`，
> 否则 `npm run check:sw` 会红。这不是形式主义：缓存名不变，用户就拿不到新 JS。

### 3.1 不要 `git add -A`

`data/catalog.json` 是生成物、`icons/` 也可能会变，还有 `.files.json` 这种中间缓存。
每次 add 前先 `git status --short` 看一眼，**按文件名逐个 add**。

### 3.2 分支命名

| 前缀 | 用于 | 版本位 |
|---|---|---|
| `feat/` | 新功能 | MINOR |
| `fix/` | 修 bug | PATCH |
| `docs/` | 文档 | PATCH |
| `chore/` | 工程配置、依赖、脚本、CI | PATCH |
| `refactor/` | 重构，行为不变 | PATCH |
| `style/` | 格式、样式，不改逻辑 | PATCH |
| `perf/` | 性能 | PATCH |
| `test/` | 只改测试 | PATCH |
| `content/` | 词库目录 / 学习路径 / 内置课文内容 | PATCH |

格式 `<类型>/<小写连字符描述>`，**只用 ASCII**（`feat/weak-item-drill` ✓，`feat/薄弱项` ✗）。
完整规则见 [versioning](versioning.md)。

### 3.3 PR 正文用模板

`.github/pull_request_template.md` 会在新建 PR 时自动填进正文（5 个板块）。

⚠️ **只放 HTML 注释的板块，成品里是空白的** —— 看不出是「不适用」还是「忘填了」。
所以占位提示统一用 `>` 引用块，不用 `<!-- -->`。

⚠️ **改模板的 PR 里看不到新模板**：GitHub 只从**默认分支**读模板。
合进 `main` 之后**下一个** PR 才生效，这不是没改成功。

### 3.4 CI 状态检查

两个 check 必须全绿：`检查与测试 (20.x)`、`检查与测试 (22.x)`。

单人仓库必须关掉 **Require approvals**（GitHub 不允许自己批自己）：

| 选项 | 设置 |
|---|---|
| Require a pull request before merging | ✅ 开 |
| Require approvals | ❌ 关（或 0） |
| Require status checks to pass | ✅ 开（选两个 `检查与测试`） |
| Require branches to be up to date | ✅ 开 |

合并后自动：CI 再跑一遍 + `Deploy to GitHub Pages` 部署（约 1 分钟）。

## 4. 提交前检查清单

`npm run verify` 依次执行，**任一失败都不要提交**：

```
编码检查 → 词库目录校验 → Service Worker 校验 → 全部测试
```

UI 改动还应该在浏览器里把宽度切到 **375px** 看一眼（含深色模式）。

## 5. 两个编码陷阱（本项目已踩）

### 5.1 编码守卫（`npm run check:encoding`）

扫描所有被 git 跟踪的文本文件，四类问题：

| 类型 | 说明 | 严重性 |
|---|---|---|
| 非法 UTF-8 字节序列 | 文件已损坏 | ❌ 阻断 |
| U+FFFD 替换字符 | 曾以错误编码解码，信息不可逆丢失 | ❌ 阻断 |
| 疑似乱码 | **合法 UTF-8 但中文是乱码**（最隐蔽） | ❌ 阻断 |
| UTF-8 BOM | 项目约定不用 BOM | ⚠ 提醒 |

第三类靠「常用汉字占比」启发式：正常中文里「的了是在我有和就」等高频字
通常占 CJK 字符的 8%～20%，而 GBK 误解码产生的乱码几乎为 0%。

**`vendor/` 和 `*.min.js` 不扫**：第三方压缩产物里本来就有 U+FFFD 这类字符，
它不是我们写的，报出来只会逼人去「修」引用的库。

### 5.2 PowerShell 里改文件的坑

| 陷阱 | 后果 | 做法 |
|---|---|---|
| `Set-Content -Encoding utf8` | **会写 BOM**，`JSON.parse` 报 `Unexpected token '\uFEFF'` | 读取时先 `replace(/^\uFEFF/, '')`；写文件用 write 工具 |
| `node -e "..."` 里带引号或中文 | PowerShell 吞引号、破坏 CJK | **写成 `.mjs` 文件再 `node scripts/x.mjs`** |
| 字符串替换里含 `;` `(` `)` | 被当命令分隔符执行 | 用精确的脚本或直接用编辑工具 |
| 管道过滤输出时只留汇总行 | 漏掉 `Unhandled Errors` / `stderr` | 先看完整输出，再过滤 |

## 6. 一个必须记住的网址：GitHub API 配额

未认证的 GitHub REST API 是 **60 次/小时**，`/git/trees?recursive=1` 很容易撞 403。
`scripts/fetch-catalog.mjs` 因此优先用 `ungh.cc`（不限速的镜像），
失败才回退到 GitHub REST（可用 `GITHUB_TOKEN` 环境变量提升配额）。

> 碰 403 时不要反复重试 —— 先看 `/rate_limit`，配额用完只能等重置或用 token。

## 7. 报告布局结论时必须说明视口宽度

**这个坑很贵：同一份代码在两个宽度下结论完全相反。**

| 视口宽 | 结论 |
|---|---|
| 375px | 「6 列刚好占满」 |
| 1024px | 「右边空出 90px 还能放一个」 |

所以：

1. 任何布局结论必须带宽度。❌「对齐了」→ ✅「375px 下无横向溢出（内容宽 343/343）」
2. 改布局时按多宽度验证：`[320, 360, 375, 390, 414, 768, 1024, 1440]`
3. 本项目主基准是 **375×667**（iPhone SE/8 逻辑像素，当前最小主流机型），
   文档里写具体 px 结论的地方默认是这个宽度，并应显式标注
4. 改大屏样式后要**证明**手机档没变（截图逐字节比对），不能靠推断

### 7.1 固定尺寸 vs 响应式

| 写法 | 窄屏 | 宽屏 |
|---|---|---|
| `repeat(6, 45px)` 固定列数 | 刚好 | **留白** |
| `repeat(6, 1fr)` 均分 | **chip 被压窄溢出** | 填满 |
| `repeat(auto-fill, 45px)` | 自动少列 | 自动多列 |
| **`flex-wrap` chip 流** | 自动折行 | 内容宽即止 |

选哪个要写清理由，而不是只在一个宽度下试。

> 分类格已经是**一列编号条目**（`grid-template-columns: 34px minmax(0,1fr) auto`），
> 不再是两列卡片网格 —— 但 `minmax(0,1fr)` 里的那个 `0` 仍然必须写：
> 分类名最长 12 个汉字，写 `1fr` 时它会把中间列撑破，右侧「328 本」被推出屏幕。

### 7.2 字号与点击区：手机优先产品的硬指标

这些是**阈值**，不是偏好。低于它就属于「看不清 / 点不准」，不能靠「我觉得还行」放行。

| 层级 | 下限 | 典型元素 |
|---|---|---|
| 正文 | **16px** | 词条、按钮、输入框、列表标题 |
| 次级正文 | **14px** | 词表释义、说明文字 |
| 元信息 | **12px** | 音标、计数、标签、时间轴 |
| 点击区高度 | **44px** | 所有按钮、图标钮、分页钮 |

两条踩过的具体教训：

1. **输入框必须 ≥ 16px**。iOS Safari 对 `< 16px` 的输入框会在聚焦时自动放大整页，
   用户得手动缩回去 —— 这就是「一搜就跳」的根因，不是错觉。
2. **「次要按钮」不等于「可以点不准」**。`btn--sm` 曾写 38px、`icon-btn` 曾写 40px，
   六个手机尺寸实测全部低于 44px 下限。视觉分量可以小，命中区不能。

验证方法（不要用肉眼，要量）：

```js
// 在 320 / 360 / 375 / 390 / 414 / 430 六个宽度下各跑一次
[...document.querySelectorAll('.btn, .icon-btn, .pager__move')]
  .filter((el) => el.offsetParent !== null && el.getBoundingClientRect().height < 44)
```

> 判定阈值要**按层级分开**。只分「正文 / 元信息」两档时，15px 的释义会被 16px 的正文阈值
> 判成不合格，50 行各报一次 —— 误报比漏报更浪费时间。

## 8. 同一份 UI 不要在多个页面各写一遍

判断标准：同一段 DOM 在 ≥2 处出现、且结构一致，就该抽。

本项目已有的共享件：

| 件 | 覆盖场景 |
|---|---|
| `openWordSheet()` | 词表、卡片模式、课文点词 —— 三个入口同一个词条弹层 |
| `escapeHtml()` / `tokenize()` | 所有 HTML 拼接 |
| `openSheet()` / `confirmSheet()` | 所有弹层 |
| `emptyState()` / `skeleton()` | 空态与加载态 |
| `speak()` / `describeMediaError()` | 语音与录音错误文案 |

抽的时候顺手删掉旧写法，否则下一个人会改错地方。

## 9. 文档同步要求

**每次变更都要同步对应文档** —— 文档与代码对不上，比没有文档更糟。

| 变更类型 | 要更新 |
|---|---|
| 新增/移除页面与路由 | PRD §3、README 功能表、architecture §3.3 |
| 交互规则变化 | PRD 对应章节 |
| 存储键变化 | PRD §6、architecture §5 |
| 新增脚本 / npm 命令 | README 命令表、conventions §4 |
| 目录数 / 词书数变化 | PRD §3.1（数字由 `data/catalog.json` 决定，改前先跑 `npm run catalog`） |

**不要把内容全塞进 README**：README 只放门面与导航，实现细节进 architecture，
需求进 PRD，规范进本文档。

## 10. CSS 注释里不要写 `var(--x)` 形式的变量

有些项目会给这类引用加全量扫描测试。本项目暂未加，但约定先立着：
如果你在注释里举例一个已删除的变量名，将来加守卫时会把它当成真引用报错。
用文字描述，或写成不匹配 `var()` 的形式。

## 11. 多行文本不要放进居中容器（2027-01 踩坑）

**现象**：词条卡背面的释义三行，左边缘锯齿状，长短不一。

**原因**：`.flip__face` 为了词头居中写了 `text-align: center`，而释义是按
`num. 第十四` / `n. 第十四；…` / `adj. 第十四的` 分了三行 ——
**每一行各自居中**，行长不同时左缘必然参差。

用户的原话是「看着很难受」，这不是审美问题：参差的左缘让人找不到起点，
读第二行时要重新定位。

**修法：拆成义项网格，词性一列、释义一列。**

```css
.senses {
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr);
  align-items: baseline;
  text-align: left;
}
.sense { display: contents; }   /* 关键：让每行的两个 span 落进父级 grid 的两列 */
```

三个容易漏的点：

| 要点 | 漏了会怎样 |
|---|---|
| `.sense { display: contents }` | 每个 `.sense` 自成一行，两列对齐失效 |
| 列宽用 `max-content` | 换词时间隔跟着变（`n.` 与 `adj.` 宽度不同），对齐「跳」 |
| 外层显式 `width: 100%` | 父级是 `flex + align-items: center`，网格收缩到内容宽，整块又居中 |

**通用结论**：只要文本会有多行、且行与行之间存在结构关系（词性 / 序号 /
标签 + 内容），就不能靠 `text-align` 对齐 —— 那只能对齐「行内」，
跨行必须靠布局（grid / flex 列）。
