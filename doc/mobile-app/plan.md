# Android 阅读 App 方案

> 2026-12-28 起草，状态：**实施中**（第 0 步已完成）。目标：在 Android 手机上**只读**浏览本项目的书库（离线阅读），数据从电脑端导出后放到手机上。本文是分步实施的依据，每完成一步更新第 9 节的进度表。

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
mobile/                         # 新增，独立的 npm 项目
├── package.json
├── vite.config.js              # alias "@shared" → ../frontend/src，复用组件
├── capacitor.config.json       # appId: com.bookscoreideas.reader
├── index.html
├── src/
│   ├── main.jsx
│   ├── App.jsx                 # 路由：书架 / 书 / 章节阅读 / 设置
│   ├── data/
│   │   ├── importer.js         # ZIP → 本地存储（解析 manifest、book.json、图片）
│   │   ├── library.js          # 读取接口：书列表、书单树、书详情、章节
│   │   ├── db.js               # IndexedDB 封装
│   │   └── bookKey.js          # 书的身份：norm(title) + "\0" + norm(author)
│   ├── pages/                  # Library、BookToc、ChapterReader、Settings、Import
│   └── components/             # 手机端专用组件（触屏导航、抽屉目录等）
└── android/                    # `npx cap add android` 生成，提交到仓库
```

`frontend/` 不改动，或只做不影响网页端行为的小重构（例如把组件里直接调用 `api.js` 的部分改成通过 props 传数据），确保网页端测试照常通过。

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

- `library.js` 提供与网页端 API 返回结构相近的数据（书详情、章节详情、标记列表），让复用的组件尽量少改。
- 图片：用 `Capacitor.convertFileSrc()` 把本地文件路径转换成 WebView 能加载的 URL。
- 讲解标记：`book.json` 里的 `marks` 带 `quote / prefix / suffix / startOffset / endOffset`，偏移量指向同章讲解正文，复用网页端的锚点算法只读渲染（见 [explanation-marks/implementation.md](../explanation-marks/implementation.md)）。手机端不提供新增、修改、删除标记。

## 5. 本地状态（IndexedDB）

| store | 主键 | 内容 |
|---|---|---|
| `books` | `bookKey` | 书库索引（4.1 第 4 步） |
| `progress` | `bookKey + chapterKey` | `scrollRatio`、`updatedAt`；另记每本书最近读的章节 |
| `bookmarks` | 自增 | `bookKey`、`chapterKey`、`scrollRatio`、`note`、`createdAt` |
| `settings` | `key` | 主题（浅 / 深 / 跟随系统）、字号、行距 |

电脑端导出的 `bookmarks` 作为只读的“电脑端书签”显示，和手机本地书签分开。

## 6. 局域网同步（第 6 步）

后端目前只监听 `127.0.0.1`（SEC-03，没有登录），手机无法访问。方案：

- 后端新增**可选**的局域网模式，默认关闭。开启后：
  - 只开放一个只读接口，例如 `GET /api/mobile/export`（复用 `MigrationService.exportBooks`）；
  - 请求必须带配对 token（启动时随机生成，在电脑端页面显示 token 和二维码）；
  - 其他接口仍只允许本机访问。
- App 中“从电脑同步”：输入（或扫码得到）`http://<电脑IP>:<端口>` 和 token → 下载 ZIP → 走 4.1 / 4.2 的同一套导入流程。
- Android 9+ 默认禁止明文 HTTP，需要在 `network_security_config.xml` 中只放行局域网地址。

具体的安全设计在实施这一步时单独评审，必要时写进 [improvement-review/05-security.md](../improvement-review/05-security.md)。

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
npx.cmd cap open android        # 用 Android Studio 打开（运行 / 调试）
```

`build-apk.ps1` 自动找 SDK（`ANDROID_HOME` → `%USERPROFILE%\Android\Sdk` → `%LOCALAPPDATA%\Android\Sdk`）和 Android Studio 自带的 JBR，并写入 `android\local.properties`（不提交）。

`adb install` 失败时：`device still authorizing` 表示手机上还没点“允许 USB 调试”（解锁屏幕，或拔插数据线让它重新弹出）；`no devices/emulators found` 多半是连接断了，换线或换 USB 口。Samsung 手机还要关闭“自动拦截程序”（Auto Blocker），否则会拦截 USB 安装。

版本：Capacitor 9.2、React 19、Vite 8；Android `minSdk 26`（Android 8.0）、`compileSdk / targetSdk 37`、Gradle 9.8、AGP 9.4。`android/` 目录由 `npx cap add android` 生成并提交；网页产物复制进去的部分（`assets/public` 等）不提交，每次 `cap sync` 生成。

## 8. 风险与对策

| 风险 | 对策 |
|---|---|
| ZIP 很大（几百 MB），WebView 内存不足 | 用 fflate 按条目流式解压，逐个写文件；仍不行再换原生解压插件 |
| 网页端组件和后端 API、编辑功能耦合 | 只复用纯展示组件；耦合的组件先在 `frontend` 做不改行为的重构（props 注入数据），或在 `mobile` 里另写一个简化版 |
| 归档格式以后升级（`formatVersion` > 2） | 与后端一致：拒绝更新的版本并提示升级 App；归档格式变化时同步更新本文和 App |
| 本地进度在电脑端调整章节后错位 | 用 `部序号/章序号` 定位，找不到就忽略；后续可加章节标题作为辅助匹配 |
| 局域网模式暴露数据 | 默认关闭、只读、单接口、token 校验，见第 6 节 |

## 9. 分步计划与进度

| 步 | 内容 | 完成标准 | 状态 |
|---|---|---|---|
| 0 | 搭建 `mobile/`：Vite + React + Capacitor + Android 平台，配置 SDK 路径 | 空壳 App 能装到手机 / 模拟器上运行 | ✅ 2026-12-28 完成：`build-apk.cmd -Install` 装到 Samsung A14（Android 14）上运行正常 |
| 1 | 导入：选择 ZIP → 解析 → 保存到本地 → 书列表 | 导入真实导出的 ZIP，书名、作者、章节数正确 | ✅ 2026-12-28：真机上经系统文件选择器导入后端导出的 ZIP，结果正确；已含 4.2 的整本替换 |
| 2 | 浏览：书架、书单树、部 / 章目录 | 与电脑端的书单和目录结构一致 | 待开始 |
| 3 | 阅读：讲解富文本、大纲、图片缩放、标记与笔记只读显示 | 与网页端显示一致，标记位置正确 | 待开始 |
| 4 | 本地状态：阅读进度、书签、深色模式、字号 | 退出重进能回到上次位置；设置生效且保留 | 待开始 |
| 5 | 再次导入时按书合并 | 更新后的书内容变化，进度与书签保留；未包含的书不受影响 | 待开始 |
| 6 | 局域网同步（后端可选开关 + token） | 同一 Wi-Fi 下一键同步；未开启时后端行为不变，后端测试全部通过 | 待开始 |
| 7 | 打包 release APK 的脚本、使用说明 | 按说明能从零构建出 APK 并安装 | 待开始 |

每一步都单独提交，提交前在真实数据导出的 ZIP 上验证（见 [development-workflow.md](../development-workflow.md)）。
