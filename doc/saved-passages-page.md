# 全局片段页（Saved Passages）

> 2026-12-26 新增。以前讲解中保存的片段（marks）只能在书详情页点「📑 Saved Passages」后按章查看，要逐本书打开。
> 现在侧栏多了「📑 Saved Passages」页，可以在一个地方查看、搜索、复习所有书的片段和笔记。
> 片段本身的保存、锚点算法、孤立（orphaned）处理没有变化，见 [explanation-marks/implementation.md](explanation-marks/implementation.md)。

## 1. 交互

页面分为左右两栏，高度等于窗口高度，**两栏各自滚动**，页面本身不会因为片段多而变得很长。

```
┌──────────────────────────┬────────────────────────────────────────────┐
│ 🕘 Recently saved     30 │ 书名 / 作者 · N passages in M chapters      │
│ LAST 7 DAYS              │ [Go to chapter…] [Reading order|Newest first]│
│▌The Psychology of …   43 │ [Collapse all] [🎲 Random review]            │
│  Dec 26                  │──────────────────────────────────────────── │
│ THIS MONTH               │ ▾ 7. Human Factors in Fraud            12   │
│  Pitch Anything       94 │   ┃ 片段…                                   │
│ NOVEMBER 2026            │ ▸ 8. …                                  9   │
│  Power                205 │                                            │
└──────────────────────────┴────────────────────────────────────────────┘
```

- **入口**
  - 侧栏「📑 Saved Passages」（`/passages`），在 Favorite Chapters 下面。
  - 书库（My Library）的网格视图和列表视图中，有片段的书会显示 `📑 N` 角标。点击角标会打开 `/passages?book={id}`，直接选中这本书。紧凑视图不显示角标。
- **顶部工具栏**
  - 搜索框：在服务器端搜索，大小写不敏感。匹配范围包括片段原文、笔记、章节标题、书名和作者。
  - 筛选标签：`All` / `With notes`（有笔记的）/ `⚠ Orphaned`（孤立的），每个标签显示对应数量。
  - 搜索和筛选**同时作用于两栏**：左栏只列出还有匹配片段的书，书后面的数字也变成匹配的条数。
- **左栏：书的列表**
  - 每本书一行，显示书名、片段数，以及最近一次从这本书保存片段的日期。
  - 按这个日期排序，最近保存过片段的书排在最前。按「Last 7 days / This month / 具体月份」分组。
  - 要找前段时间读的书时，只需要往下翻过**一本书一行**，不用再翻过最近那几本书的几十条片段。
  - 第一行固定是「🕘 Recently saved」，显示所有书中最新的 30 条片段。有搜索或筛选时，这一行变成「🔍 All matches」，显示全部匹配的片段（不限 30 条）。
- **右栏：选中那本书的片段**
  - 顶部很紧凑，只有两行：
    - 第一行：书名（过长时用省略号截断），后面跟作者、片段数、章节数和最近保存日期。
    - 第二行：章节目录按钮、`Reading order | Newest first` 切换、⊟ / ⊞（全部折叠 / 展开）、`☰ / ▤`（列表 / 卡片视图）、`🎲`（随机复习）。
  - 默认 `Reading order`（阅读顺序）：按 Part → 章节 → 片段在讲解中的位置排列，并按章节分段。
    - 每个章节标题可以点击折叠。滚动时章节标题固定在顶部（不透明背景、下边线，后面滚过的内容不会露出来）。
    - **章节目录按钮**（`≡ 当前章节 ▾`）：显示当前读到的章节，会随着滚动自动更新（取最后一个已滚到顶部的章节标题）。点击后弹出本书全部章节和每章的片段数，点某一章就跳过去（如果该章已折叠，会自动展开）。按 Esc 或点击菜单外部关闭。
    - ⊟ / ⊞：一键折叠或展开全部章节。全部折叠后，右栏就只剩一列章节标题和片段数，可以先看整体，再展开想看的章节。
  - `Newest first`：不分章节，最近保存的在前，每条上方显示章节名。这个选择在切换书时保留。
  - `🎲 Random review`：把右栏当前显示的片段打乱顺序，用聚焦对话框逐条看。选中某本书时就是复习这本书，选中「Recently saved」时就是复习最近的片段。
  - 选中的书记在 URL 里（`?book=`，用 replace 方式写入，不增加浏览历史）。所以点 `Jump to` 跳到书里之后，按浏览器的后退键会回到同一本书。切换书时，折叠状态重置，右栏滚回顶部。
- **两种视图：列表（☰）和卡片（▤）**，在右栏头部切换，选择记在浏览器里（`localStorage.savedPassagesCards`）。第一次打开时默认是列表。
  - **列表**：每条片段占一行，约 36px，一屏能显示十几条（卡片一屏只有 1–2 条）。
    - 一行的内容依次是：复选框、序号（书内按阅读顺序编号，切到 Newest first 时编号不变）、片段开头（单行，超出部分省略；很多片段以「十五、…」这样的小标题开头，正好当标题看）、📝（有笔记）、⚠（孤立）、日期。在「Recently saved」里还会显示「书名 · 章节」。
    - 鼠标悬停时，tooltip 显示片段前 300 个字。
    - 点击一行（或按 Enter）：打开聚焦对话框读全文和笔记，← / → 按列表顺序切换。
    - 键盘：↑ / ↓ 在行之间移动，空格勾选 / 取消。
  - **卡片**：每条片段完整显示，带操作图标（见下面「单条片段」）。跳转原文、删除这些操作在两种视图的聚焦对话框里都有。
- **勾选后复习**（列表视图）
  - 可以逐条勾选，也可以用章节标题前的复选框勾选整章（只选了一部分时显示 `–`）。
  - 有勾选时，头部下方出现一条提示栏：`N selected · ▶ Review selected · 🎲 Shuffle · Clear`。`Review selected` 按列表顺序用聚焦对话框逐条看选中的片段，`Shuffle` 打乱顺序看。
  - 勾选只对当前这本书（或「Recently saved」）有效。在两种视图之间切换时保留，切换到别的书时清空。
- 头部的 `🎲` 是 Random review 的图标按钮（tooltip 有说明），作用和以前一样：打乱右栏当前所有片段的顺序来复习。
- **单条片段**（复用 `MarkItem` 和 `PassageFocusDialog`，书详情页的「Saved Passages」弹窗也用同样的组件，所以两处外观和操作一致）
  - 原文**不用斜体**：中文没有斜体字形，浏览器只是把字硬拉斜，长段落很难读。左侧的彩色竖线已经能表明这是引文。
  - 点击原文：打开聚焦对话框，显示上下文和笔记，可以编辑笔记（Markdown）。上一条 / 下一条按右栏当前的顺序切换（也可以用键盘 ← / →）。对话框标题是「书名 · 章节」，随机复习时前面加 🎲。
    - 每切换一条，对话框都从顶部开始显示（序号、上文、原文开头），切换时也不会自动聚焦笔记框，所以 ← / → 可以连续使用。
    - 没有笔记的片段只显示「No note yet.」和 `✎ Add note` 按钮，点击后才展开笔记框，这样复习时原文占据主要空间。
    - 片段按讲解里的原格式显示（段落、列表、标题、加粗等）：打开时按章节取一次讲解，找到片段后显示它所在的完整段落 / 列表，以及前后各一个块，上下文淡色，片段本身高亮。若片段靠下，会自动滚到可视区约 1/4 处。孤立片段或找不到时，退回保存的纯文本（前后约 40 字）。保存的数据不变，所以旧片段同样生效。
  - 日期那一行的右端有三个小图标按钮，平时半透明，鼠标移到这条片段上（或键盘焦点在里面）时变清楚。触屏设备上始终清楚显示。每个按钮都有 tooltip，可访问名称仍然是原来的文字：
    - `↗` Jump to：跳到这本书，打开这一章的讲解，滚动到这段片段并闪烁高亮。孤立片段在这个位置显示 `↻` Re-link：跳到这本书，打开这一章并进入"选择新文字重新关联"模式。
    - `✎` Add note / Edit note：打开聚焦对话框并直接进入笔记编辑。
    - `🗑` Delete：确认后删除。如果是在聚焦对话框里删的，对话框会自动显示下一条（没有下一条就显示上一条，都没有就关闭）。如果一本书的片段删完了（或被筛选排除了），右栏回到「Recently saved」。
- **窄屏**（≤ 768px）：两栏上下排列，书的列表在上（最多占 35% 屏高）。

## 2. 设计决定

第一版是一个从上到下的长列表（可选按书分组）。实际使用时有 495 条片段，页面拉得很长，而且要找前段时间读的书，必须先翻过最近几本书的全部片段。所以改成了现在的两栏布局。下表中标「按最佳判断」的几项，是用户让我自行决定的。

| 问题 | 选择 | 理由 |
|---|---|---|
| 形式 | 左栏选书、右栏看这本书的片段，两栏各自滚动 | 跳过一本书只需翻过一行；页面高度固定，不会越拉越长；和书详情页里「Saved Passages」弹窗的左右布局一致 |
| 左栏排序 | 按每本书最近一次保存片段的时间，最新的在前 | 最近读的书最常回看；更早读的书也能按时间大致找到 |
| 左栏分组（按最佳判断） | Last 7 days / This month / 具体月份 | 书多时，月份标题可以当作时间刻度，快速翻到"那段时间读的书"；如果只排序不分组，长列表里没有参照 |
| 「Recently saved」入口（按最佳判断） | 保留在左栏第一行，作为默认视图，显示最新 30 条 | 刚记下的内容不需要先选书就能看到；限制 30 条，避免又回到长列表 |
| 右栏默认顺序（按最佳判断） | 阅读顺序，按章节分段并可折叠 | "整体回顾一本书"时，按书的结构看最自然；需要找刚记下的那条时，可以切到 Newest first |
| 选中的书放在 URL 里 | `?book=`，replace 方式写入 | 从书里返回时不会丢失位置；书库角标可以直接链接到某本书；切换书不会把浏览历史塞满 |
| 搜索 | 在服务器端做（与 `/favorites` 相同） | 片段原文可能很长（CLOB），不需要把所有书的全文都先下载到前端 |
| 有笔记 / 孤立的筛选、按书分组 | 在前端做 | 只是在已返回的结果上过滤和分组；在前端做还能给每个标签显示数量。495 条片段一次加载没有问题 |
| 跳回原文 | 扩展 `state.openExplanation`，增加 `anchor` / `relinkMark` | 书详情页原来就支持 `openExplanation` 深链（Reading History、Favorites 都在用）；阅读器本来就接受 `initialAnchor` / `relinkMark`，只需要把参数传过去 |
| 书库角标 | `BookDto` 增加 `markCount` | 和 `chapterCount` 用同样的方式一次查出所有书的数量，书库页不需要额外请求 |
| 右栏头部（第三轮） | 压缩成两行；章节跳转从原生下拉框改为「当前章节」按钮加弹出目录 | 原来的头部占了约 220px，一屏只剩一条片段；原生下拉框看不出当前在哪一章，也不方便先看整体再选 |
| 单条片段的操作（第三轮，按最佳判断） | 三个大按钮改成日期行右端的小图标，平时半透明，悬停时变清楚 | 205 条片段每条都有三个大按钮，既占空间，又和正文抢注意力；图标保留文字 tooltip 和原来的可访问名称 |
| 引文斜体（第三轮，按最佳判断） | 去掉，书内弹窗也一起去掉 | 中文斜体是浏览器硬拉斜的，长段难读；两处共用组件，保持一致 |
| 键盘快捷键 j / k（第三轮，按最佳判断） | 暂不做 | 聚焦对话框已经支持 ← / → 逐条看，覆盖了主要的复习场景；以后需要再加 || 列表视图（第四轮） | 增加「一行一条」的列表视图，和卡片视图并存，可以切换 | 片段普遍很长，卡片一屏只有 1–2 条，没法先浏览再挑选；列表一屏十几条，点开再读全文 |
| 默认视图（第四轮，按最佳判断） | 记住上次的选择，第一次是列表 | 进入一本书时，最常做的是先找、再读；喜欢卡片的用户切换一次之后就会一直是卡片 |
| 勾选复习（第四轮，按最佳判断） | 逐条或整章勾选，然后「Review selected」/「Shuffle」；切换书时清空 | 用户的说法是"在内容里选择，之后进行 review"；勾选跨书保留容易混乱，所以只在当前这本书内有效 |
| 列表里的操作（第四轮，按最佳判断） | 行内不放跳转、删除按钮，这些操作在聚焦对话框里做 | 保持一行一条、易于扫读；需要操作时点开就是全文，旁边就有这些按钮 || 数据库 | 不改 | 现有的 `explanation_marks` 表已经包含所有需要的字段 |
## 3. 接口

[ExplanationMarkController](../backend/src/main/java/com/bookscoreideas/controller/ExplanationMarkController.java) / [MarkService](../backend/src/main/java/com/bookscoreideas/service/MarkService.java)：

| 方法 & 路径 | 说明 |
|---|---|
| `GET /api/marks?bookId=&q=` | 所有书的片段（页面只用 `q`，按书分组在前端做），最近保存的在前。`bookId` 和 `q` 都是可选参数；书不存在或没有匹配时返回 200 `[]`。只用一次连接查询（[ExplanationMarkRepository.findRows](../backend/src/main/java/com/bookscoreideas/repository/ExplanationMarkRepository.java)），无论片段多少，查询次数都一样 |

`MarkDto` 新增两个字段（所有返回片段的接口都会带上）：

- `bookAuthor`：书的作者，没有时为空字符串。
- `partOrderIndex`：章节所在 Part 的序号，章节不属于任何 Part 时为 `null`。用于右栏按阅读顺序排序。

`BookDto` 新增 `markCount`：这本书的片段数。`GET /api/books`、`GET /api/books/{id}`、书单里的书、`/detail` 中的 `book` 都会带上这个字段。列表接口用 `countByBookIds` 一次统计所有书。

### 3.1 手机回传与「Recently deleted」（2026-12-29）

手机 App 上的标记修改会回传电脑（[mobile-app/two-way-marks-sync.md](./mobile-app/two-way-marks-sync.md)）：

- `MarkDto` 再增加 `anchorStale`（手机按旧版讲解生成的锚点，打开这一章时由 `useExplanationReader` 自动重新定位并写回）和 `source`（`desktop` / `phone`，手机上建的片段在列表和卡片里显示 📱）。
- 手机上删除的片段不会真删，进「Recently deleted」，不出现在本页任何列表、计数和导出中。页头右上角「🗑 Recently deleted」打开 [RecentlyDeletedDialog.jsx](../frontend/src/components/marks/RecentlyDeletedDialog.jsx)：每条可 Restore（下次同步回到手机）或 Delete forever，也可以全部清空；保留 30 天，之后由 `MarkTrashPurge` 自动删除。
- 接口：`GET /api/marks/trash`、`POST /api/marks/{id}/restore`、`DELETE /api/marks/{id}?permanent=true`、`DELETE /api/marks/trash`。在电脑上删除片段仍是直接删除，不进「Recently deleted」。

## 4. 前端

| 文件 | 内容 |
|---|---|
| [SavedPassagesPage.jsx](../frontend/src/pages/SavedPassagesPage.jsx) | 新页面：左栏书列表、右栏 `BookPane`（章节折叠、两种顺序、随滚动更新的当前章节）、`ChapterOutline`（章节目录弹出菜单）、`PassageRows`（列表视图）、`ChapterCheck`（整章勾选）、`SelectionBar`、`ViewToggle`、筛选、聚焦对话框、删除、跳转、随机复习 |
| [passageGroups.js](../frontend/src/components/marks/passageGroups.js) | 纯函数：`bookSummaries`（按书汇总并按最近保存排序）、`recencyBucket` / `bucketBooks`（时间分组）、`chapterGroups`、`byReadingOrder` |
| [App.jsx](../frontend/src/App.jsx) / [Sidebar.jsx](../frontend/src/components/Sidebar.jsx) | 路由 `/passages` 和侧栏入口 |
| [api.js](../frontend/src/api.js) / [queries.js](../frontend/src/queries.js) | `markApi.list({ q, bookId })`、`useMarks(params)`（使用 `keepPreviousData`，输入搜索词时列表不会闪空） |
| [MarkItem.jsx](../frontend/src/components/marks/MarkItem.jsx) | 新增可选参数 `source`，在原文上方显示出处；操作改为图标按钮（`IconButton`，`aria-label` 保持原文字） |
| [useExplanationReader.js](../frontend/src/pages/bookDetail/useExplanationReader.js) | 深链支持 `anchor`（定位到片段）和 `relinkMark`（进入重新关联模式） |
| [LibraryPage.jsx](../frontend/src/pages/LibraryPage.jsx) | `MarksBadge` 角标 |
| [passages.css](../frontend/src/styles/passages.css) / [library.css](../frontend/src/styles/library.css) | `.passages-*`、`.marks-source*`、`.book-marks-badge` |

## 5. 测试

- 后端：
  - `ReadingApiTest.savedPassagesAcrossBooks`：排序、按书筛选、按原文 / 笔记 / 作者搜索、新增字段。
  - `ReadingApiTest.historyListsDoNotQueryPerRow`：`/api/marks` 的查询次数不随条数增长。
  - `BookResponseTest.booksCountTheirSavedPassages`：列表、单本书和 detail 中的 `markCount`。
  - `ApiConventionsTest`：书不存在时返回 200 `[]`。
  - `JsonBindingTest`：`BookDto` 的字段顺序。
- 前端：
  - [SavedPassagesPage.test.jsx](../frontend/src/pages/SavedPassagesPage.test.jsx)：左栏按最近排序与分组、选书后按章节阅读顺序显示并写入 URL、折叠 / 展开、章节目录菜单（列出各章和数量，点选后当前章节随之更新）、列表视图（行、序号、📝 / ⚠ 标记）、卡片视图并记住选择、从列表打开对话框并按顺序切换、逐条 / 整章 / 空格勾选与 ↓ 移动、Review selected 只看选中的、切换书时清空勾选、Newest first、从 URL 打开某本书、筛选同时作用于两栏（选中的书被筛掉时回到 All matches）、Jump / Re-link 时传的导航参数、在聚焦对话框里编辑笔记并删除、按书随机复习、服务器端搜索。
  - [passageGroups.test.js](../frontend/src/components/marks/passageGroups.test.js)：时间分组的边界、书的排序、书内阅读顺序（含 Part）。
  - `BookDetailPage.behavior.test.jsx`：通过深链 `relinkMark` 打开重新关联模式。
