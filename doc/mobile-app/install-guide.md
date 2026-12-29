# 把 App 装到手机上（操作手册）

> 对照着一步步做即可。技术细节见 [plan.md](./plan.md) 第 7 节。
> 本机目前一直用的是 **debug 版**（没有生成过 release 签名密钥），以后也建议继续用 debug 版，见文末“debug 和 release”。

## 0. 一句话版本（以后更新 App 时照这个做）

1. 手机用数据线连电脑，解锁屏幕。
2. 电脑上打开 PowerShell：

   ```powershell
   cd C:\Users\bob.zhu\Projects\Books-Core-Ideas\mobile
   .\build-apk.cmd -Install
   ```

3. 看到 `Success` 就装好了。手机上的书、阅读进度和书签都会保留。

第一次在这台电脑或这部手机上装，或者上面这步报错，看下面的详细步骤。

---

## 1. 电脑端准备（只需做一次，已完成的可跳过）

| 检查项 | 怎么确认 | 本机状态 |
|---|---|---|
| Android Studio（带 JBR） | 存在 `C:\Users\bob.zhu\Android\android-studio\jbr` | ✅ 已装 |
| Android SDK | 存在 `C:\Users\bob.zhu\Android\Sdk`（脚本会自动找到） | ✅ 已装 |
| Node.js | `node -v` 能输出版本号 | ✅ 24.14.1 |
| 依赖包 | `mobile\node_modules` 文件夹存在；没有就在 `mobile` 里运行 `npm.cmd install` | ✅ |
| 代理 | **第一次**打包要下载 Gradle 和 Android 依赖（约 10 分钟），需要本机代理 `127.0.0.1:7890` 在运行；以后再打包基本不用联网 | 按需开 |

注意：

- PowerShell 里要用 `npm.cmd`、`npx.cmd`，不要用 `npm`、`npx`（执行策略会拦截 `.ps1`）。
- 不需要改 `JAVA_HOME`：打包脚本自己会用 Android Studio 自带的 Java，系统里的 Java 8 不影响打包。

## 2. 手机端准备（每部手机只需做一次）

1. **打开开发者选项**：设置 → 关于手机 → 软件信息 → 连续点 **“版本号”** 7 次，输入锁屏密码，提示“开发者模式已启用”。
2. **打开 USB 调试**：设置 → 开发者选项 → 打开 **“USB 调试”**。
3. **Samsung 手机**：设置 → 安全和隐私 → **自动拦截程序（Auto Blocker）** → 关闭。否则会拦截从电脑安装的 App。
4. 用数据线连电脑（要能传数据的线，不能只是充电线），**解锁手机**，弹出“允许 USB 调试吗？”时勾选“始终允许这台计算机”，点 **允许**。

确认连上了：

```powershell
& "$env:USERPROFILE\Android\Sdk\platform-tools\adb.exe" devices
```

输出里有一行设备编号、后面是 `device`，就说明连好了：

| 显示 | 含义与处理 |
|---|---|
| `xxxx  device` | ✅ 正常 |
| `xxxx  unauthorized` | 手机上还没点“允许”：解锁手机，或拔插一次数据线让它重新弹出 |
| 什么都没有 | 换数据线 / 换 USB 口；确认 USB 调试已打开 |

## 3. 打包并安装

```powershell
cd C:\Users\bob.zhu\Projects\Books-Core-Ideas\mobile
.\build-apk.cmd -Install
```

脚本会依次：构建网页 → 复制到 Android 工程 → Gradle 打包 → 用 adb 安装到手机。最后输出：

```
APK: ...\mobile\android\app\build\outputs\apk\debug\app-debug.apk
Version 1.1.0, built 2026-12-29 09:40 (shown in the app's settings, under About)
Performing Streamed Install
Success
```

手机桌面上的 **Books Core Ideas Reader** 就是新版本。覆盖安装不会丢失手机上的书和阅读记录。打开 App 的 设置 → 关于，看到的版本和构建时间应与上面 `Version ... built ...` 一致，说明装上的就是这次打包。

只想打包、不安装：去掉 `-Install`，APK 在上面那个路径。

### 不用数据线：把 APK 传到手机上手动安装

1. 运行 `.\build-apk.cmd`（不加 `-Install`）。
2. 把 `mobile\android\app\build\outputs\apk\debug\app-debug.apk` 发到手机上（微信/QQ 文件传输、网盘、数据线拷贝都行）。
3. 在手机上点开这个 APK → 系统提示“不允许安装未知应用”时，按提示给当前 App（文件管理器 / 微信等）打开 **“允许安装未知应用”** → 返回继续安装。
4. Samsung 手机同样需要先关闭“自动拦截程序”。

## 4. 装好之后：把书放进 App

**方式一：局域网同步（推荐）**

1. 手机和电脑连同一个 Wi-Fi。
2. 电脑上在项目根目录运行：

   ```powershell
   cd C:\Users\bob.zhu\Projects\Books-Core-Ideas
   .\start-prod.cmd -MobileSync
   ```

   **电脑端代码有更新后（例如这次新增了“选择要同步的书”），第一次要加 `-Rebuild`**，否则跑的还是旧的程序：

   ```powershell
   .\start-prod.cmd -MobileSync -Rebuild
   ```

   如果报 `Java 8 found ... the backend needs Java 17 or newer`：系统的 `JAVA_HOME` 指向 IBM Java 8。在项目根目录建一个 `.java-home` 文件写上 JDK 17 的路径（只需一次，该文件不提交）：

   ```powershell
   Set-Content .java-home 'C:\Users\bob.zhu\jdk-17.0.19+10'
   ```

   启动后在电脑浏览器打开侧栏的 **Phone Sync** 页面（`http://localhost:8080/phone-sync`），上面有配对二维码、地址和配对码；控制台也会显示：

   ```
   Phone address : http://192.168.x.x:8090
   Over USB      : 127.0.0.1:8090
   Pairing code  : ABCDE-FGHJK
   ```

3. 手机 App：书库右上角 **⇅** → **扫码配对**，扫 Phone Sync 页面的二维码（App 会自己找能连上的地址；也可以手动填“电脑地址”和“配对码”，会记住）→ **选择要同步的书** → 勾选 → **同步选中的 N 本**。扫码用的是 Google 扫码组件，第一次会先下载；没有 Google Play 服务的手机请手动填写。
4. 手机提示“连不上电脑”：多半是 Windows 防火墙。第一次开启时 Windows 会弹窗问是否允许 Java 访问网络，要点允许；如果这个 Wi-Fi 被标成“公用网络”，把它改成“专用网络”（设置 → 网络和 Internet → Wi-Fi → 当前网络 → 网络配置文件类型）。改不了（如公司电脑）时用下面的 USB 数据线。

**方式一（续）：用 USB 数据线同步**（Wi-Fi 被防火墙挡住时）

1. 手机打开 USB 调试（第 3 节），用数据线连接电脑，手机上点“允许 USB 调试”。
2. 电脑用 `.\start-prod.cmd -MobileSync` 启动（只想走数据线、不在局域网开放端口时用 `.\start-prod.cmd -UsbOnly`）。电脑上要有 adb（装了 Android Studio / SDK Platform-Tools 即可，程序会自己找）。
3. Phone Sync 页面的 “USB cable” 一栏显示 “✓ Connected” 后，手机上照常 **扫码配对**（二维码里已包含 USB 地址 `127.0.0.1:8090`），或手动填 `127.0.0.1:8090` 和配对码。

**方式二：传 ZIP 文件**

1. 电脑端网页里用 **Migrate** 导出 ZIP。
2. 把 ZIP 传到手机上，App 书库右上角 **导入 ZIP** → 选择这个文件。

## 5. 常见问题

| 现象 | 处理 |
|---|---|
| `INSTALL_FAILED_UPDATE_INCOMPATIBLE` / “签名不一致” | 手机上装的版本和这次打包的签名不同（debug 和 release 混用，或换了电脑打包）。只能先卸载旧版再装——**卸载会删掉手机上的书、进度和书签**。卸载前先在 App 的 设置 → 阅读数据备份 → **导出备份**；装好、同步完书后再 **从备份恢复** |
| `device still authorizing` / `unauthorized` | 解锁手机，点“允许 USB 调试”；没弹出就拔插数据线 |
| `no devices/emulators found` | 数据线或 USB 口问题；或手机的 USB 调试被关了 |
| 安装被拦截（Samsung） | 关闭“自动拦截程序（Auto Blocker）” |
| Gradle 下载很久或失败 | 第一次打包需要代理 `127.0.0.1:7890` 在运行 |
| `Android SDK not found` | SDK 不在默认位置时，先 `$env:ANDROID_HOME = 'SDK 路径'` 再运行脚本 |
| 手机同步时提示“电脑端的版本不支持选择书” | 电脑端跑的还是旧程序：关掉后用 `.\start-prod.cmd -MobileSync -Rebuild` 重新启动 |

## 6. debug 和 release

- **debug 版**（`.\build-apk.cmd -Install`）：本机一直在用；体积大一些、可以用 Chrome 调试，自己用完全没问题。
- **release 版**（`.\build-apk.cmd -Release -Install`）：体积小、做过压缩。第一次运行会让你设一个密码，生成签名密钥 `%USERPROFILE%\.android\bci-reader-release.jks` 和 `mobile\android\keystore.properties`，**这两个文件务必备份**，丢了以后就没法覆盖升级。
- 两种版本签名不同，**不能互相覆盖安装**，切换必须先卸载（先导出阅读数据备份，装好后再恢复）。选定一种后一直用它。建议：继续用 debug 版。

## 7. 装完后建议检查一遍

- [ ] 书库能看到书，**🔍**（全文搜索）、**★**（笔记）、**⇅**（同步）、**⚙**（设置）按钮都在
- [ ] 🔍 全文搜索：第一次会显示“正在建立搜索索引”；搜中文和英文关键词都有结果；点片段进入阅读页并定位到那一处、关键词高亮；返回后结果还在
- [ ] 阅读页 🔍 章内查找：输入后显示“1/N”，↑ ↓ 跳转时当前一处（橙色）不被查找栏挡住；✕ 或手机返回键关闭查找栏
- [ ] 书级进度：读完一章（滚到底）返回书库，这本书显示“已读 x/y 章”和进度条，书页头部一致
- [ ] 书库排序与筛选：切换“按最近阅读 / 书名 / 导入时间”顺序会变；点“在读”等状态只显示对应的书；退出 App 再打开仍是上次的选择
- [ ] 同步结果：电脑端改一章讲解、加一条标记后同步，结果里这本书写着“讲解更新 1 章 · 新增 1 条标记”；没改的书汇总为“无变化 N 本”并折叠
- [ ] 沉浸式阅读：往下读时顶栏自动收起、只留顶部进度细线，正文不会跑到时间 / 电量图标下面；往上滑或单击正文空白处顶栏回来；章节标题较长时显示为两行
- [ ] 左右滑动：在正文中间向左滑到下一章、向右滑到上一章；上下滚动和选字时不会误翻章；从屏幕边缘滑仍是系统的“返回”；第一章右滑提示“已经是第一章”
- [ ] 排版：Aa 里切换字体（衬线 / 无衬线）、段间距、页边距立即生效，阅读位置不跳；看一下“衬线（宋体）”下中文是否真的是宋体（手机没有该字体时会显示为黑体）
- [ ] 批量删除：书库长按一本书进入选择模式（不会打开这本书）；勾选几本后点“删除 N 本”，确认后这些书消失并提示释放的空间；返回键退出选择模式；之后打开“从电脑同步”，这几本书默认没有勾选
- [ ] ⇅ 同步：能列出电脑上的书，勾选后只同步选中的
- [ ] ★ 笔记：标记 / 收藏 / 书签三个页签、搜索、按书筛选、随机一条、复制、“去原文”能跳到正文并闪烁
- [ ] 书的页面：目录 / 收藏 / 标记 / 书签页签
- [ ] 阅读：高亮可点开、☰ 大纲、🔖 加书签、Aa 字号和主题
- [ ] 屏幕常亮：在阅读页停留超过系统熄屏时间，屏幕不熄灭；回到书库后按系统设置正常熄屏；Aa 里关掉“阅读时屏幕常亮”后阅读页也会正常熄屏
- [ ] 状态栏：切换到 🌙 Midnight 主题，顶部状态栏变深色、时间和电量图标变白；切回浅色主题，状态栏变浅、图标变黑；“跟随系统”时随手机深色模式切换
- [ ] 设置 → 关于：版本和构建时间与打包时打印的一致；设置 → 书库的“共占用”与手机 设置 → 应用 → Books Reader → 存储 中的“数据”大致相同
- [ ] 书的页面：“从手机删除这本书”弹出的是 App 自己的确认框（显示会释放多少空间），点“取消”不会删除
- [ ] 设置 → 阅读数据备份：“导出备份”弹出系统分享面板，能存到网盘 / 发到微信；“从备份恢复”能选中这个文件并恢复
- [ ] 手机上划线：阅读页选中一段文字，底部出现“高亮 · 高亮并写笔记 · 取消”，且**不和系统的复制 / 分享菜单互相遮挡**；点“高亮”后正文出现高亮、章末标记列表多一条并标“未同步”；选中已有高亮的文字时提示“这里已经有标记”
- [ ] 标记详情：“写笔记 / 编辑笔记”能保存（换行保留）；“删除”先确认，底部“已删除 · 撤销”5 秒内点撤销能恢复；书页“标记”页签下方的“已删除（待上传）”里能恢复
- [ ] 标记回传：电脑端用新版本 `start-prod.cmd -MobileSync -Rebuild` 启动；手机同步页显示“待上传：…”，同步后结果里有“上传修改：已上传 N 条”；电脑端该章出现手机上的标记（📱），手机上删除的在 Saved Passages 的“🗑 Recently deleted”里，可恢复
- [ ] 备份带上未同步的修改：有“未同步”标记时导出备份，提示里写着“N 条未同步的标记修改”
