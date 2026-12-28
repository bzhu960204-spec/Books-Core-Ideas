import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import ExplanationHtml from '@shared/components/explanation/ExplanationHtml.jsx'
import ImageLightbox from '@shared/components/images/ImageLightbox.jsx'
import { findAnchorMatches, flashRange, highlightsSupported, textClientRects } from '@shared/utils/explanationAnchor.js'
import { OUTLINE_SELECTOR, activeEntryIndex, extractOutline } from '@shared/utils/explanationOutline.js'
import { hitTestMarks } from '@shared/utils/markHitTest.js'
import { normalizeReviewContent } from '@shared/utils/reviewContent.js'
import { useBackToClose } from '../backButton.js'
import DisplaySettings from '../components/DisplaySettings.jsx'
import { Sheet, Status, TopBar } from '../components/ui.jsx'
import { readingState } from '../data/db.js'
import { imageUrl, loadBook } from '../data/library.js'
import { navigate, paths } from '../router.js'
import { useSettings } from '../settingsContext.js'
import { formatDate, goBack, useAsync } from '../util.js'

const SAVE_DELAY = 400

async function loadChapter(dirId, chapterKey) {
  const data = await loadBook(dirId)
  const index = data.chapters.findIndex((c) => c.key === chapterKey)
  if (index < 0) return { ...data, index }
  const { chapter } = data.chapters[index]
  const images = chapter.images ?? []
  const [progress, urls] = await Promise.all([
    readingState.getProgress(data.record.bookKey, chapterKey),
    Promise.all(images.map((img) => imageUrl(dirId, img))),
  ])
  return { ...data, index, progress, imageUrls: new Map(images.map((img, i) => [img.localFile, urls[i]])) }
}

const scrollMax = () => Math.max(0, document.documentElement.scrollHeight - window.innerHeight)
const currentRatio = () => (scrollMax() > 0 ? Math.min(1, window.scrollY / scrollMax()) : 0)
const scrollToRatio = (ratio) => window.scrollTo(0, ratio * scrollMax())
const topBarBottom = () => document.querySelector('.topbar')?.getBoundingClientRect().bottom ?? 0

function scrollToElementTop(rect) {
  window.scrollTo({ top: window.scrollY + rect.top - topBarBottom() - 12, behavior: 'smooth' })
}

// The first words visible under the top bar, to recognize a bookmark by.
function visibleExcerpt() {
  const y = topBarBottom() + 24
  const range = document.caretRangeFromPoint?.(24, y)
  const text = range?.startContainer?.textContent ?? ''
  return text.slice(range?.startOffset ?? 0).replace(/\s+/g, ' ').trim().slice(0, 60)
}

export default function ReaderPage({ dirId, chapterKey, params }) {
  const { data, error, loading } = useAsync(() => loadChapter(dirId, chapterKey), [dirId, chapterKey])
  // useAsync keeps the previous chapter's data while the next one loads.
  const ready = data && !loading && data.index >= 0

  if (!ready) {
    return (
      <div className="page">
        <TopBar title="" onBack={() => goBack(paths.book(dirId))} />
        <main className="content">
          <Status loading={loading} error={error} />
          {data && !loading && <p className="muted center">这一章已经不在书中了（电脑端可能调整过目录）。</p>}
        </main>
      </div>
    )
  }
  // Keyed so that switching chapters starts from a fresh reader state.
  return <Reader key={chapterKey} data={data} dirId={dirId} at={params.at} />
}

function Reader({ data, dirId, at }) {
  const { record, chapters, index, progress, imageUrls } = data
  const { chapter, part, key: chapterKey } = chapters[index]
  const { fontScale, lineHeight } = useSettings()
  const html = useMemo(() => normalizeReviewContent(chapter.explanation?.content), [chapter])
  const summaryHtml = useMemo(() => normalizeReviewContent(chapter.summary), [chapter])
  const outline = useMemo(() => extractOutline(html), [html])
  const marks = useMemo(() => (chapter.marks ?? []).map((m, i) => ({ ...m, id: i })), [chapter])
  const images = useMemo(() => (chapter.images ?? []).map((img) => ({ ...img, id: img.localFile })), [chapter])

  const contentRef = useRef(null)
  const matchesRef = useRef([])
  const ratioRef = useRef(0)
  const restoredRef = useRef(false)
  const [ratio, setRatio] = useState(0)
  const [sheet, setSheet] = useState(null)
  const [openMark, setOpenMark] = useState(null)
  const [lightbox, setLightbox] = useState(null)
  const [toast, setToast] = useState(null)
  const [found, setFound] = useState(new Set())

  const closeSheet = useCallback(() => setSheet(null), [])
  const closeLightbox = useCallback(() => setLightbox(null), [])
  useBackToClose(lightbox !== null, closeLightbox)

  // Saved passages: located in the rendered text and painted with the Custom Highlight API.
  useLayoutEffect(() => {
    const root = contentRef.current
    if (!root || !marks.length) return undefined
    const matches = findAnchorMatches(root, marks)
    matchesRef.current = matches
    setFound(new Set(matches.map((m) => m.mark.id)))
    if (!highlightsSupported() || !matches.length) return undefined
    CSS.highlights.set('mark-saved', new Highlight(...matches.map((m) => m.range)))
    return () => CSS.highlights.delete('mark-saved')
  }, [html, marks])

  // Restore the position (a bookmark's, else the last one), then track it.
  useLayoutEffect(() => {
    const target = at !== undefined ? Number(at) : (progress?.scrollRatio ?? 0)
    scrollToRatio(Number.isFinite(target) ? target : 0)
    ratioRef.current = currentRatio()
    setRatio(ratioRef.current)
    restoredRef.current = true
  }, [at, progress])

  const save = useCallback(() => {
    readingState.saveProgress(record.bookKey, chapterKey, ratioRef.current, chapter.title)
  }, [record.bookKey, chapterKey, chapter.title])

  useEffect(() => {
    let timer = null
    const onScroll = () => {
      if (!restoredRef.current) return
      ratioRef.current = currentRatio()
      setRatio(ratioRef.current)
      clearTimeout(timer)
      timer = setTimeout(save, SAVE_DELAY)
    }
    const onHide = () => document.visibilityState === 'hidden' && save()
    window.addEventListener('scroll', onScroll, { passive: true })
    document.addEventListener('visibilitychange', onHide)
    save()
    return () => {
      clearTimeout(timer)
      window.removeEventListener('scroll', onScroll)
      document.removeEventListener('visibilitychange', onHide)
      save()
    }
  }, [save])

  // Keep the reading position when the text is resized.
  const firstLayout = useRef(true)
  useLayoutEffect(() => {
    if (firstLayout.current) {
      firstLayout.current = false
      return
    }
    scrollToRatio(ratioRef.current)
  }, [fontScale, lineHeight])

  function onContentClick(e) {
    if (!matchesRef.current.length || window.getSelection()?.toString()) return
    const withRects = matchesRef.current.map((m) => ({ mark: m.mark, rects: textClientRects(m.range) }))
    const hit = hitTestMarks(withRects, e.clientX, e.clientY, 4)
    if (hit) setOpenMark(hit.mark)
  }

  function showMark(mark) {
    const match = matchesRef.current.find((m) => m.mark.id === mark.id)
    setSheet(null)
    setOpenMark(null)
    if (!match) return
    scrollToElementTop(match.range.getBoundingClientRect())
    flashRange(match.range)
  }

  function goToHeading(entry) {
    const el = contentRef.current?.querySelectorAll(OUTLINE_SELECTOR)[entry.index]
    setSheet(null)
    if (el) scrollToElementTop(el.getBoundingClientRect())
  }

  function activeHeading() {
    const els = contentRef.current ? [...contentRef.current.querySelectorAll(OUTLINE_SELECTOR)] : []
    const tops = outline.map((e) => (els[e.index]?.getBoundingClientRect().top ?? 0) - topBarBottom())
    return activeEntryIndex(tops)
  }

  async function addBookmark(note) {
    await readingState.addBookmark({
      bookKey: record.bookKey, chapterKey, chapterTitle: chapter.title,
      scrollRatio: sheet.ratio, excerpt: sheet.excerpt, note: note.trim(),
    })
    setSheet(null)
    setToast('已加书签')
    setTimeout(() => setToast(null), 1800)
  }

  const prev = chapters[index - 1]
  const next = chapters[index + 1]
  const go = (c) => navigate(paths.reader(dirId, c.key), { replace: true })

  return (
    <div className="page reader-page">
      <TopBar
        title={chapter.title}
        subtitle={part ? `${record.title} · ${part.title}` : record.title}
        onBack={() => goBack(paths.book(dirId))}
        actions={(
          <>
            {outline.length > 0 && (
              <button type="button" className="icon-btn" aria-label="大纲"
                onClick={() => setSheet({ type: 'outline', active: activeHeading() })}>☰</button>
            )}
            <button type="button" className="icon-btn" aria-label="加书签"
              onClick={() => setSheet({ type: 'bookmark', excerpt: visibleExcerpt(), ratio: ratioRef.current })}>🔖</button>
            <button type="button" className="icon-btn text" aria-label="显示设置" onClick={() => setSheet({ type: 'display' })}>Aa</button>
          </>
        )}
      />
      <div className="reading-progress" style={{ width: `${ratio * 100}%` }} />

      <main className="content reader" style={{ '--reader-font-scale': fontScale, '--reader-line-height': lineHeight }}>
        <h1 className="chapter-title">{chapter.title}</h1>
        {chapter.favorite && (
          <p className="favorite-note">★ 收藏{chapter.favorite.note ? `：${chapter.favorite.note}` : ''}</p>
        )}
        {summaryHtml && (html ? (
          <details className="summary">
            <summary>本章摘要</summary>
            <div className="review-bank-content" dangerouslySetInnerHTML={{ __html: summaryHtml }} />
          </details>
        ) : (
          <div className="review-bank-content summary-plain" dangerouslySetInnerHTML={{ __html: summaryHtml }} />
        ))}

        {html ? (
          <div onClick={onContentClick}>
            <ExplanationHtml html={html} fontScale={fontScale} contentRef={contentRef} />
          </div>
        ) : (
          <p className="muted center spaced">这一章没有讲解。</p>
        )}

        {images.length > 0 && (
          <section className="chapter-extra">
            <h2 className="section-title">本章图片（{images.length}）</h2>
            <div className="thumbs">
              {images.map((img, i) => (
                <button key={img.id} type="button" className="thumb" onClick={() => setLightbox(i)}
                  aria-label={`查看图片 ${img.originalName ?? i + 1}`}>
                  <img src={imageUrls.get(img.localFile)} alt={img.originalName ?? ''} loading="lazy" />
                </button>
              ))}
            </div>
          </section>
        )}

        {marks.length > 0 && (
          <section className="chapter-extra">
            <h2 className="section-title">本章标记（{marks.length}）</h2>
            <MarkList marks={marks} found={found} onPick={showMark} />
          </section>
        )}

        <nav className="chapter-nav">
          {prev ? <button type="button" className="btn" onClick={() => go(prev)}>‹ 上一章</button> : <span />}
          {next ? <button type="button" className="btn" onClick={() => go(next)}>下一章 ›</button> : <span />}
        </nav>
      </main>

      <Sheet open={sheet?.type === 'outline'} title="大纲" onClose={closeSheet}>
        {sheet?.type === 'outline' && <OutlineList outline={outline} active={sheet.active} onPick={goToHeading} />}
      </Sheet>
      <Sheet open={sheet?.type === 'display'} title="显示" onClose={closeSheet}>
        <DisplaySettings />
      </Sheet>
      <Sheet open={sheet?.type === 'bookmark'} title="加书签" onClose={closeSheet}>
        {sheet?.type === 'bookmark' && <BookmarkForm excerpt={sheet.excerpt} ratio={sheet.ratio} onSave={addBookmark} />}
      </Sheet>
      <Sheet open={openMark !== null} title="标记" onClose={() => setOpenMark(null)}>
        {openMark && <MarkDetail mark={openMark} onLocate={found.has(openMark.id) ? () => showMark(openMark) : null} />}
      </Sheet>

      {lightbox !== null && (
        <ImageLightbox
          images={images}
          index={lightbox}
          getUrl={(img) => imageUrls.get(img.localFile)}
          onIndexChange={setLightbox}
          onClose={closeLightbox}
        />
      )}
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  )
}

function OutlineList({ outline, active, onPick }) {
  return (
    <ul className="list outline">
      {outline.map((e, i) => (
        <li key={e.index}>
          <button type="button" className={`row outline-row${i === active ? ' active' : ''}`}
            style={{ paddingLeft: `${0.75 + e.depth}rem` }} onClick={() => onPick(e)}>{e.text}</button>
        </li>
      ))}
    </ul>
  )
}

function MarkList({ marks, found, onPick }) {
  return (
    <ul className="list marks">
      {marks.map((m) => (
        <li key={m.id}>
          <button type="button" className="row mark-row" onClick={() => onPick(m)} disabled={!found.has(m.id)}>
            <span className="mark-quote">{m.quote}</span>
            {m.note && <span className="mark-note small">📝 {m.note}</span>}
            {!found.has(m.id) && <span className="muted small">讲解改过，正文中找不到这段了</span>}
          </button>
        </li>
      ))}
    </ul>
  )
}

function MarkDetail({ mark, onLocate }) {
  const noteHtml = useMemo(() => normalizeReviewContent(mark.note), [mark])
  return (
    <div className="mark-detail">
      <blockquote className="mark-quote">{mark.quote}</blockquote>
      {noteHtml
        ? <div className="review-bank-content mark-note-html" dangerouslySetInnerHTML={{ __html: noteHtml }} />
        : <p className="muted">没有笔记</p>}
      <div className="muted small">{formatDate(mark.updatedAt ?? mark.createdAt)}</div>
      {onLocate && <button type="button" className="btn block spaced" onClick={onLocate}>在正文中定位</button>}
    </div>
  )
}

function BookmarkForm({ excerpt, ratio, onSave }) {
  const [note, setNote] = useState('')
  return (
    <form onSubmit={(e) => { e.preventDefault(); onSave(note) }}>
      <p className="muted small">位置 {Math.round(ratio * 100)}%{excerpt ? `：${excerpt}…` : ''}</p>
      <textarea className="input" rows={3} placeholder="备注（可选）" value={note} onChange={(e) => setNote(e.target.value)} />
      <button type="submit" className="btn primary block spaced">保存书签</button>
    </form>
  )
}
