# 版本号与分支命名规范

> 本文是**版本号、分支命名、发版**三件事的唯一真相。
> [conventions](conventions.md) 只留速查表并指回这里，避免同一套规则拄两遍、改一处漏一处。

规则参考 [SemVer 2.0.0](https://semver.org/lang/zh-CN/) 与
[Conventional Commits](https://www.conventionalcommits.org/zh-hans/)，
但按本项目实际形态做了删改 —— 原规范假设的东西这个仓库没有，硬套只会得到一份没人执行的文档。

---

## 一、版本号

### 1.1 格式

```
主版本号.次版本号.修订号
MAJOR.MINOR.PATCH
```

不带前缀 `v`（`package.json` 里写 `1.0.0`），展示给人看时才加。
不用预发布后缀与构建元数据：本项目没有多环境灰度，每次合并就是一次正式发布。

### 1.2 什么时候递增哪一位

**一次 PR 合并 = 一次发布。** 判定依据是这个 PR 里**所有提交的类型**，
多位同时命中时**取最高位**。

| 提交类型 | 版本位 |
|---|---|
| `type!:` 或 `BREAKING CHANGE:` 脚注 | **MAJOR** |
| `feat` | **MINOR** |
| 其余全部（`fix` `docs` `chore` `refactor` `style` `perf` `test` `content`） | **PATCH** |

递减归零：升 MINOR 时 PATCH 归零（`1.4.7` → `1.5.0`，**不是** `1.5.7`）。

### 1.3 「其余全部 PATCH」—— 本规范最关键的改写

Conventional Commits 的对照表里，`docs` / `style` / `refactor` / `test` / `chore`
标的是「**不触发**版本变更」。本规范**不采用**。

因为两者描述的发布粒度不同：对照表假设「每个提交都可能单独发版」，
标「不触发」的提交干脆不进发布；而本项目是「一个 PR 合并 = 一次发布」，
PR 里只要有一个提交，这次发布就真实发生了。此时「不触发」会导致：

- **两个不同的发布共用同一个版本号**，直接违反 SemVer 的「同一版本号不得重复发布」；
- 用户装到的两个不同状态无法区分，出问题没法定位。

> **PATCH 是地板。** 任何合并都至少升 PATCH，`docs` 不例外。
> 「不触发」在这里被解释为「不触发 MINOR/MAJOR」，而非「不升版」。

### 1.4 不要手算

```bash
npm run next-version                          # 只打印推算结果
npm run next-version -- --write               # 写回 package.json
npm run next-version -- --write --type feat   # 还没提交时显式指定类型
```

**推荐始终带 `--type`**：改完代码、还没提交时 `main..HEAD` 是空的，脚本推不出类型。

脚本输出的是**绝对值**（从基线版本算到哪个版本），不是「在当前文件上加一级」。
所以 `--write` 之后反复跑结果恒定，不会又升一级。

> ⚠️ **改完 `package.json` 必须同步 `sw.js` 的 `SW_VERSION`**。
> 不一致时 `npm run check:sw` 直接红。这条不是格式要求：
> 缓存名不变，用户就永远拿到旧 JS。

#### 幂等的前提：改动与版本号在同一条提交

版本号的基础是「最近一条改过 `package.json` 的提交」。如果你先写了版本号提交，
后面又追加了新提交，那么新提交就落在基线之后，会被当成「待发布」而再升一级。

**教训：版本号要等改动全部定稿后再写。** 中途写了、后面又追加，就得再升一级 ——
否则 tag 上的版本号与实际改动的量对不上。

### 1.5 打 tag

合并后**在 `main` 上**打附注标签：

```bash
git tag -a v1.0.5 -m "v1.0.5：一句话说明"
git push origin v1.0.5     # 一次多个：git push origin --tags
```

用 `-a` 而不是轻量标签：附注标签是独立 git 对象，`git show v1.0.5` 能看到这次发布讲了什么。

#### tag 必须打在「版本号真正变更」的那条提交上

不是「随便一个 main 上的提交」。`v1.0.4` 应该指向把 `package.json` 改成 `1.0.4`
的那一次提交，这样 `git checkout v1.0.4` 拿到的就是那一版的真实代码。

检查方法（不需要登录，也不依赖 GitHub API）：

```bash
# 每个 tag 指向的提交里，package.json 的版本号是否与 tag 名一致
for t in $(git tag); do
  sha=$(git rev-list -n 1 "$t")
  echo "$t -> $(git show "$sha:package.json" | grep -m1 '\"version\"')"
done
```

#### 现有标签（已补打）

| tag | 版本 | 内容 |
|---|---|---|
| `v1.0.0` | 1.0.0 | 首个可运行版本 |
| `v1.0.1` | 1.0.1 | Pages 部署自动开启 |
| `v1.0.2` | 1.0.2 | 本地端口改为 5387 |
| `v1.0.3` | 1.0.3 | Pages 顺序坑写入文档 |
| `v1.0.4` | 1.0.4 | 修 CI 时区依赖 + 多时区守卫 |
| `v1.0.5` | 1.0.5 | 补 tag 规则文档 |
| `v1.1.0` | 1.1.0 | 换骨架：纸面词典；居中模态；版本戳；释义对齐 |

> **前五个是「事后补打」的，但日期未失真**：`v1.0.0`~`v1.0.4`
> 全部是 2027-01-01 当天完成并推送的，补打时机器时间也是当天。
> 这也是补打可接受的前提 —— 若历史版本跨了几个月，补打出来的 tag 日期是假的，
> `git describe` / `git log --date-order` 之类会被误导，那种情况就不要补。

> `scripts/next-version.mjs` **刻意不用 `git describe`** —— CI 是 `fetch-depth: 1` 的浅克隆，
> 没有 tag 历史，`git describe` 必失败。

### 1.6 版本号出现在哪里

| 位置 | 内容 | 谁能改 |
|---|---|---|
| `package.json` 的 `version` | 唯一真值 | `npm run next-version -- --write` |
| `sw.js` 的 `SW_VERSION` | 必须与上面一致 | 手动同步（有检查守着） |
| git tag | `vX.Y.Z` | 合并后手打 |

**禁止**在源码里硬编码版本字符串。`tests/structure.test.js` 会拦住 `SW_VERSION` 漂移。

---

## 二、分支命名

### 2.1 格式

```
<类型>/<简短描述>
```

- 全小写，单词之间用 `-` 连接
- **只用 ASCII**：不用中文、空格、下划线、大写
- 描述 2~4 个词，能认出做什么即可

```
feat/dark-mode-cards      ✓
fix/lrc-multistamp        ✓
docs/version-spec         ✓
Feat/DarkMode             ✗ 有大写
feat/dark_mode            ✗ 有下划线
feat/深色模式              ✗ 有中文
```

### 2.2 类型前缀

| 前缀 | 用于 | 对应 commit 类型 |
|---|---|---|
| `feat/` | 新功能 | `feat` → MINOR |
| `fix/` | 修 bug | `fix` → PATCH |
| `docs/` | 只改文档 | `docs` → PATCH |
| `chore/` | 构建、依赖、脚本、CI | `chore` → PATCH |
| `refactor/` | 重构，行为不变 | `refactor` → PATCH |
| `style/` | 格式、样式，不改逻辑 | `style` → PATCH |
| `perf/` | 性能优化 | `perf` → PATCH |
| `test/` | 只改测试 | `test` → PATCH |
| `content/` | 词库目录 / 学习路径 / 内置课文内容 | `content` → PATCH |

> `content/` 是本项目特有的：词库是产品的一等公民，
> 一次「重生成目录、补一本示例课文」既不是 feat 也不是 fix。

### 2.3 分支生命周期

```
main ──┬── feat/xxx ──► PR ──► merge commit ──► 删除分支
       │
       └── （永远只有 main 这一条长期分支）
```

- `main` 受保护，**不能直接 push**（报 `GH006`）
- 合并方式 **merge commit**（保留分支上的原始提交）
- **远端分支不会自动删**，合并后手动删

### 2.4 为什么不设 `release/` 和 `hotfix/`

上游这两个分支服务于「多环境、分阶段测试」的团队。本项目没有测试环境、
没有并行发布、只服务最新版 —— 硬引入只会得到一条没人走的分支。

---

## 三、提交信息

### 3.1 格式

```
<type>(<scope>): <subject>
```

- `type` 必填，见 2.2
- `scope` 选填：`ui` / `vault` / `reader` / `pwa` / `data`
- `subject` 必填，**中文**，不加句号
- 正文写「为什么」，尤其是踩过的坑

```
feat(vault): 卡片模式支持键盘切词
fix(reader): 换句时释放麦克风
fix(pwa): 修复外壳缓存不随版本更新
content: 重新生成词书目录（上游新增 7 本）
```

### 3.2 提交信息的真正读者

不是「让规范好看」，而是**半年后排查问题的自己**。
只写「修复 bug」等于没写。

---

## 四、发版流程

1. 分支上完成改动，跑 `npm run verify`
2. `npm run next-version -- --write --type <类型>`
3. 同步 `sw.js` 的 `SW_VERSION`
4. 版本号与改动**同一条提交**
5. 提 PR → 两个 check 全绿 → merge commit
6. 确认合并已进 `main`，再 `git tag -a vX.Y.Z`
7. 删本地与远端分支

### 发布前检查清单

| # | 检查 | 怎么验 |
|---|---|---|
| 1 | 版本号按类型递增 | `npm run next-version` 输出「已经是最新」 |
| 2 | `SW_VERSION` 一致 | `npm run check:sw` |
| 3 | `verify` 全绿 | 本地跑一遍，别只信 CI |
| 4 | 破坏性变更标了 | 有 `BREAKING CHANGE` 才是 MAJOR |
| 5 | 合并后打了 tag | `git tag -l 'v*' \| tail -1` |
