import DisplaySettings from '../components/DisplaySettings.jsx'
import { TopBar } from '../components/ui.jsx'
import { libraryIndex } from '../data/db.js'
import { paths } from '../router.js'
import { useSettings } from '../settingsContext.js'
import { goBack, useAsync } from '../util.js'

async function loadStats() {
  const books = await libraryIndex.listBooks()
  const estimate = await navigator.storage?.estimate?.().catch(() => null)
  return {
    books: books.length,
    chapters: books.reduce((n, b) => n + b.chapterCount, 0),
    images: books.reduce((n, b) => n + b.imageCount, 0),
    usage: estimate?.usage,
  }
}

export default function SettingsPage() {
  const { data } = useAsync(loadStats, [])
  const { fontScale, lineHeight } = useSettings()
  return (
    <div className="page">
      <TopBar title="设置" onBack={() => goBack(paths.library())} />
      <main className="content">
        <h2 className="section-title">阅读</h2>
        <DisplaySettings />
        <div className="reader preview" style={{ '--reader-font-scale': fontScale, '--reader-line-height': lineHeight }}>
          <PreviewText />
        </div>

        <h2 className="section-title">书库</h2>
        {data && (
          <p className="muted">
            {data.books} 本书 · {data.chapters} 章 · {data.images} 张图片
            {data.usage ? ` · 网页存储约 ${(data.usage / 1024 / 1024).toFixed(1)} MB` : ''}
          </p>
        )}
        <p className="muted small">
          阅读进度、书签和这些设置只保存在这台手机上。再次导入同一本书（书名和作者相同）会更新内容，进度和书签保留。
        </p>

        <h2 className="section-title">关于</h2>
        <p className="muted small">Books Core Ideas Reader · 只读阅读器 · 数据格式：迁移 ZIP v2</p>
      </main>
    </div>
  )
}

function PreviewText() {
  return (
    <div className="review-bank-content review-reader-content">
      <p>预览：习惯是自我提升的复利。每天进步 1%，一年后你会进步 37 倍。</p>
    </div>
  )
}
