# Android 阅读 App 方案

> 2026-12-28 起草，2026-12-29 第 0～7 步全部完成（真机界面待确认，见第 9 节）。目标：在 Android 手机上**只读**浏览本项目的书库（离线阅读），数据从电脑端导出后放到手机上。本文是分步实施的依据，每完成一步更新第 9 节的进度表。

## 1. 目标与范围

**要做**（只读为主）：

- 书架与书单（嵌套文件夹）浏览
- 书的部 / 章目录
- 章节讲解阅读（富文本 HTML）、讲解大纲
- 章节图片查看与缩放
- 只读显示电脑端已有的讲解标记（高亮片段）与笔记
- 手机本地的阅读状态：阅读进度、书签、深色模式、字号（**只存手机，不回传电脑**）
- 两种导入方式：手动传文件、局域网同步

**不做**：

- 任何内容编辑（书、章节、讲解、书评、标记、书单）
- 把手机上的状态同步回电脑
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
- 章节在电脑端被移动或删除后，对应的本地进度可能失效：找不到章节时忽略，不报错。

### 4.3 阅读

- `library.js` 读取本地的 `book.json`（按 `dirId` 缓存），用 `chaptersOf` 把部 / 章展开成阅读顺序。
- 图片：用 `Filesystem.getUri` + `Capacitor.convertFileSrc()` 得到 WebView 能加载的 URL；网页调试时改用 data: URL。点缩略图用网页端的 `ImageLightbox` 全屏查看，支持双指缩放、拖动、左右切换。
- 讲解与笔记都经网页端的 `normalizeReviewContent` 转成安全 HTML（HTML 直接清洗，旧的 Markdown 先转换）。
- 讲解标记：`book.json` 里的 `marks` 带 `quote / prefix / suffix / startOffset / endOffset`，用网页端的锚点算法定位，再用 CSS Custom Highlight API 高亮（Android WebView 支持，不改正文 DOM），见 [explanation-marks/implementation.md](../explanation-marks/implementation.md)。点高亮处弹出笔记；章末列出全部标记，点击跳到正文并闪烁；讲解改过、找不到原文的标记标灰。手机端不提供新增、修改、删除标记。
- 阅读页工具栏：大纲（h1–h4，标出当前位置）、加书签（可写备注）、显示设置（字号、行距、主题）。章末有上一章 / 下一章。
- Android 返回键：先关闭打开的面板或看图界面，再后退一页，在首页才退出 App。

## 5. 本地状态

IndexedDB（库名 `bci-reader`）：

| store | 主键 | 内容 |
|---|---|---|
| `books` | `bookKey`（索引 `dirId`） | 书库索引（4.1 第 4 步） |
| `progress` | `[bookKey, chapterKey]` | `scrollRatio`、`updatedAt`：每章读到哪里（目录里显示百分比） |
| `lastRead` | `bookKey` | 每本书最近读的章节，用于“继续阅读” |
| `bookmarks` | 自增 `id`（索引 `bookKey`） | `chapterKey`、`chapterTitle`、`scrollRatio`、`excerpt`（加书签时屏幕顶部的文字）、`note`、`createdAt` |

显示设置（主题、字号、行距）存在 `localStorage`，启动时同步读取，避免先闪一下默认主题。

阅读进度在滚动停下 0.4 秒后保存，离开页面或 App 切到后台时也会保存。电脑端导出的 `bookmarks` 作为只读的“电脑端书签”显示在书的页面，和手机本地书签分开。删除一本书只删内容和索引，进度与书签保留，重新导入后可以继续。

## 6. 局域网同步（第 6 步）

后端平时只监听 `127.0.0.1`（SEC-03，没有登录），手机无法访问。局域网同步是**可选**的，默认关闭。

### 6.1 使用

1. 电脑：`start-prod.cmd -MobileSync`（可加 `-MobileSyncPort <端口>`，默认 8090，被占用时自动往后找空闲端口）。启动完成后控制台会打印：
   ```
   Mobile sync is ON (read-only, this network only)
     Phone address : http://192.168.x.x:8090
     Pairing code  : ABCDE-FGHJK
   ```
   同样的信息也可以在本机用 `GET http://localhost:<端口>/api/mobile-sync/info` 查看。
2. 手机：书库右上角 ⇅（“从电脑同步”）→ 填电脑地址和配对码（会记住）→ “测试连接”或“选择要同步的书”。连接后列出电脑上的书，标出“手机上已有 / 新书”；可以搜索、按书单筛选，用“全选 / 全不选 / 只选新书”批量勾选（只作用于当前筛出的书），再点“同步选中的 N 本”，只下载选中的书，按 4.2 合并。没选的书不会从手机上删除。
   - 选择按书名 + 作者（bookKey）记在 `localStorage`，下次连接时沿用；第一次同步默认全选，电脑上新增的书（上次没出现过）默认勾选。
   - 全部选中时不带 `ids`，与旧版行为相同。
3. **Windows 防火墙**：第一次开启时 Windows 会询问是否允许 Java 访问网络，需要允许。如果电脑连的 Wi-Fi 被 Windows 标为“公用网络”，入站连接默认被挡，手机会提示“连不上电脑”：在弹窗里勾选允许，或把这个 Wi-Fi 改成“专用网络”。（2026-12-29 本机测试时就是公用网络，被挡住了；用 `adb reverse` 走 USB 验证了 App 端的同步流程。）

### 6.2 后端设计

- `app.mobile-sync.port` 为正数时，`MobileSyncConfig` 给 Tomcat **另加一个连接器**，监听所有网卡上的这个端口；主连接器仍然只在 `server.address`（127.0.0.1）上，其余接口照旧只有本机能访问。
- `MobileSyncFilter`（最高优先级）只管第二个端口上的请求：
  - 只放行 `GET /api/mobile-sync/ping`（书的数量与格式版本）、`GET /api/mobile-sync/books`（每本书的 `id / title / author / collectionPaths`，供手机选择）和 `GET /api/mobile-sync/export`（迁移 ZIP，复用 `MigrationService.exportBooks`；带 `?ids=1,2,3` 时只导出这些书，不存在的 ID 忽略，`ids` 为空或全都不存在时返回 400，而不是退回导出全部），都是只读的；其他路径、其他方法一律 404，不带响应体；
  - 请求头 `X-Sync-Token` 必须是配对码，否则 401。配对码每次启动随机生成（10 位，去掉了 0/O、1/I/L 等易混字符，约 49 位熵），也可以用 `app.mobile-sync.token` 固定；比较时不区分大小写、忽略横杠和空格，用 `MessageDigest.isEqual` 做恒定时间比较；
  - 连续 10 次配对码错误后，这个端口 5 分钟内对所有请求返回 429，猜码不可行。
- `GET /api/mobile-sync/info` 给本机看要填什么；在同步端口上它也是 404。
- 测试：`MobileSyncGuardTest`（配对码规范化、锁定与解锁），`MobileSyncTest`（真实端口：主端口从网卡地址连不上、同步端口连得上；没有 / 错误配对码 401；只有这三个接口可用；导出是 ZIP；书目带书单路径；`ids` 只导出选中的书，空或未知的 `ids` 返回 400）。`NetworkExposureTest` 不变，证明默认（不开同步）时仍只有本机可访问。

明文 HTTP 的取舍：配对码和书的内容在局域网里不加密传输。这是个人在家用 Wi-Fi 上偶尔开启的功能，只读、需要配对码、用完关掉即可；不建议在公共 Wi-Fi 上开启。

### 6.3 App 端

- `src/data/sync.js`：`ping` 用 `CapacitorHttp`（原生请求，不受 WebView 的跨域和混合内容限制，App 页面本身是 `https://localhost`）；下载用 `Filesystem.downloadFile` 直接写到缓存目录，再交给 4.1 的导入流程，完成后删除。
- `AndroidManifest.xml` 设置了 `android:usesCleartextTraffic="true"`，因为局域网 IP 无法在 `network_security_config.xml` 里按网段放行；App 没有其他联网用途。

## 7. 开发环境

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

`adb install` 失败时：`device still authorizing` 表示手机上还没点“允许 USB 调试”（解锁屏幕，或拔插数据线让它重新弹出）；`no devices/emulators found` 多半是连接断了，换线或换 USB 口。Samsung 手机还要关闭“自动拦截程序”（Auto Blocker），否则会拦截 USB 安装。

版本：Capacitor 9.2、React 19、Vite 8；Android `minSdk 26`（Android 8.0）、`compileSdk / targetSdk 37`、Gradle 9.8、AGP 9.4。`android/` 目录由 `npx cap add android` 生成并提交；网页产物复制进去的部分（`assets/public` 等）不提交，每次 `cap sync` 生成。

## 8. 风险与对策

| 风险 | 对策 |
|---|---|
| ZIP 很大（几百 MB），WebView 内存不足 | 用 `Blob.slice` 按条目读取、逐个写文件。2026-12-29 实测：92 MB 的库（20 本、600 章、120 张不可压缩图片）在 Samsung A14 上经同步下载 + 导入约 1.5 分钟，全部成功；图片经 `_capacitor_file_` URL 正常显示 |
| 网页端组件和后端 API、编辑功能耦合 | 只复用纯展示组件；耦合的组件先在 `frontend` 做不改行为的重构（props 注入数据），或在 `mobile` 里另写一个简化版 |
| 归档格式以后升级（`formatVersion` > 2） | 与后端一致：拒绝更新的版本并提示升级 App；归档格式变化时同步更新本文和 App |
| 本地进度在电脑端调整章节后错位 | 用 `部序号/章序号` 定位，找不到就忽略；后续可加章节标题作为辅助匹配 |
| 局域网模式暴露数据 | 默认关闭、只读、单接口、token 校验，见第 6 节 |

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
- [ ] 书的页面：目录（分部标题、★ 收藏、✎ 标记数、🖼 图片数、阅读百分比）、开始 / 继续阅读、电脑端书签
- [ ] 阅读：正文排版、点高亮弹出笔记、☰ 大纲跳转、🔖 加书签、Aa 字号 / 行距 / 主题、上一章 / 下一章
- [ ] 图片：点缩略图全屏查看，双指缩放、拖动、左右切换
- [ ] Android 返回键：先关面板 / 看图，再后退，书库首页才退出
- [ ] 退出 App 再进入，“继续阅读”回到原来的位置
- [ ] 手机“下载”目录里有两个测试 ZIP（books-rich-export.zip、books-test-export.zip），可以试“导入 ZIP”
- [ ] 用真实数据：电脑端 Migrate 导出全部书 → 手机导入；或 `start-prod.cmd -MobileSync` → 手机 ⇅ 同步（注意 6.1 的防火墙说明）
