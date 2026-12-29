# Android 阅读 App 方案

> 2026-12-28 起草，2026-12-29 第 0～7 步全部完成（真机界面待确认，见第 9 节）。目标：在 Android 手机上浏览本项目的书库（离线阅读），数据从电脑端导出后放到手机上。本文是分步实施的依据，每完成一步更新第 9 节的进度表。
> 2026-12-29 起，手机上也能新建、修改、删除讲解标记，并在同步时回传电脑（双向增量同步），设计与进度见 [two-way-marks-sync.md](./two-way-marks-sync.md)；本文相关各节已按它更新。

## 1. 目标与范围

**要做**（阅读为主）：

- 书架与书单（嵌套文件夹）浏览
- 书的部 / 章目录
- 章节讲解阅读（富文本 HTML）、讲解大纲
- 章节图片查看与缩放
- 显示电脑端已有的讲解标记（高亮片段）与笔记；在手机上划线、写 / 改笔记、删除标记，同步时回传电脑（[two-way-marks-sync.md](./two-way-marks-sync.md)）
- 手机本地的阅读状态：阅读进度、书签、深色模式、字号（**只存手机，不回传电脑**）
- 两种导入方式：手动传文件、局域网同步

**不做**：

- 标记以外的内容编辑（书、章节、讲解、书评、收藏、书单）
- 把手机上的阅读进度、书签、收藏同步回电脑（只回传标记）
- 书评查看、全文搜索（以后需要再加）
- iOS、上架应用商店

## 2. 技术选型

| 项 | 选择 | 理由 |
|---|---|---|
| App 框架 | **Capacitor** 包装 React + Vite 网页 | 复用 `frontend/src` 现成的阅读组件和样式（讲解 HTML、大纲、标记、图片查看），开发量最小；Android Studio、SDK 已装好 |
| 数据格式 | **复用现有迁移 ZIP（格式 v2）** | 已含书、部 / 章、讲解、图片、标记、书签、收藏、书单路径，后端无需改动，格式见 [migration-feature.md](../migration-feature.md) 第 4 节 |
| 解压 | 自写的 ZIP 中央目录读取（`src/data/zipReader.js`）+ `fflate` 按条目解压 | 用 `Blob.slice` 按需读取条目，整个归档不进内存；条目大小取自中央目录，兼容 Java `ZipOutputStream` 写出的 data descriptor |
| 文件存储 | `@capacitor/filesystem`（App 私有目录 `Directory.Data`） | 存每本书的 `book.json` 与图片 |
| 索引与本地状态 | IndexedDB（`idb` 封装） | 书库索引、阅读进度、书签、偏好设置 |
| 选择文件 | `<input type="file">`（不设 `accept`） | Capacitor 的 WebView 会打开系统文件选择器；不设 `accept` 是因为聊天软件收到的 ZIP 常常没有 MIME 类型，内容另行校验 |

不选原生 Kotlin：讲解渲染、标记锚点、大纲都要重写。不选 PWA：离线导入大文件、存储配额都受浏览器限制。

## 3. 目录结构

```
mobile/                         # 独立的 npm 项目
├── package.json
├── vite.config.js              # alias "@shared" → ../frontend/src；dedupe 让共享文件的依赖从 mobile/node_modules 解析
├── capacitor.config.json       # appId: com.bookscoreideas.reader
├── build-apk.cmd / .ps1        # 命令行构建（并可安装）debug APK
├── src/
│   ├── main.jsx                # 入口：返回键处理、关闭浏览器自带的滚动恢复
│   ├── App.jsx                 # 按 hash 路由切换页面
│   ├── router.js               # #/  #/folders/…  #/book/<dirId>  #/book/<dirId>/read/<chapterKey>  #/settings
│   ├── backButton.js           # Android 返回键：先关面板 / 看图，再后退，首页才退出
│   ├── SettingsProvider.jsx    # 主题（网页端 5 套主题 + 跟随系统）、字号、行距，存 localStorage
│   ├── settingsContext.js
│   ├── util.js                 # useAsync、日期格式等
│   ├── data/
│   │   ├── zipReader.js        # 随机读取 ZIP（中央目录 + 按条目解压）
│   │   ├── archive.js          # 归档格式：bookKey、格式版本、chaptersOf（章节顺序与 chapterKey）、图片类型
│   │   ├── importer.js         # ZIP → 本地存储（临时目录写完再替换）
│   │   ├── storage.js          # Capacitor Filesystem 封装
│   │   ├── db.js               # IndexedDB：books、progress、lastRead、bookmarks
│   │   └── library.js          # 读书、图片 URL、书单树、删除书
│   ├── pages/                  # LibraryPage、FolderPage、BookPage、ReaderPage、SettingsPage
│   └── components/             # 顶栏与底部面板、书 / 书单行、显示设置、导入按钮
└── android/                    # `npx cap add android` 生成，提交到仓库
```

从网页端复用（`@shared/…`，未改动 `frontend/`）：`ExplanationHtml`、`ImageLightbox` / `ZoomableImage`（双指缩放）、`utils/reviewContent`（讲解与笔记 → 安全 HTML）、`utils/explanationAnchor`（标记定位）、`utils/markHitTest`（点中了哪条标记）、`utils/explanationOutline`（大纲）、`themes.js`、`styles/zoomable-image.css`。

## 4. 数据流

### 4.1 导入 ZIP

1. 选择 ZIP 文件 → 读取 `manifest.json`，检查 `formatVersion ≤ 2`（更新的版本拒绝，与后端规则一致）。
2. 逐本读取 `books/<slug>/book.json`，计算 `bookKey`。
3. 把 `book.json` 写入 `books/<bookKey 的哈希>/book.json`，图片写入同目录的 `images/`。只接受 PNG / JPEG / GIF / WebP（按字节判断，与 SEC-04 一致），按检测出的类型另起文件名（`0.png`、`1.jpg`…），记在图片的 `localFile` 字段；归档里的文件名只用来找条目。
4. 更新 IndexedDB 的书库索引：`bookKey → { title, author, category, readingStatus, collectionPaths, chapterCount, importedAt, dir }`。
5. 显示结果：新增 / 更新 / 失败的书。

书单树由各书的 `collectionPaths` 在手机端合成，不需要单独导出。

### 4.2 再次导入（按书合并）

- 同一 `bookKey`：**覆盖**书的内容（`book.json` 与图片整目录替换，先写临时目录、成功后再换，失败不留半本书）。
- 归档里没有的书：**保留**，不删除。
- 手机本地状态（进度、书签）**保留**。由于导入后 ID 会变，章节用稳定定位 `chapterKey = 部序号/章序号`（无分部时为 `章序号`）标识，状态按 `bookKey + chapterKey` 存。
- **变化摘要**（`bookDiff.js`）：替换旧文件前先读出手机上原来的 `book.json`，与新的比较，结果里写成“新增 2 章 · 讲解更新 3 章 · 新增 4 条标记 · 新收藏 1 章 · 状态改为读完”等。章节按“部标题 + 章标题”对应（位置编号在电脑端插入章节后会错位），标记按章节 + 原文 + 创建时间，图片按章节 + 文件名。没有任何变化的书状态为“无变化”，在结果里折叠到最后；旧文件读不出来时只显示“已更新”。结果顶部汇总“新增 x 本 · 已更新 y 本 · 无变化 z 本 · 失败 w 本”，失败的排在最前面。手动导入 ZIP 和从电脑同步共用这个结果面板。
- 章节在电脑端被移动或删除后，对应的本地进度可能失效：找不到章节时忽略，不报错。

### 4.3 阅读

- `library.js` 读取本地的 `book.json`（按 `dirId` 缓存），用 `chaptersOf` 把部 / 章展开成阅读顺序。
- 图片：用 `Filesystem.getUri` + `Capacitor.convertFileSrc()` 得到 WebView 能加载的 URL；网页调试时改用 data: URL。点缩略图用网页端的 `ImageLightbox` 全屏查看，支持双指缩放、拖动、左右切换。
- 讲解与笔记都经网页端的 `normalizeReviewContent` 转成安全 HTML（HTML 直接清洗，旧的 Markdown 先转换）。
- 讲解标记：`book.json` 里的 `marks` 带 `quote / prefix / suffix / startOffset / endOffset`，用网页端的锚点算法定位，再用 CSS Custom Highlight API 高亮（Android WebView 支持，不改正文 DOM），见 [explanation-marks/implementation.md](../explanation-marks/implementation.md)。点高亮处弹出笔记；章末列出全部标记，点击跳到正文并闪烁；讲解改过、找不到原文的标记标灰。
- 手机上的标记修改（[two-way-marks-sync.md](./two-way-marks-sync.md) 第 9.1 节）：选中正文文字后底部出现“高亮 · 高亮并写笔记 · 取消”（与已有标记重叠时提示并打开那条）；标记详情里“写笔记 / 编辑笔记 / 删除”（删除先确认，之后 5 秒内可撤销）。修改不写进 `book.json`，存在 IndexedDB 的 `markEdits` 里，显示时叠加（`markEdits.js` 的 `applyMarkEdits`），标“未同步”；同步时先上传（第 6 节）。电脑端还没升级时导出的书，标记没有 `uid`，只读。
- 阅读页工具栏：大纲（h1–h4，标出当前位置）、加书签（可写备注）、显示设置（字号、行距、主题、阅读时屏幕常亮）。章末有上一章 / 下一章。
- 屏幕常亮：`keepAwake.js` 的 `useKeepAwake` 挂在 `ReaderPage` 外层（换章不中断），进入阅读页时调用 `@capacitor-community/keep-awake` 的 `keepAwake()`（Android 上是窗口的 `FLAG_KEEP_SCREEN_ON`，浏览器里是 Screen Wake Lock API），离开时 `allowSleep()`；设置项 `keepAwake` 默认开，也随阅读数据备份一起导出。
- 沉浸式阅读（设置项 `immersive`，默认开，随备份导出）：往下滚超过 12px 隐藏顶栏（`transform` 滑出），往上滚、回到页面顶部（< 48px）或单击正文（不是链接、图片、按钮、标记，也没有选中文字）时显示；在页面顶部单击不会隐藏（顶栏在那里占位，隐藏只会留空白），章内查找打开时不隐藏。隐藏时进度细线移到最上方，`.reader-page::before` 在状态栏区域铺一条主题底色，正文不会跑到系统状态栏下面。
- 阅读页顶栏的章节标题最多两行；顶栏实际高度由 `ResizeObserver` 写进 `--topbar-h`，进度细线和查找栏都按它定位。
- 左右滑动切换章节（`swipe.js`，设置项 `swipeChapters`，默认开，随备份导出）：向左滑下一章、向右滑上一章，到头时提示“已经是第一章 / 最后一章”。判定：水平移动 ≥ 80px、至少是垂直移动的 2 倍、0.8 秒内完成；两指操作、选中文字时、从屏幕左右边缘 24px 内开始（留给 Android 的返回手势）、在能横向滚动的元素（宽表格、代码块）里开始的滑动都不算；章内查找打开时也不翻章。
- Android 返回键：先关闭打开的面板或看图界面，再后退一页，在首页才退出 App。

### 4.4 笔记：收藏、标记、书签的集中查看

- 导入时 `notes.js` 的 `extractNotes` 从 `book.json` 提取每本书的收藏章节、标记（`quote`、`note`、章内序号 `markIndex`、永久编号 `uid`）、电脑端书签和章节顺序，存进书库索引记录的 `notes`（`notesVersion` 标版本，3 起带 `uid`），汇总时不用读每本书的 `book.json`。之前导入、没有 `notes` 或版本较旧的记录在第一次打开笔记页时补算并写回，不需要重新导入。列表显示时叠加手机上未同步的标记修改。
- **书的页面**分页签：目录 / 收藏 / 标记 / 书签（只显示有内容的页签，`#/book/<dirId>?tab=…`）。标记按章节分组；书签页合并手机书签（可删除）和电脑端书签（标“电脑”）。
- **笔记页**（书库右上角 ★，`#/notes?tab=marks|favorites|bookmarks`）：全库的标记、收藏章节、书签；可搜索原文、笔记、章节和书名，按书筛选，“按书”（书名 → 阅读顺序）或“最近”排序；标记页有“🎲 随机一条”用来回顾。
- 点标记弹出详情（原文、完整笔记），可“复制”（原文、笔记、出处）或“去原文”：`#/book/<dirId>/read/<key>?mark=<uid>`（没有 `uid` 的旧标记用章内序号）打开阅读页，直接定位到这段并闪烁；讲解改过、找不到原文时改为弹出这条标记并提示。详情里也可以写 / 改笔记、删除（4.3）。
- 书的“标记”页签和笔记页的标记列表下方有“已删除（待上传）”：手机上删除、还没同步的标记，可一键恢复。
- 收藏仍然只读，在电脑端维护。

### 4.5 全文搜索

- 书库顶栏 🔍 → `#/search?q=`：搜索全部书的讲解正文和章节标题，不区分大小写，按书分组，每章显示最多 3 个片段（关键词高亮），每本书先列 5 章，可展开；查询写在 URL 里，从阅读页返回时结果还在。
- 索引（`search.js`）：IndexedDB 的 `searchText` 表（库版本 3），每本书一条 `{ bookKey, importedAt, version, chapters: [{ chapterKey, title, partTitle, text }] }`。`text` 是讲解经 `normalizeReviewContent` 后用 `DOMParser` 取的 `textContent`，与阅读页 DOM 的文字逐字相同，所以“本章第 n 处”在两边一致。第一次搜索时建立索引（显示进度），之后按 `importedAt` 判断，书再次导入后才重建；删除书时一并删除。搜索在内存里扫描：1000 章、840 万字约 25 ms（电脑浏览器）。
- 点片段打开 `#/book/<dirId>/read/<key>?find=<关键词>&n=<i>`：阅读页的章内查找栏（4.6）自动打开，填好关键词并停在第 i 处。

### 4.6 章内查找

- 阅读页顶栏 🔍 打开查找栏（固定在顶栏下方）：输入即查找，显示“当前/总数”，↑ ↓ 或回车（Shift+回车向上）循环跳转，✕ 或返回键关闭。
- 所有匹配用 `find-hit` 高亮（黄），当前一处用 `find-current`（橙，优先级更高）；没有 Custom Highlight API 的 WebView 退回为闪烁当前一处。跳转时滚动位置会让出查找栏的高度。
- 总数由本章文字（`htmlText`，与 DOM 文字一致）算出，DOM Range 由 `findTextRanges` 求得，两者一致，与全文搜索的“第 n 处”也一致。

## 5. 本地状态

IndexedDB（库名 `bci-reader`）：

| store | 主键 | 内容 |
|---|---|---|
| `books` | `bookKey`（索引 `dirId`） | 书库索引（4.1 第 4 步） |
| `progress` | `[bookKey, chapterKey]` | `scrollRatio`、`updatedAt`：每章读到哪里（目录里显示百分比） |
| `lastRead` | `bookKey` | 每本书最近读的章节，用于“继续阅读” |
| `bookmarks` | 自增 `id`（索引 `bookKey`） | `chapterKey`、`chapterTitle`、`scrollRatio`、`excerpt`（加书签时屏幕顶部的文字）、`note`、`createdAt` |
| `searchText` | `bookKey` | 全文搜索索引（4.5），可随时重建，不在备份里 |
| `markEdits` | `uid`（索引 `bookKey`） | 手机上的标记修改：每条标记最多一条记录，`op` = `create` / `update` / `delete`，`state` = `pending`（未上传）/ `acked`（电脑已收到，这本书下次下载成功后清除）。库版本 4 起，见 [two-way-marks-sync.md](./two-way-marks-sync.md) 4.3 |

显示设置（主题、字号、行距、字体、段间距、页边距）存在 `localStorage`，启动时同步读取，避免先闪一下默认主题。字体可选主题默认 / 衬线（宋体）/ 无衬线（黑体），段间距紧凑 / 标准 / 宽松（0.35 / 0.7 / 1.2 em），页边距窄 / 标准 / 宽（8 / 16 / 28 px）；“标准”与原来的样子一致。`settingsContext.js` 的 `readerStyle()` 把它们转成 CSS 变量，阅读页和设置页的预览共用；改动后阅读位置保持不变。手机上没有中文衬线字体时，中文会退回系统的黑体，英文仍是衬线。

系统栏跟随主题（`systemBars.js`，由 `SettingsProvider` 在启动和切换主题时调用）：按主题 `--bg-primary` 的亮度决定图标深浅，用 Capacitor 核心的 `SystemBars.setStyle` 设置状态栏和导航栏图标；Android 14 及以下再用 `@capacitor/status-bar` 的 `setBackgroundColor` 把状态栏背景设成主题色。Android 15+ 强制全屏绘制（edge-to-edge），页面画在状态栏后面，顶栏（`padding-top: env(safe-area-inset-top)`）的颜色就是状态栏的颜色，`setBackgroundColor` 在那里不起作用也不需要。Android 14 及以下的底部导航栏背景仍是系统颜色。

阅读进度只在“真正在读”时保存（`engagement.js`，与网页端同一规则，见 [reading-progress-and-bookmarks/design.md](../reading-progress-and-bookmarks/design.md) 第 4 节）：这一章在前台停留满 30 秒，并且自己用手指拖动（或滚轮）滚过至少一屏；一屏就能看完的章节只需停留满 30 秒，记为 100%。跳到标记、标题、查找结果的滚动不算。达到之后立即保存一次，此后在滚动停下 0.4 秒后、App 切到后台时、离开阅读页时保存。没达到的访问什么都不写，所以去别的章节看一眼不会改变“继续阅读”。书的页面在“继续阅读”下方列出“最近也读过”的另外两章（`bookProgress.js` 的 `recentChapters`），以防误判。

**书级进度**（`bookProgress.js`）：某章读到 ≥ 90% 算读完；分母是有讲解的章节（索引记录 `notes.readableKeys`，没有任何讲解时用全部章节）。书库、书单列表和书的页面显示“已读 3/17 章”和细进度条，还没打开过的书不显示。`notes` 的版本（`NOTES_VERSION`）升到 2 以加入 `readableKeys`，旧记录在第一次打开书库时补算。

**书库排序与筛选**（`shelf.js`）：“全部”页签可按最近阅读（`lastRead.updatedAt`，没读过的按书名排在后面）、书名、导入时间（新的在前）、占用空间（大的在前，列表里同时显示每本的大小）排序，按电脑端的阅读状态（在读 / 想读 / 读完 / 未设置，只列出实际存在的，带数量）筛选，可与书名搜索叠加；选择存在 `localStorage` 的 `bci-reader-shelf`，书单文件夹里的书也按同样的排序。

**批量删除**（`BookList.jsx`，书库“全部”页签和书单文件夹页）：点“选择”或长按一本书进入选择模式，书前出现勾选框；顶部“已选 N 本 · 全选 · 全不选 · 完成”（全选只作用于当前搜索、筛选出来的书），底部“删除 N 本（释放 X）”；确认框里可勾选“同时删除这些书的阅读进度和书签”（默认不勾）。逐本删除并显示进度，结束后提示删除了几本、释放多少空间；返回键退出选择模式。长按触发后，手指抬起时的那次点击会被吞掉，书既不会被打开，也不会刚选中就被取消。

电脑端导出的 `bookmarks` 作为只读的“电脑端书签”和手机本地书签一起显示在书的“书签”页签和笔记页（4.4），标明来源。删除一本书（单本或批量）删内容、索引和搜索索引，进度与书签默认保留，重新导入后可以继续；同时把它从同步页记住的勾选里去掉（仍记为“见过”），下次同步默认不勾选，不会被自动下载回来。

**备份与恢复**（设置 → 阅读数据备份）：`backup.js` 把 `progress`、`lastRead`、`bookmarks`、未同步完的标记修改 `markEdits`（`pending` 和 `acked`）和显示设置（主题、字号、行距、屏幕常亮）导出成 `bci-reader-backup-<日期-时间>.json`（`{ app: 'bci-reader', backupVersion: 2, exportedAt, progress, lastRead, bookmarks, markEdits, settings }`；v1 没有 `markEdits`，照常读取），在手机上经系统分享面板（`@capacitor/share`）保存到网盘或发给自己，在浏览器里直接下载。恢复时先预览，再合并：进度和最近阅读只在备份里的 `updatedAt` 更新时覆盖，书签按 `bookKey + chapterKey + createdAt` 去重，标记修改按 `uid` 合并、`editedAt` 较新者为准，什么都不删除；重复恢复同一文件不会产生重复记录。记录按 `bookKey + chapterKey` 存，书不在手机上也能先恢复。

## 6. 局域网同步（第 6 步）

后端平时只监听 `127.0.0.1`（SEC-03，没有登录），手机无法访问。局域网同步是**可选**的，默认关闭。

### 6.1 使用

1. 电脑：`start-prod.cmd -MobileSync`（可加 `-MobileSyncPort <端口>`，默认 8090，被占用时自动往后找空闲端口；`-UsbOnly` 只走 USB 数据线，见 6.4）。启动完成后控制台会打印：
   ```
   Mobile sync is ON (this network and USB)
     Phone address : http://192.168.x.x:8090
     Over USB      : 127.0.0.1:8090 (USB debugging on, adb on this computer)
     Pairing code  : ABCDE-FGHJK
   ```
   在本机浏览器打开侧栏 **Phone Sync** 页面（`/phone-sync`）可以看到配对二维码、地址、配对码和 USB 连接状态（数据来自 `GET /api/mobile-sync/info`）。
2. 手机：书库右上角 ⇅（“从电脑同步”）→ **扫码配对**（扫 Phone Sync 页面的二维码，自动找到能连上的地址并列出书目），或手动填电脑地址和配对码（会记住）→ “测试连接”或“选择要同步的书”。连接后列出电脑上的书，标出“手机上已有 / 新书”；可以搜索、按书单筛选，用“全选 / 全不选 / 只选新书”批量勾选（只作用于当前筛出的书），再点“同步选中的 N 本”，只下载选中的书，按 4.2 合并。没选的书不会从手机上删除。
   - 选择按书名 + 作者（bookKey）记在 `localStorage`，下次连接时沿用；第一次同步默认全选，电脑上新增的书（上次没出现过）默认勾选。
   - 全部选中时不带 `ids`，与旧版行为相同。
   - 手机上有未同步的标记修改时，同步页显示“待上传：新增 · 修改 · 删除”；点同步时**先上传修改，再下载书**，结果在导入结果之前多一段“上传修改”（已上传 / 合并冲突 / 未删除 / 失败）。上传连不上电脑时不下载；电脑端太旧（不认上传接口）时提示更新电脑端，照常下载，修改留在手机上。详见 [two-way-marks-sync.md](./two-way-marks-sync.md) 第 10 节。
3. **Windows 防火墙**：第一次开启时 Windows 会询问是否允许 Java 访问网络，需要允许。如果电脑连的 Wi-Fi 被 Windows 标为“公用网络”，入站连接默认被挡，手机会提示“连不上电脑”：在弹窗里勾选允许，或把这个 Wi-Fi 改成“专用网络”；改不了（公司电脑）时用 USB 数据线（6.4）。

### 6.2 后端设计

- `app.mobile-sync.port` 为正数时，`MobileSyncConfig` 给 Tomcat **另加一个连接器**，监听所有网卡上的这个端口；主连接器仍然只在 `server.address`（127.0.0.1）上，其余接口照旧只有本机能访问。
- `MobileSyncFilter`（最高优先级）只管第二个端口上的请求：
  - 只放行 `GET /api/mobile-sync/ping`（书的数量与格式版本）、`GET /api/mobile-sync/books`（每本书的 `id / title / author / collectionPaths`，供手机选择）、`GET /api/mobile-sync/export`（迁移 ZIP，复用 `MigrationService.exportBooks`；带 `?ids=1,2,3` 时只导出这些书，不存在的 ID 忽略，`ids` 为空或全都不存在时返回 400，而不是退回导出全部）和唯一的写接口 `POST /api/mobile-sync/marks`（手机上的标记修改，由 `MarkSyncService` 合并，只能新增、修改、软删除标记；请求体须为 JSON 且不超过 1 MB，否则 415 / 413，每次最多 500 条，见 [two-way-marks-sync.md](./two-way-marks-sync.md) 第 5、7 节）；其他路径、其他方法一律 404，不带响应体；
  - 请求头 `X-Sync-Token` 必须是配对码，否则 401。配对码每次启动随机生成（10 位，去掉了 0/O、1/I/L 等易混字符，约 49 位熵），也可以用 `app.mobile-sync.token` 固定；比较时不区分大小写、忽略横杠和空格，用 `MessageDigest.isEqual` 做恒定时间比较；
  - 连续 10 次配对码错误后，这个端口 5 分钟内对所有请求返回 429，猜码不可行。
- `GET /api/mobile-sync/info` 给本机看要填什么；在同步端口上它也是 404。
- 测试：`MobileSyncGuardTest`（配对码规范化、锁定与解锁），`MobileSyncTest`（真实端口：主端口从网卡地址连不上、同步端口连得上；没有 / 错误配对码 401；只有这四个接口可用；导出是 ZIP；书目带书单路径；`ids` 只导出选中的书，空或未知的 `ids` 返回 400；上传修改要配对码、JSON 和 1 MB 上限），`MarkSyncServiceTest`（合并规则）。`NetworkExposureTest` 不变，证明默认（不开同步）时仍只有本机可访问。

明文 HTTP 的取舍：配对码、书的内容和上传的标记在局域网里不加密传输。这是个人在家用 Wi-Fi 上偶尔开启的功能，需要配对码、只能改标记（手机删除的进电脑端“最近删除”，30 天内可恢复）、用完关掉即可；不建议在公共 Wi-Fi 上开启。

### 6.3 App 端

- `src/data/sync.js`：`ping` 和上传标记修改（`uploadMarkEdits`）用 `CapacitorHttp`（原生请求，不受 WebView 的跨域和混合内容限制，App 页面本身是 `https://localhost`）；下载用 `Filesystem.downloadFile` 直接写到缓存目录，再交给 4.1 的导入流程，完成后删除。
- `AndroidManifest.xml` 设置了 `android:usesCleartextTraffic="true"`，因为局域网 IP 无法在 `network_security_config.xml` 里按网段放行；App 没有其他联网用途。

### 6.4 扫码配对与 USB 数据线

参考 art-of-memory 的手机同步。配对模型不变：仍是每次启动随机生成的配对码，二维码只是把“地址 + 端口 + 配对码”一次带给手机。

- **二维码内容**：`bci-sync://pair?v=1&hosts=<ip,ip,127.0.0.1>&port=<端口>&code=<配对码>`，由 `MobileSyncConfig.pairingUrl` 生成，放在 `/info` 的 `pairingUrl` 里；电脑端 `PhoneSyncPage` 用 `qrcode` 画出来，每 3 秒刷新一次 `/info`（USB 手机的插拔）。`hosts` 是真实网卡的 IPv4（`lanAddresses`：Wi-Fi 在前，跳过虚拟机、Docker、WSL、VPN 等虚拟网卡），最后加 `127.0.0.1`（USB）。
- **手机扫码**：`src/pairing.js` 用 `@capacitor-mlkit/barcode-scanning` 的 Google 扫码界面（由 Google Play 服务提供，App 不需要相机权限；第一次使用时下载扫码组件，没有 Google Play 服务的手机只能手动填写）。用系统相机扫码时，`AndroidManifest.xml` 的 `bci-sync://pair` intent-filter 打开 App，跳到 `#/sync?link=…` 并自动连接。
- **找电脑**：`sync.js` 的 `findComputer` 同时 ping 填写的地址、二维码里的各个地址和 `127.0.0.1:<端口>`，用第一个以 `books-core-ideas` 应答的，并把它记为“电脑地址”，下次先试。都不通时报告最有用的错误：配对码错误（401/429）优先于端口不对（404），再是连不上。
- **USB 数据线**（`UsbBridgeService`）：开启同步时（`app.mobile-sync.usb` 默认 true）每 5 秒运行 `adb devices -l`，对每台就绪（`device`）的手机执行 `adb reverse tcp:<同步端口> tcp:<同步端口>`，手机访问自己的 `127.0.0.1:<同步端口>` 就经数据线到达电脑；退出时 `adb reverse --remove`。adb 依次从 `app.mobile-sync.adb-path`、`ANDROID_HOME` / `ANDROID_SDK_ROOT`、常见 SDK 目录和 `PATH` 中查找。手机需要开启“USB 调试”并允许这台电脑。
  - **只映射同步端口，从不映射主端口**：经 `adb reverse` 进来的连接在电脑上来自 `127.0.0.1`，主端口对本机不设防（没有登录）；同步端口上的 `MobileSyncFilter` 按端口判断，仍然只有四个接口、仍然要配对码。
  - `start-prod.cmd -UsbOnly`（`app.mobile-sync.address=127.0.0.1`）：同步端口也只监听本机，局域网完全看不到，适合防火墙严格或不想开放网络的电脑；二维码里只有 `127.0.0.1`。
- 测试：`UsbBridgeServiceTest`（模拟 adb：就绪的手机建立映射、未授权的不动、已有映射保留、失败与 adb 缺失、退出时移除映射），`MobileSyncTest`（`/info` 的 `pairingUrl`），`MobileSyncUsbOnlyTest`（`-UsbOnly` 时同步端口从网卡地址连不上、本机要配对码），App 端 `sync.test.js`（解析配对链接、候选地址顺序、`findComputer` 选地址和报错），电脑端 `PhoneSyncPage.test.jsx`。

## 7. 开发环境

日常安装步骤见 [install-guide.md](./install-guide.md)（操作手册）；后续改进计划见 [improvement-roadmap.md](./improvement-roadmap.md)；手机标记回传电脑的设计见 [two-way-marks-sync.md](./two-way-marks-sync.md)。本节是环境细节。

| 项 | 本机位置 / 版本 |
|---|---|
| Android Studio | `C:\Users\bob.zhu\Android\android-studio`（自带 JBR 25） |
| Android SDK | `C:\Users\bob.zhu\Android\Sdk`（platforms 36、37；build-tools 36.0.0）——**不在默认位置**，需设置 `ANDROID_HOME` |
| JDK | Gradle 本身用 Android Studio 自带的 JBR 运行（系统 `JAVA_HOME` 指向的 IBM Java 8 不能用）；Capacitor 插件要求 Java 21 工具链，`android/settings.gradle` 启用了 foojay 解析插件，首次构建时自动下载到 `~/.gradle/jdks` |
| Node / npm | Node 24.14.1；PowerShell 中用 `npm.cmd`（执行策略禁止 `npm.ps1`） |
| 设备 | 真机开启 USB 调试，或在 Android Studio 中新建模拟器（本机 SDK 尚未安装 emulator 与系统镜像） |
| 网络 | 全局 `~/.gradle/gradle.properties` 让 Gradle 走本机代理 `127.0.0.1:7890`，首次构建需要代理在运行（会下载 Gradle 与 Android 依赖，约 10 分钟） |

常用命令：

```powershell
cd mobile
npm.cmd install                 # 首次
npm.cmd run dev                 # 浏览器里开发界面（http://localhost:5173）
npm.cmd run lint
.\build-apk.cmd                 # 网页构建 + cap sync + Gradle，产出 android\app\build\outputs\apk\debug\app-debug.apk
.\build-apk.cmd -Install        # 另外用 adb 安装到已连接的设备
.\build-apk.cmd -Release        # 签名的 release APK（约 1.3 MB，已压缩混淆、关闭 WebView 调试），产出 android\app\build\outputs\apk\release\app-release.apk
npx.cmd cap open android        # 用 Android Studio 打开（运行 / 调试）
```

**Release 签名**：第一次 `-Release` 时脚本会要求输入一个密码，在 `%USERPROFILE%\.android\bci-reader-release.jks` 生成签名密钥，并把路径和密码写进 `mobile\android\keystore.properties`。两者都**不提交**（`.gitignore` 已排除 `keystore.properties`、`*.jks`、`*.keystore`），请自行备份：密钥丢了，以后的新版本就无法覆盖安装。

**debug 和 release 不能互相覆盖安装**：两者签名不同，Android 要求先卸载旧的，卸载会删掉手机上的书、阅读进度和书签。自己用的话一直用 debug 版也完全可以（`build-apk.cmd -Install`）；想换成 release 版，最好在手机上还没有重要的阅读记录时换，之后一直用 release。

`build-apk.ps1` 自动找 SDK（`ANDROID_HOME` → `%USERPROFILE%\Android\Sdk` → `%LOCALAPPDATA%\Android\Sdk`）和 Android Studio 自带的 JBR，并写入 `android\local.properties`（不提交）。

**版本号**：只在 `mobile/package.json` 的 `version` 维护（`npm.cmd version 1.2.0 --no-git-tag-version`）。Vite 构建时把它和构建时间注入页面（设置 → 关于），`android/app/build.gradle` 的 `versionName` 也读它；`build-apk.ps1` 通过环境变量 `BCI_BUILD_TIME` 传入构建时间，并在结束时打印“Version x, built …”，与 App 里显示的一致，方便确认手机上装的是哪一次构建。`versionCode` 仍固定为 1（debug 覆盖安装不需要递增）。

**存储占用**：导入时把每本书写入的字节数（`book.json` 的 UTF-8 长度 + 保存的图片）记在索引的 `sizeBytes`；之前导入的书在第一次打开书页或设置页时用 `deviceStorage.dirSize` 实测并写回。设置页显示全部书的总量，书页显示单本，删除确认里显示会释放多少空间。

`adb install` 失败时：`device still authorizing` 表示手机上还没点“允许 USB 调试”（解锁屏幕，或拔插数据线让它重新弹出）；`no devices/emulators found` 多半是连接断了，换线或换 USB 口。Samsung 手机还要关闭“自动拦截程序”（Auto Blocker），否则会拦截 USB 安装。

版本：Capacitor 9.2、React 19、Vite 8；插件 `@capacitor/app`、`@capacitor/filesystem`、`@capacitor/share` 9.0（备份文件的分享）、`@capacitor-community/keep-awake` 9.0（阅读时屏幕常亮）、`@capacitor/status-bar` 9.0（Android 14 及以下的状态栏背景色）；Android `minSdk 26`（Android 8.0）、`compileSdk / targetSdk 37`、Gradle 9.8、AGP 9.4。`android/` 目录由 `npx cap add android` 生成并提交；网页产物复制进去的部分（`assets/public` 等）不提交，每次 `cap sync` 生成。

## 8. 风险与对策

| 风险 | 对策 |
|---|---|
| ZIP 很大（几百 MB），WebView 内存不足 | 用 `Blob.slice` 按条目读取、逐个写文件。2026-12-29 实测：92 MB 的库（20 本、600 章、120 张不可压缩图片）在 Samsung A14 上经同步下载 + 导入约 1.5 分钟，全部成功；图片经 `_capacitor_file_` URL 正常显示 |
| 网页端组件和后端 API、编辑功能耦合 | 只复用纯展示组件；耦合的组件先在 `frontend` 做不改行为的重构（props 注入数据），或在 `mobile` 里另写一个简化版 |
| 归档格式以后升级（`formatVersion` > 2） | 与后端一致：拒绝更新的版本并提示升级 App；归档格式变化时同步更新本文和 App |
| 本地进度在电脑端调整章节后错位 | 用 `部序号/章序号` 定位，找不到就忽略；后续可加章节标题作为辅助匹配 |
| 局域网模式暴露数据 | 默认关闭、token 校验、白名单接口；唯一的写接口只能改标记，请求体与条数有上限，删除是软删除，见第 6 节 |

## 9. 分步计划与进度

| 步 | 内容 | 完成标准 | 状态 |
|---|---|---|---|
| 0 | 搭建 `mobile/`：Vite + React + Capacitor + Android 平台，配置 SDK 路径 | 空壳 App 能装到手机 / 模拟器上运行 | ✅ 2026-12-28 完成：`build-apk.cmd -Install` 装到 Samsung A14（Android 14）上运行正常 |
| 1 | 导入：选择 ZIP → 解析 → 保存到本地 → 书列表 | 导入真实导出的 ZIP，书名、作者、章节数正确 | ✅ 2026-12-28：真机上经系统文件选择器导入后端导出的 ZIP，结果正确；已含 4.2 的整本替换 |
| 2 | 浏览：书架、书单树、部 / 章目录 | 与电脑端的书单和目录结构一致 | ✅ 2026-12-29（浏览器手机尺寸下逐项验证；APK 已装到手机，因手机有锁屏密码，真机界面待早上确认） |
| 3 | 阅读：讲解富文本、大纲、图片缩放、标记与笔记只读显示 | 与网页端显示一致，标记位置正确 | ✅ 2026-12-29（浏览器手机尺寸下逐项验证；APK 已装到手机，因手机有锁屏密码，真机界面待早上确认） |
| 4 | 本地状态：阅读进度、书签、深色模式、字号 | 退出重进能回到上次位置；设置生效且保留 | ✅ 2026-12-29（浏览器手机尺寸下逐项验证；APK 已装到手机，因手机有锁屏密码，真机界面待早上确认） |
| 5 | 再次导入时按书合并 | 更新后的书内容变化，进度与书签保留；未包含的书不受影响 | ✅ 2026-12-29：再次导入同一 ZIP，进度 42%、书签、继续阅读都保留；整本替换见第 1 步测试 |
| 6 | 局域网同步（后端可选开关 + token） | 同一 Wi-Fi 下一键同步；未开启时后端行为不变，后端测试全部通过 | ✅ 2026-12-29：后端 231 个测试通过；手机经 `adb reverse` 完成 ping → 下载 → 导入（本机 Wi-Fi 为公用网络，防火墙挡住了直连，见 6.1） |
| 7 | 打包 release APK 的脚本、使用说明 | 按说明能从零构建出 APK 并安装 | ✅ 2026-12-29：`build-apk.cmd -Release` 用临时密钥验证可构建签名 APK（验证后已删除该密钥）；debug 版已装在手机上 |

每一步都单独提交，提交前在真实数据导出的 ZIP 上验证（见 [development-workflow.md](../development-workflow.md)）。

## 10. 真机验收清单

第 2～7 步夜间实现时手机处于锁屏（有数字密码），界面在电脑浏览器的手机尺寸下逐项验证过；同步、图片、标记、删除等原生相关的部分在锁屏的手机上通过 DevTools 验证过。还需要在手机上亲手确认的：

- [ ] 书库：“全部 / 书单”切换、搜索（超过 6 本书时出现）、⇅ 与 ⚙ 两个入口
- [ ] 书的页面：目录（分部标题、★ 收藏、✎ 标记数、🖼 图片数、阅读百分比）、开始 / 继续阅读、收藏 / 标记 / 书签页签
- [ ] 笔记页（书库 ★）：标记 / 收藏 / 书签、搜索、按书筛选、按书 / 最近排序、随机一条、复制、去原文定位并闪烁
- [ ] 阅读：正文排版、点高亮弹出笔记、☰ 大纲跳转、🔖 加书签、Aa 字号 / 行距 / 主题、上一章 / 下一章
- [ ] 图片：点缩略图全屏查看，双指缩放、拖动、左右切换
- [ ] Android 返回键：先关面板 / 看图，再后退，书库首页才退出
- [ ] 退出 App 再进入，“继续阅读”回到原来的位置
- [ ] 手机“下载”目录里有两个测试 ZIP（books-rich-export.zip、books-test-export.zip），可以试“导入 ZIP”
- [ ] 用真实数据：电脑端 Migrate 导出全部书 → 手机导入；或 `start-prod.cmd -MobileSync` → 手机 ⇅ 同步（注意 6.1 的防火墙说明）
- [ ] 手机标记回传（[two-way-marks-sync.md](./two-way-marks-sync.md) 12.1，真机部分）：选中文字后的底部操作条不和系统的复制 / 分享菜单冲突；划线、写笔记、删除后同步，电脑上看到；旧版电脑端的提示；备份 → 清空 App → 恢复后未同步的修改还在
