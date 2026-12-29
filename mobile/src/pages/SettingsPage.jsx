import BackupSection from '../components/BackupSection.jsx'
import DisplaySettings from '../components/DisplaySettings.jsx'
import { TopBar } from '../components/ui.jsx'
import { libraryIndex } from '../data/db.js'
import { ensureSize } from '../data/library.js'
import { paths } from '../router.js'
import { readerStyle, useSettings } from '../settingsContext.js'
import { formatSize, goBack, useAsync } from '../util.js'

async function loadStats() {
  const records = []
  for (const record of await libraryIndex.listBooks()) {
    records.push(await ensureSize(record).catch(() => record))
  }
  return {
    books: records.length,
    chapters: records.reduce((n, b) => n + b.chapterCount, 0),
    images: records.reduce((n, b) => n + b.imageCount, 0),
    bytes: records.reduce((n, b) => n + (b.sizeBytes ?? 0), 0),
  }
}

function buildLabel() {
  const time = new Date(import.meta.env.VITE_BUILD_TIME)
  const pad = (n) => String(n).padStart(2, '0')
  const when = Number.isNaN(time.getTime()) ? ''
    : `${time.getFullYear()}-${pad(time.getMonth() + 1)}-${pad(time.getDate())} ${pad(time.getHours())}:${pad(time.getMinutes())}`
  return `版本 ${import.meta.env.VITE_APP_VERSION}${when ? ` · 构建于 ${when}` : ''}${import.meta.env.DEV ? '（开发模式）' : ''}`
}

export default function SettingsPage() {
  const { data } = useAsync(loadStats, [])
  const settings = useSettings()
  return (
    <div className="page">
      <TopBar title="设置" onBack={() => goBack(paths.library())} />
      <main className="content">
        <h2 className="section-title">阅读</h2>
        <DisplaySettings />
        <div className="reader preview" {...readerStyle(settings)}>
          <PreviewText />
        </div>

        <h2 className="section-title">书库</h2>
        {data && (
          <p className="muted">
            {data.books} 本书 · {data.chapters} 章 · {data.images} 张图片
            {data.books > 0 && ` · 书和图片共占用 ${formatSize(data.bytes)}`}
          </p>
        )}
        <p className="muted small">
          阅读进度、书签和这些设置只保存在这台手机上。再次导入同一本书（书名和作者相同）会更新内容，进度和书签保留。
          每本书占用的空间显示在书的页面上，不需要的书可以在那里删除。
        </p>

        <h2 className="section-title">阅读数据备份</h2>
        <BackupSection />

        <h2 className="section-title">关于</h2>
        <p className="muted small">Books Core Ideas Reader · 只读阅读器 · 数据格式：迁移 ZIP v2</p>
        <p className="muted small">{buildLabel()}</p>
      </main>
    </div>
  )
}

function PreviewText() {
  return (
    <div className="review-bank-content review-reader-content">
      <p>预览：习惯是自我提升的复利。每天进步 1%，一年后你会进步 37 倍。</p>
      <p>Habits are the compound interest of self-improvement.</p>
    </div>
  )
}
