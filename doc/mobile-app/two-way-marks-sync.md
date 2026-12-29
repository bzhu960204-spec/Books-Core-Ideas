# 手机标记回传电脑：双向增量同步设计

> 2026-12-29 定稿（与用户逐项确认）。实现时按第 12 节的步骤推进，每完成一步更新第 13 节的进度表。
> 2026-12-29 第 1～7 步已实现；第 5、6 步待真机验收（第 13 节）。实现中的调整：笔记按 Markdown 保存与合并（7.3、9.1）。
> 相关文档：[plan.md](./plan.md)（手机 App 总体设计，第 4.2 节合并规则、第 6 节局域网同步）、[improvement-roadmap.md](./improvement-roadmap.md)（第 2 项“手机数据回传电脑”即本文）、[../explanation-marks/implementation.md](../explanation-marks/implementation.md)（电脑端标记与锚点算法）。

## 1. 背景与目标

手机 App 目前对收藏、标记**只读**：数据从电脑单向流到手机（迁移 ZIP / 局域网同步），手机重新同步时整本书被替换。用户希望在手机上也能**划线（高亮）、写笔记、删除标记**，并且：

- 手机上的修改**增量回传**到电脑，补充电脑上没有的；
- 电脑上的修改照旧同步到手机，补充手机上没有的；
- 两边都改了的时候**不丢任何一方写的内容**；
- 手机上**误删可以找回**。

## 2. 已确认的决定

| 问题 | 决定 |
|---|---|
| 范围 | 只做**讲解标记**（`ExplanationMark`）：在手机上新建高亮、编辑笔记、删除。章节收藏、手机书签、阅读进度不回传（第 14 节）。 |
| 两边都改了同一条笔记 | 保留电脑的笔记，在后面追加“——手机上的修改（日期）——”和手机的内容；结果里标为“冲突，已合并”。 |
| 手机上修改带格式的笔记 | 手机只提供纯文本编辑。原笔记有格式（加粗、列表、链接等）时提示“保存后会变成纯文本，确定修改吗？”；没有格式的直接改。（实现时：笔记是 Markdown，编辑原文不丢格式，只有旧的 HTML 笔记才提示，见 9.1。） |
| 同步操作 | 手机点“同步”时**先上传修改，再下载书**；没上传成功的修改保留到下次。不单独做“上传”按钮。 |
| 手机删除 | 三层保护：① 确认 + 5 秒内可“撤销”；② 同步前可在“已删除（待上传）”里恢复；③ 电脑端不真删，进“最近删除的标记”，保留 30 天可恢复。 |
| 修改与删除冲突 | **修改优先于删除**：一方删除、另一方修改过 → 保留并采用修改后的内容。 |

## 3. 总体流程

```
手机                                              电脑（同步端口）
 │ 阅读页划线 / 改笔记 / 删除
 │   └─ 写入本地“待上传修改”（markEdits），书本身（book.json）不动
 │      显示 = book.json 里的标记 ⊕ 待上传修改
 │
 │ 点“同步”
 │ ① POST /api/mobile-sync/marks  {edits: [...]}  ─────────►  逐条合并（第 7 节）
 │                                                 ◄─────────  {results: [...]}（每条一个结果）
 │    成功的修改标为“已确认”，失败的保留
 │ ② 照旧下载选中的书（GET /export?ids=…）   ─────────►  导出 ZIP（已包含刚合并的修改）
 │ ③ 导入成功的书：清除它“已确认”的修改
 ▼
```

关键点：

- 每条标记有一个**永久编号 `uid`**（UUID），两边都按 uid 认同一条标记（第 4 节）。
- 手机的修改不直接写进 `book.json`，而是叠加显示；电脑同步下来覆盖 `book.json` 时，**还没上传或还没确认的修改不会丢**。
- 冲突在**电脑端**合并，规则只有一份，结果逐条返回给手机显示。

## 4. 数据模型

### 4.1 电脑端：`explanation_marks` 表（Flyway `V15__mark_sync.sql`）

新增列：

| 列 | 类型 | 说明 |
|---|---|---|
| `uid` | `VARCHAR(36) NOT NULL`，唯一索引 | 永久编号。迁移时给已有标记补上（H2：`UPDATE explanation_marks SET uid = RANDOM_UUID()`），再加 `NOT NULL` 和唯一索引。新建标记由服务端生成；手机新建的用手机生成的。 |
| `deleted_at` | `TIMESTAMP NULL` | 软删除时间。非空 = 在“最近删除”里。 |
| `deleted_by` | `VARCHAR(16) NULL` | 谁删的：目前只有 `phone`（电脑上自己删除仍是真删除，不变）。 |
| `anchor_stale` | `BOOLEAN NOT NULL DEFAULT FALSE` | 锚点是按旧版讲解生成的，需要电脑前端重新定位（第 7.4 节）。 |
| `source` | `VARCHAR(16) NOT NULL DEFAULT 'desktop'` | 标记来源：`desktop` / `phone`，用于界面上的小标识和排查问题。 |

实体 `ExplanationMark` 同步加字段（`SchemaConvergenceTest` 会核对实体与迁移一致）。

**所有读取标记的地方都要排除 `deleted_at IS NOT NULL`**。实现时用 `grep` 逐个检查 `ExplanationMarkRepository` 的方法和调用方，至少包括：

- `findRows` / `findRowsByBookId` / `findRowsByChapterId`（标记列表、Saved Passages 页）；
- `findByChapterIdOrderByIdAsc`（`BookArchiveBuilder` 导出、`updateAnchors`）；
- 书和章节上的标记计数；
- `MarkService.updateNote` / `delete` 按 id 查找时，已软删除的视为不存在（404）。

### 4.2 迁移归档（`book.json`）

- `MarkArchiveDto` 增加可选字段 `uid`，导出时带上；**已软删除的标记不导出**。
- 导入（`BookTreeWriter`）时：带 `uid` 且库里没有这个 uid → 沿用；没有 `uid` 或已被占用 → 生成新的。
- `formatVersion` 仍为 **2**：只是多一个可选字段，旧版电脑端和旧版手机 App 都会忽略它（Spring Boot 默认不因未知字段报错；手机端只读用到的字段）。

### 4.3 手机端：IndexedDB `markEdits` 表（库版本 3 → 4）

主键 `uid`，每条标记最多一条记录（保存“它现在应该是什么样”），索引 `bookKey`：

```js
{
  uid,                         // 标记的永久编号；新建时 crypto.randomUUID()
  bookKey, chapterKey,         // 手机上的定位（plan.md 4.2）
  bookTitle, bookAuthor, chapterTitle, partTitle,  // 发给电脑核对用
  op: 'create' | 'update' | 'delete',
  anchor: { quote, prefix, suffix, startOffset, endOffset },  // create：新锚点；update / delete：取自 book.json，电脑上已真删除时用来重建（7.2）
  note,                        // create / update 后的笔记（Markdown；手机写的纯文本原样保存，见 9.1）
  baseNote,                    // update / delete：修改前、电脑给的笔记原文（用于判断电脑是否改过）
  explanationHash,             // create：生成锚点时这章讲解原文的 SHA-256（第 7.4 节）
  editedAt,                    // ISO 时间
  state: 'pending' | 'acked',  // acked = 电脑已确认，等这本书下次下载成功后清除
  result,                      // 最近一次上传的结果（status、message），用于界面提示
}
```

同一条标记的多次修改**合并为一条**：

| 已有记录 | 新操作 | 合并后 |
|---|---|---|
| 无 | 新建 | `create` |
| 无 | 改笔记 | `update`，`baseNote` = book.json 里的笔记 |
| 无 | 删除 | `delete`，`baseNote` = book.json 里的笔记 |
| `create` | 改笔记 | 仍是 `create`，`note` 更新 |
| `create` | 删除 | **删掉这条记录**（电脑从没见过它，不用上传） |
| `update` | 改笔记 | 仍是 `update`，`note` 更新，`baseNote` 不变 |
| `update` | 删除 | `delete`，`baseNote` 不变 |
| `delete` | 恢复（撤销 / 从“已删除”恢复） | 回到删除前的记录（`update` 或无） |
| 任意 `acked` | 新操作 | 按上表从头开始，`baseNote` 取 acked 记录的结果 |

**显示规则**（纯函数 `applyMarkEdits(bookMarks, edits)`，阅读页、书页、笔记页、全文搜索都用它）：book.json 的标记按 uid 叠加 `markEdits` —— `create` 追加，`update` 替换笔记，`delete` 隐藏；`delete` 的标记另外出现在笔记页“已删除（待上传）”里。

**没有 uid 的标记**（电脑端还没升级时导出的书）在手机上只读，点开时提示“请先更新电脑端并重新同步这本书，才能在手机上修改”。

手机里现在按“本章第几条标记”定位（`?mark=<序号>`、笔记索引的 `markIndex`），实现时改为按 `uid`（`?mark=<uid>`），没有 uid 时退回序号。

## 5. 接口

### 5.1 `POST /api/mobile-sync/marks`（同步端口，需配对码）

请求：

```json
{
  "edits": [
    {
      "uid": "6f1c…",
      "op": "create",
      "book": { "title": "原子习惯", "author": "James Clear" },
      "chapter": { "key": "0/1", "title": "第2章 复利", "partTitle": "第一部分 基础" },
      "anchor": { "quote": "习惯是复利的结果", "prefix": "……", "suffix": "……", "startOffset": 120, "endOffset": 128 },
      "explanationHash": "9b2e…",
      "note": "<p>重点</p>",
      "editedAt": "2026-12-29T10:20:00Z"
    },
    { "uid": "a03d…", "op": "update", "book": {…}, "chapter": {…}, "baseNote": "<p>旧</p>", "note": "<p>新</p>", "editedAt": "…" },
    { "uid": "c77e…", "op": "delete", "book": {…}, "chapter": {…}, "baseNote": "<p>…</p>", "editedAt": "…" }
  ]
}
```

响应（与请求一一对应，HTTP 200；整体格式错误才返回 400）：

```json
{
  "results": [
    { "uid": "6f1c…", "status": "applied" },
    { "uid": "a03d…", "status": "merged", "message": "电脑上也改过这条笔记，两份内容已合并" },
    { "uid": "c77e…", "status": "kept", "message": "电脑上改过这条标记，没有删除" }
  ]
}
```

| status | 含义 | 手机端处理 |
|---|---|---|
| `applied` | 按手机的修改生效 | 标为 `acked` |
| `merged` | 两边都改了笔记，已合并保留两份 | 标为 `acked`，结果里列为冲突 |
| `kept` | 手机要删，但电脑改过，没删 | 标为 `acked`，结果里注明；下次下载后这条标记会回到手机上 |
| `restored` | 手机改了一条电脑已删除的标记，已恢复并采用手机内容 | 标为 `acked`，结果里注明 |
| `failed` | 找不到书 / 章节，或内容不合法 | **保留**为 `pending`，显示 `message` |

**可安全重试**：同一批修改重复发送，结果相同、不会重复生效（第 7 节每条规则都是幂等的）。唯一的区别：`restored` 重发时标记已恢复，返回 `applied`；手机端对两者的处理相同（标为 `acked`）。`merged` 重发时电脑按分隔行识别出已合并过，不会再追加一次。

### 5.2 同步端口过滤器（`MobileSyncFilter`）

- 白名单从“全部 GET”改为按方法 + 路径：`GET /ping`、`GET /books`、`GET /export`、**`POST /marks`**；其余一律 404。
- `POST /marks` 额外限制：`Content-Type: application/json`（否则 415）；请求体不超过 **1 MB**（超出返回 413，不读入内存）；每次最多 **500** 条修改（超出 400）。
- 配对码校验、错误次数锁定照旧。

### 5.3 电脑端“最近删除的标记”（主端口，仅本机）

| 接口 | 说明 |
|---|---|
| `GET /api/marks/trash` | 软删除的标记，最近删除的在前（含书名、章节、原文、笔记、删除时间、来源） |
| `POST /api/marks/{id}/restore` | 恢复：清空 `deleted_at` / `deleted_by` |
| `DELETE /api/marks/{id}?permanent=true` | 从“最近删除”里永久删除一条 |
| `DELETE /api/marks/trash` | 清空“最近删除” |

启动时（以及每天一次）永久删除 `deleted_at` 早于 30 天的标记。

## 6. 书和章节的对应

手机发来的是书名 + 作者 + 章节位置 + 章节标题，电脑按以下顺序找：

1. **书**：按与手机相同的规则（去首尾空白、不区分大小写的书名 + 作者，见 `archive.js` 的 `bookKey`）在库里找；找不到 → `failed`“电脑上没有这本书”。
2. **章节**：按位置（`部序号/章序号`，与 `chaptersOf` 的排序规则一致：按 `orderIndex` 排）找到章，再**核对章节标题**：
   - 标题一致 → 用这一章；
   - 不一致（电脑端调整过目录）→ 在全书按“部标题 + 章标题”找，唯一匹配就用它；
   - 还找不到 → `failed`“这一章在电脑上已调整，请先同步这本书”。

## 7. 合并规则（电脑端 `MarkSyncService`，一个事务处理一条修改）

判断“电脑上是否改过这条笔记”**比较内容，不比较时间**：电脑端修改讲解会重新定位标记、刷新 `updatedAt`，用时间判断会产生假冲突。笔记比较前统一处理（去首尾空白，`null` 视为空）。

### 7.1 新建（`create`）

| 电脑上的情况 | 处理 | 结果 |
|---|---|---|
| uid 不存在 | 在对应章节插入：`source = phone`，锚点和笔记用手机的；锚点按第 7.4 节决定是否 `anchor_stale` | `applied` |
| uid 已存在（重传） | 不再插入 | `applied` |

### 7.2 修改笔记（`update`）

设电脑当前笔记为 `current`，手机修改前为 `base`，手机修改后为 `mine`：

| 情况 | 处理 | 结果 |
|---|---|---|
| `current == mine` | 已是这个内容（重传或两边改得一样） | `applied` |
| `current == base` | 电脑没改过 → 笔记改为 `mine` | `applied` |
| `current != base` | 两边都改了 → 笔记改为 `current` + 分隔 + `mine`（7.3） | `merged` |
| 标记在“最近删除”里 | 恢复，笔记改为 `mine` | `restored` |
| uid 不存在（电脑上已真删除） | 按手机的标记重新建回来（需要锚点：手机在 `update` 里也带上 `anchor`，见 4.3 实现说明） | `restored` |

> 实现说明：为了支持最后一行，手机的 `update` / `delete` 记录也保存这条标记的 `anchor`（取自 book.json，见 4.3），上传时一并发送；电脑端只在需要重建时使用。

### 7.3 冲突时的合并格式

笔记是 **Markdown**（V14 起；电脑端用 react-markdown 显示，不渲染原始 HTML），所以合并格式也用 Markdown（2026-12-29 实现时由 HTML 改为 Markdown）：

```markdown
{电脑上的笔记}

---

*—— 手机上的修改（2026-12-29 10:20）——*

{手机上的笔记}
```

合并后超过笔记长度上限（`MarkService.MAX_NOTE` = 10000）时，手机部分截断并以“…（手机内容过长，已截断）”结尾。

### 7.4 锚点与讲解版本

手机生成锚点用的是共享的 `captureAnchor`（`frontend/src/utils/explanationAnchor.js`），与电脑端完全一致，但手机上的讲解可能比电脑旧。手机在 `create` 里带上 `explanationHash`（这章讲解原文 `explanation.content` 的 SHA-256，十六进制）：

- 与电脑当前讲解的哈希一致 → 锚点可信，`anchor_stale = false`；
- 不一致 → 照样保存，`anchor_stale = true`。电脑前端打开这一章时，对 `anchor_stale` 的标记用现有的 `relocateAnchors` 重新定位，并通过现有的 `PUT /api/chapters/{id}/marks/anchors` 写回（找到 → 新锚点；找不到 → `orphaned = true`）；`updateAnchors` 写回时清除 `anchor_stale`。

两端计算哈希的输入必须是**同一个字符串**：数据库里的 `content` 原文，也就是导出到 book.json 的 `explanation.content`，不做任何处理。

### 7.5 删除（`delete`）

| 情况 | 处理 | 结果 |
|---|---|---|
| `current == base`（电脑没改过） | **软删除**：`deleted_at = now`、`deleted_by = phone` | `applied` |
| `current != base`（电脑改过） | 不删（修改优先） | `kept` |
| 已在“最近删除”里 / uid 不存在 | 无事可做 | `applied` |

## 8. 删除保护（三层）

1. **当下撤销**：手机上删除前确认“删除这条标记？”；删除后底部提示“已删除 · 撤销”，停留 5 秒，点“撤销”恢复（即撤掉 `markEdits` 里这笔删除）。
2. **同步前恢复**：笔记页“标记”页签下方新增“已删除（待上传）”分组，列出 `op = delete` 且未确认的标记，每条可“恢复”。同步页上传前显示“待上传：新增 2 · 修改 1 · **删除 1**”，删除的条目可以展开查看。
3. **电脑端兜底**：手机传来的删除只做软删除，进“最近删除的标记”（5.3），保留 30 天，可一键恢复；恢复后下次同步回到手机。

## 9. 界面

### 9.1 手机端

- **划线**：阅读页选中正文文字后，底部出现操作条“高亮 · 高亮并写笔记 · 取消”（代替依赖系统选区菜单）。用 `captureAnchor(正文根元素, 选区)` 生成锚点；与已有标记重叠时提示“这里已经有标记”并打开那条。
- **标记详情**（现有 `MarkDetail`）：增加“编辑笔记”“删除”。编辑用多行文本框，内容按原样保存（纯文本就是合法的 Markdown，两端都能正确显示；换行保留）。原笔记是 Markdown 时直接编辑它的原文，格式不会丢；只有旧的 HTML 笔记（含 `<p>`、`<strong>` 等标签）编辑时会变成纯文本，这时先提示“保存后会变成纯文本，确定修改吗？”（第 2 节）。（2026-12-29 实现时调整：原计划保存为 `<p>` HTML，但电脑端按 Markdown 显示笔记、不渲染 HTML。）
- **未同步标识**：`pending` 的标记在列表、详情里显示小标签“未同步”；`failed` 的显示“上传失败：原因”。
- **同步页**：连接成功后显示待上传数量；同步结果在现有“导入完成”面板之前增加“上传修改”一段：“已上传 N 条 · 合并冲突 M 条 · 未删除 K 条 · 失败 F 条”，冲突和失败逐条列出。
- **旧版电脑端**：`POST /marks` 返回 404 时，提示“电脑端版本不支持接收手机上的修改，请更新电脑端（start-prod.cmd -MobileSync -Rebuild）”，并**继续下载**（修改保留在手机上）。

### 9.2 电脑端

- Saved Passages 页（`frontend/src/pages/SavedPassagesPage.jsx`）增加“最近删除”入口：列表 + 恢复 / 永久删除 / 清空。
- 来自手机的标记（`source = phone`）显示一个小标识 📱（可选）。
- 打开章节时处理 `anchor_stale`（7.4），放在现有的讲解阅读加载流程里（`pages/bookDetail/useExplanationReader.js` 一带）。

## 10. 手机端同步流程（`SyncPage`）

1. 测试连接（`/ping`），读取书目（`/books`），用户选书 —— 与现在相同。
2. **上传**：如果 `markEdits` 里有 `pending`，`POST /marks`。
   - 网络错误 / 401 / 429 → 停止，显示错误，**不下载**（避免用户误以为已同步）。
   - 404（旧版电脑端）→ 提示后继续下载（9.1）。
   - 成功 → 按结果更新每条记录：`failed` 保留 `pending`，其余标为 `acked`。
3. **下载**：与现在相同。上传成功但这里失败时，`acked` 的修改仍然叠加显示，手机上看到的仍是修改后的样子。
4. **清理**：每本**导入成功**的书，删除它所有 `acked` 的修改（新 book.json 已包含合并结果）。没选中下载的书，其 `acked` 修改保留到那本书下次被下载。

## 11. 备份、安全与兼容

- **备份**（`backup.js`）：`backupVersion` 升到 2，加入 `markEdits`（只含 `pending` 和 `acked`）。恢复时按 uid 合并，手机上已有的以 `editedAt` 较新者为准。读取 v1 备份照常。
- **安全**：同步端口第一个写接口，限制见 5.2；只能新增、修改、软删除**标记**，不能修改书、章节、讲解；笔记仍在显示时经 DOMPurify 清洗（`normalizeReviewContent`），服务端限制长度（原文 ≤ 10000、前后文 ≤ 200、笔记 ≤ 10000，超出截断或返回 `failed`）。明文 HTTP 的取舍同 plan.md 第 6 节：只在家庭 Wi-Fi 上临时开启。
- **兼容**：

| 电脑端 | 手机端 | 结果 |
|---|---|---|
| 新 | 新 | 完整功能 |
| 新 | 旧 | 旧 App 忽略 `uid`，照旧只读 |
| 旧 | 新 | 书里没有 `uid` → 已有标记只读；新建的标记上传时 404 → 提示更新电脑端，修改保留在手机上 |

## 12. 实施步骤

每一步都能单独验收；后端步骤用 `-Dtest=…` 跑相关测试，最后跑全量（JDK 17：`C:\Users\bob.zhu\jdk-17.0.19+10`，或在仓库根目录 `.java-home` 写入该路径）。

| 步 | 内容 | 完成标准 |
|---|---|---|
| 1 | 电脑端数据：`V15__mark_sync.sql`（uid、软删除、`anchor_stale`、`source`），实体，所有查询排除软删除；归档导出 / 导入 `uid` | 迁移测试通过；已有标记都有唯一 uid；软删除的标记不出现在任何列表和导出中；导出再导入 uid 不变 |
| 2 | 合并服务 `MarkSyncService` + `POST /api/mobile-sync/marks` + 过滤器改造 | 第 7 节每一行一个测试（`MarkSyncServiceTest`）；`MobileSyncTest` 覆盖配对码、请求体上限 413、条数上限、旧接口不受影响；重复提交同一批结果相同 |
| 3 | 电脑端“最近删除”接口和界面，30 天自动清理；`anchor_stale` 的重新定位 | 接口测试；前端组件测试（恢复、清空）；手动：手机删除 → 电脑“最近删除”里能看到并恢复 |
| 4 | 手机数据层：IndexedDB v4 `markEdits`、合并规则（4.3 表）、`applyMarkEdits`、按 uid 定位标记、笔记索引和全文搜索叠加修改 | 纯函数单元测试覆盖 4.3 两张表；旧数据库升级不丢数据 |
| 5 | 手机界面：选中划线、编辑笔记（格式提示）、删除确认 + 5 秒撤销、“未同步”标识、“已删除（待上传）”恢复 | 浏览器手机尺寸逐项验证；真机确认选中文字后的操作条不和系统菜单冲突 |
| 6 | 手机同步：先上传再下载（第 10 节）、结果展示、`acked` 清理、旧版电脑端提示；备份 v2 | 端到端：手机新建 / 修改 / 删除 → 同步 → 电脑上看到；电脑同时改同一条 → 合并；断网重试不重复 |
| 7 | 文档：plan.md（4.4、5、6 节）、install-guide.md 检查清单、improvement-roadmap.md 第 2 项 | 文档与实现一致 |

### 12.1 测试清单（端到端，第 6 步验收用）

- [x] 手机划线 + 写笔记 → 同步 → 电脑该章出现这条标记，笔记一致，标有 📱
- [x] 手机修改电脑上的笔记（电脑没动）→ 同步 → 电脑笔记被更新
- [x] 两边同时改同一条笔记 → 同步 → 电脑笔记为“电脑内容 + 分隔 + 手机内容”，手机结果显示“合并冲突 1 条”，下载后手机也是合并后的内容
- [x] 手机删除一条电脑没动过的标记 → 同步 → 电脑列表里消失，“最近删除”里有，恢复后再同步回到手机
- [x] 手机删除一条电脑上改过笔记的标记 → 同步 → 电脑不删，手机结果显示“未删除 1 条”，下载后标记回到手机
- [x] 手机删除后 5 秒内撤销 / 同步前在“已删除（待上传）”恢复 → 同步 → 电脑上什么都没变
- [x] 电脑端改过讲解后，手机在旧讲解上划线 → 同步 → 电脑打开该章时自动重新定位（找到就高亮，找不到就标为失效）
- [x] 同步时断网 → 修改仍是“未同步”；恢复网络再同步 → 电脑上只生效一次
- [x] 电脑端调整过目录（插入一章）→ 手机上对后面章节的修改仍能对上
- [ ] 旧版电脑端 → 手机提示更新电脑端，书照常下载，修改保留（单元测试覆盖 404 处理，待真机）
- [ ] 导出阅读数据备份 → 清空 App → 恢复 → 未同步的修改还在（单元测试覆盖，待真机）

以上打勾的项由 `mobile/src/data/markSync.e2e.test.js` 对真实后端跑通（用手机端自己的数据函数做修改、上传、重新下载；“重新定位”的电脑端界面在第 3 步手动验证过）。真机上的完整同步（原生 HTTP 和下载）仍需在手机上走一遍。

## 13. 进度

| 步 | 内容 | 状态 | 完成日期 / 验证 |
|---|---|---|---|
| 1 | 电脑端数据（uid、软删除、归档） | ✅ | 2026-12-29：`V15__mark_sync.sql`（`UID` 另设库默认值 `RANDOM_UUID()`，纯 SQL 插入也有 uid）；仓库查询全部排除软删除（`findByChapterIdAndDeletedAtIsNullOrderByIdAsc`、`findByIdAndDeletedAtIsNull`、`countByBookIdAndDeletedAtIsNull` 等）；导入时 uid 不是 UUID 或已占用则重新生成。测试：`SchemaConvergenceTest`、`ReadingApiTest.softDeletedPassagesAreHidden`、`MigrationArchiveTest.markUidsInTheArchive`；后端全量 236 个通过 |
| 2 | 合并服务与同步接口 | ✅ | 2026-12-29：`MarkSyncService`（每条修改一个事务；已有 uid 的标记直接按 uid 处理，只有新建 / 重建时才按第 6 节找书和章节）、`POST /api/mobile-sync/marks`、`MobileSyncFilter` 按“方法 + 路径”放行，JSON 校验（415）与 1 MB 上限（413，含 chunked）。测试：`MarkSyncServiceTest`（15 个，覆盖第 7 节每一行与重发）、`MobileSyncTest` 新增 2 个；后端全量 253 个通过 |
| 3 | 电脑端“最近删除”与重新定位 | ✅ | 2026-12-29：`GET/DELETE /api/marks/trash`、`POST /api/marks/{id}/restore`、`DELETE /api/marks/{id}?permanent=true`（只删“最近删除”里的）；`MarkTrashPurge` 启动时及每天清理 30 天前的；`MarkDto` 增加 `anchorStale`、`source`，`updateAnchors` 清除 `anchor_stale`。前端：Saved Passages 页“🗑 Recently deleted”对话框（`RecentlyDeletedDialog`，恢复 / 永久删除 / 清空）、📱 标识；打开章节时 `useExplanationReader` 用 `planStaleRelocation` 重新定位 `anchorStale` 的标记（每条一次）。测试：`ReadingApiTest` 新增 2 个，后端全量 255 个通过；前端新增 `RecentlyDeletedDialog.test`、`markReanchor.test`、阅读页 1 个，前端全量 423 个通过、lint 通过。手动（独立内存库）：同步端口删除 → “最近删除”出现 → 恢复后回到列表；手机按旧讲解新建 → 打开该章自动定位并清除标记 |
| 4 | 手机数据层 | ✅ | 2026-12-29：`mobile/src/data/markEdits.js`（`nextEdit` 合并规则、`applyMarkEdits` 叠加显示、`pendingDeletes` / `pendingCounts`、`chapterMarks` / `findLinkedMark`、`saveMarkEdit`、`newUid`、`explanationHash`）；IndexedDB v4 `markEdits`（`markEditStore`：`update` 单事务读改写、`deleteAcked`）；笔记索引带 `uid`（`NOTES_VERSION` 3），阅读页 / 书页 / 笔记页叠加修改，`?mark=<uid>`（无 uid 时退回序号）。说明：已删除（待上传）的标记要先恢复才能改；`acked` 的记录再改时以它的结果为 base（`merged` 的结果手机不知道，再改会被电脑再合并一次，不丢内容）。全文搜索只搜讲解正文，不含标记，无需叠加。测试：`markEdits.test`（4.3 两张表逐行）、`db.upgrade.test`（v3 → v4 不丢数据）、`notes.test` 新增 2 个；手机端全量 90 个通过、lint、build 通过 |
| 5 | 手机界面 | 🟡 浏览器已验收，待真机 | 2026-12-29：阅读页选中文字后底部操作条“高亮 · 高亮并写笔记 · 取消”（与已有标记重叠时提示并打开那条）；标记详情“写笔记 / 编辑笔记 / 删除”（无 uid 的标记显示需更新电脑端的提示）；笔记按 Markdown 原样保存，只有旧的 HTML 笔记编辑前提示会变成纯文本；删除确认 + 5 秒“撤销”（撤销恢复删除前的原记录，手机上新建的标记也能撤回）；“未同步” / “上传失败”标签、📱 标识；书页和笔记页“已删除（待上传）”可恢复。同时把第 2 步的合并分隔改为 Markdown（7.3）。代码：`components/useMarkEditing.jsx`、`components/markEditing.jsx`。测试：`useMarkEditing.test`（7 个）；手机端全量 97 个、lint、build 通过；后端同步测试 25 个通过。浏览器（390×844，独立后端导出的 ZIP 导入）逐项验证通过。**待办：真机确认选中文字后的操作条不和系统菜单冲突** |
| 6 | 手机同步流程与备份 | 🟡 端到端脚本通过，待真机 | 2026-12-29：`SyncPage` 先上传再下载（网络错误 / 401 / 429 停止且不下载；404 提示更新电脑端并继续下载），“待上传：新增 · 修改 · 删除”（删除可展开），“上传修改”结果（已上传 / 合并冲突 / 未删除 / 已恢复 / 失败，逐条列出），导入成功的书清除 `acked`；`sync.js uploadMarkEdits`（每批 500 条，每批结果立即落库）；`markUpload.js`（请求体、结果处理、汇总）。备份 v2 含 `markEdits`（pending + acked），恢复按 uid 合并、`editedAt` 较新者为准，v1 照常读取。测试：`markUpload.test`、`syncUpload.test`、`backup.test` 新增 3 个；手机端全量 108 个通过、lint、build 通过；`markSync.e2e.test`（设置 `BCI_E2E_SYNC` 时运行）对独立后端跑通 12.1 前 9 项 |
| 7 | 文档更新 | ✅ | 2026-12-29：plan.md（目标与范围、4.3 / 4.4 手机上改标记、第 5 节 `markEdits` 与备份 v2、第 6 节同步端口的写接口与“先上传再下载”、第 8 节风险、第 10 节真机清单）、install-guide.md 第 7 节检查清单新增 4 项、improvement-roadmap.md（约定、第 2 项与进度表）、saved-passages-page.md 新增 3.1（Recently deleted、📱、`anchorStale`） |

## 14. 不做 / 以后

- 章节收藏、手机书签、阅读进度回传：数据结构（uid + 待上传区 + 服务端合并）可以照搬，按需再做。
- 手机上的富文本编辑：先只支持纯文本。
- 手机上直接查看电脑的“最近删除”：恢复在电脑上做，下次同步带回手机。
- 多台手机同时回传：规则本身支持（按 uid + 内容比较），但未专门测试。
- 自动 / 后台同步：仍由用户在同步页手动触发。
