import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import ExplanationHtml from '@shared/components/explanation/ExplanationHtml.jsx'
import ImageLightbox from '@shared/components/images/ImageLightbox.jsx'
import { captureAnchor, findAnchorMatches, flashRange, highlightsSupported, textClientRects } from '@shared/utils/explanationAnchor.js'
import { OUTLINE_SELECTOR, activeEntryIndex, extractOutline } from '@shared/utils/explanationOutline.js'
import { hitTestMarks } from '@shared/utils/markHitTest.js'
import { normalizeReviewContent } from '@shared/utils/reviewContent.js'
import { useBackToClose } from '../backButton.js'
import DisplaySettings from '../components/DisplaySettings.jsx'
import { SyncTag } from '../components/markEditing.jsx'
import { useMarkEditing } from '../components/useMarkEditing.jsx'
import { MarkDetail } from '../components/notes.jsx'
import { Sheet, Status, TopBar } from '../components/ui.jsx'
import { markEditStore, readingState } from '../data/db.js'
import { createVisit } from '../data/engagement.js'
import { imageUrl, loadBook } from '../data/library.js'
import { chapterMarks, explanationHash, findLinkedMark, markWhere, newUid, saveMarkEdit } from '../data/markEdits.js'
import { plainText } from '../data/notes.js'
import { useKeepAwake } from '../keepAwake.js'
import { swipeHandlers } from '../swipe.js'
import { htmlText } from '../data/search.js'
import { findTextRanges, matchOffsets } from '../textFind.js'
import { navigate, paths } from '../router.js'
import { readerStyle, useSettings } from '../settingsContext.js'
import { goBack, useAsync } from '../util.js'

const SAVE_DELAY = 400

async function loadChapter(dirId, chapterKey) {
  const data = await loadBook(dirId)
  const index = data.chapters.findIndex((c) => c.key === chapterKey)
  if (index < 0) return { ...data, index }
  const { chapter } = data.chapters[index]
  const images = chapter.images ?? []
  const [progress, urls, bookEdits] = await Promise.all([
    readingState.getProgress(data.record.bookKey, chapterKey),
    Promise.all(images.map((img) => imageUrl(dirId, img))),
    markEditStore.listByBook(data.record.bookKey),
  ])
  const markEdits = bookEdits.filter((e) => e.chapterKey === chapterKey)
  return { ...data, index, progress, markEdits, imageUrls: new Map(images.map((img, i) => [img.localFile, urls[i]])) }
}

const scrollMax = () => Math.max(0, document.documentElement.scrollHeight - window.innerHeight)
// A chapter that fits on the screen has been seen in full.
const currentRatio = () => (scrollMax() > 0 ? Math.min(1, window.scrollY / scrollMax()) : 1)
const scrollToRatio = (ratio) => window.scrollTo(0, ratio * scrollMax())
// The bottom of what is pinned at the top: the top bar, and the find bar while it is open.
const topBarBottom = () => Math.max(
  document.querySelector('.topbar')?.getBoundingClientRect().bottom ?? 0,
  document.querySelector('.find-bar')?.getBoundingClientRect().bottom ?? 0,
)

function scrollToElementTop(rect, behavior = 'smooth') {
  window.scrollTo({ top: window.scrollY + rect.top - topBarBottom() - 12, behavior })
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
  const { keepAwake } = useSettings()
  // Here rather than in Reader (keyed per chapter) so the screen stays on across chapters.
  useKeepAwake(keepAwake)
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
  return (
    <Reader key={chapterKey} data={data} dirId={dirId} at={params.at} markParam={params.mark}
      find={params.find} findN={params.n} />
  )
}

function Reader({ data, dirId, at, markParam, find, findN }) {
  const { record, chapters, index, progress, markEdits, imageUrls } = data
  const { chapter, part, key: chapterKey } = chapters[index]
  const settings = useSettings()
  const { fontScale, lineHeight, readerFont, paragraphGap, pageMargin, immersive, swipeChapters } = settings
  // Immersive reading (improvement-roadmap.md #5): the top bar slides away while reading on.
  const [barsHidden, setBarsHidden] = useState(false)
  const html = useMemo(() => normalizeReviewContent(chapter.explanation?.content), [chapter])
  const summaryHtml = useMemo(() => normalizeReviewContent(chapter.summary), [chapter])
  const outline = useMemo(() => extractOutline(html), [html])
  // book.json's marks with the phone's pending edits; `id` is the uid, or the position in the
  // chapter for marks without one (books exported by an older desktop).
  const [edits, setEdits] = useState(markEdits)
  const marks = useMemo(() => chapterMarks(chapter, edits), [chapter, edits])
  const reloadEdits = useCallback(async () => {
    const all = await markEditStore.listByBook(record.bookKey)
    setEdits(all.filter((e) => e.chapterKey === chapterKey))
  }, [record.bookKey, chapterKey])
  const where = markWhere(record, chapterKey, chapter.title, part?.title)
  const editing = useMarkEditing({ onChanged: reloadEdits, onDeleted: () => closeMark() })
  const images = useMemo(() => (chapter.images ?? []).map((img) => ({ ...img, id: img.localFile })), [chapter])

  const contentRef = useRef(null)
  const matchesRef = useRef([])
  const ratioRef = useRef(0)
  const restoredRef = useRef(false)
  const [ratio, setRatio] = useState(0)
  const [sheet, setSheet] = useState(null)
  // The open mark by id, so the sheet shows its latest note after an edit.
  const [openMarkId, setOpenMarkId] = useState(null)
  const openMark = openMarkId === null ? null : (marks.find((m) => m.id === openMarkId) ?? null)
  const setOpenMark = (mark) => setOpenMarkId(mark ? mark.id : null)
  const [lightbox, setLightbox] = useState(null)
  const [toast, setToast] = useState(null)
  const [found, setFound] = useState(new Set())
  // A mark linked from the notes (?mark=<uid>, or <position> without one) that the text no
  // longer contains opens as a sheet instead. Resolved once: later edits must not move the page.
  const [linkedId] = useState(() => (markParam !== undefined ? findLinkedMark(marks, markParam)?.id : undefined))
  const linkedMark = linkedId === undefined ? undefined : marks.find((m) => m.id === linkedId)
  const [linkSeen, setLinkSeen] = useState(false)
  const sheetMark = openMark ?? (linkedMark && !linkSeen && !found.has(linkedMark.id) ? linkedMark : null)
  const closeMark = () => {
    setOpenMark(null)
    setLinkSeen(true)
  }

  const closeSheet = useCallback(() => setSheet(null), [])
  const closeLightbox = useCallback(() => setLightbox(null), [])
  useBackToClose(lightbox !== null, closeLightbox)

  // Saved passages: located in the rendered text and painted with the Custom Highlight API.
  useLayoutEffect(() => {
    const root = contentRef.current
    const matches = root && marks.length ? findAnchorMatches(root, marks) : []
    matchesRef.current = matches
    setFound(new Set(matches.map((m) => m.mark.id)))
    if (!highlightsSupported() || !matches.length) return undefined
    CSS.highlights.set('mark-saved', new Highlight(...matches.map((m) => m.range)))
    return () => CSS.highlights.delete('mark-saved')
  }, [html, marks])

  // In-chapter find (improvement-roadmap.md #7). Opened with the query and match when coming
  // from a search result (?find=&n=). The count comes from the chapter text, which equals the
  // rendered DOM text (search.js htmlText), so it agrees with the ranges found in the DOM.
  const [findOpen, setFindOpen] = useState(Boolean(find))
  const [findFocus, setFindFocus] = useState(false)
  const [findQuery, setFindQuery] = useState(find ?? '')
  const [findIndex, setFindIndex] = useState(() => Math.max(0, Number(findN) || 0))
  const findTerm = findOpen ? findQuery.trim() : ''
  const plain = useMemo(() => htmlText(html), [html])
  const findCount = useMemo(() => (findTerm ? matchOffsets(plain, findTerm).length : 0), [plain, findTerm])
  const findCurrent = findCount ? Math.min(findIndex, findCount - 1) : -1
  const findRangesRef = useRef([])
  const findScrollRef = useRef('instant')
  const closeFind = useCallback(() => setFindOpen(false), [])
  useBackToClose(findOpen, closeFind)

  useLayoutEffect(() => {
    const ranges = findTerm ? findTextRanges(contentRef.current, findTerm) : []
    findRangesRef.current = ranges
    if (!ranges.length || !highlightsSupported()) return undefined
    CSS.highlights.set('find-hit', new Highlight(...ranges))
    return () => CSS.highlights.delete('find-hit')
  }, [html, findTerm])

  // The current match: scrolled to (instantly the first time, then smoothly) and marked.
  useLayoutEffect(() => {
    const range = findRangesRef.current[findCurrent]
    if (!range) return undefined
    scrollToElementTop(range.getBoundingClientRect(), findScrollRef.current)
    findScrollRef.current = 'smooth'
    if (!highlightsSupported()) return flashRange(range)
    const current = new Highlight(range)
    current.priority = 1
    CSS.highlights.set('find-current', current)
    return () => CSS.highlights.delete('find-current')
  }, [html, findTerm, findCurrent])

  function stepFind(delta) {
    if (findCount) setFindIndex((findCurrent + delta + findCount) % findCount)
  }

  // Restore the position: a linked mark's, a search match's (scrolled to above), a bookmark's,
  // else the last one; then track it.
  useLayoutEffect(() => {
    const match = linkedId !== undefined && matchesRef.current.find((m) => m.mark.id === linkedId)
    if (match) {
      scrollToElementTop(match.range.getBoundingClientRect(), 'instant')
      flashRange(match.range)
    } else if (linkedId !== undefined) {
      scrollToRatio(0)
    } else if (!(find && findRangesRef.current.length)) {
      const target = at !== undefined ? Number(at) : (progress?.scrollRatio ?? 0)
      scrollToRatio(Number.isFinite(target) ? target : 0)
    }
    ratioRef.current = currentRatio()
    setRatio(ratioRef.current)
    restoredRef.current = true
  }, [at, linkedId, find, progress])

  const save = useCallback(() => {
    readingState.saveProgress(record.bookKey, chapterKey, ratioRef.current, chapter.title)
  }, [record.bookKey, chapterKey, chapter.title])

  // The position is saved (and the chapter becomes the book's 继续阅读) only once this visit
  // counts as reading (engagement.js): then at once, when scrolling stops, when the app goes to
  // the background, and when the reader closes. Only the reader's own scrolling counts: a drag
  // (with its momentum) or the wheel, not the jumps to a mark, a heading or a search match.
  const [visit] = useState(() => createVisit())
  useEffect(() => {
    let saveTimer = null
    let dwellTimer = null
    let idleTimer = null
    let touching = false
    let byReader = false
    const check = () => {
      if (visit.engaged) return
      if (visit.check(window.innerHeight, scrollMax() <= 0)) {
        save()
        return
      }
      clearTimeout(dwellTimer)
      const wait = visit.msToDwell()
      if (wait > 0 && document.visibilityState !== 'hidden') dwellTimer = setTimeout(check, wait)
    }
    const onScroll = () => {
      if (!restoredRef.current) return
      ratioRef.current = currentRatio()
      setRatio(ratioRef.current)
      visit.moveTo(window.scrollY, byReader)
      if (!touching) {
        clearTimeout(idleTimer)
        idleTimer = setTimeout(() => { byReader = false }, 300)
      }
      if (visit.engaged) {
        clearTimeout(saveTimer)
        saveTimer = setTimeout(save, SAVE_DELAY)
      } else {
        check()
      }
    }
    const onTouchStart = () => { touching = true }
    const onTouchMove = () => { byReader = true }
    const onTouchEnd = () => { touching = false }
    const onWheel = () => { byReader = true }
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        visit.hide()
        clearTimeout(dwellTimer)
        if (visit.engaged) save()
      } else {
        visit.show()
        check()
      }
    }
    // The position was restored (layout effect) before this runs; that jump is not reading.
    visit.start(window.scrollY, document.visibilityState !== 'hidden')
    check()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('touchstart', onTouchStart, { passive: true })
    window.addEventListener('touchmove', onTouchMove, { passive: true })
    window.addEventListener('touchend', onTouchEnd, { passive: true })
    window.addEventListener('touchcancel', onTouchEnd, { passive: true })
    window.addEventListener('wheel', onWheel, { passive: true })
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      clearTimeout(saveTimer)
      clearTimeout(dwellTimer)
      clearTimeout(idleTimer)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('touchstart', onTouchStart)
      window.removeEventListener('touchmove', onTouchMove)
      window.removeEventListener('touchend', onTouchEnd)
      window.removeEventListener('touchcancel', onTouchEnd)
      window.removeEventListener('wheel', onWheel)
      document.removeEventListener('visibilitychange', onVisibility)
      visit.hide()
      if (visit.engaged) save()
    }
  }, [save, visit])

  // Immersive mode: hide the top bar when reading on (scrolling down), show it when scrolling
  // back up or near the top. Not while finding, whose bar sits under the top bar.
  const hideBars = barsHidden && immersive && !findOpen
  // The top bar's height (its title may take two lines), for what is pinned under it.
  const pageRef = useRef(null)
  useLayoutEffect(() => {
    const page = pageRef.current
    const bar = page?.querySelector('.topbar')
    if (!bar || typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(() => page.style.setProperty('--topbar-h', `${bar.offsetHeight}px`))
    observer.observe(bar)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    if (!immersive || findOpen) return undefined
    let lastY = window.scrollY
    const onScroll = () => {
      const y = window.scrollY
      if (y < 48) {
        setBarsHidden(false)
        lastY = y
      } else if (Math.abs(y - lastY) > 12) {
        setBarsHidden(y > lastY)
        lastY = y
      }
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [immersive, findOpen])

  // Keep the reading position when the text is restyled.
  const firstLayout = useRef(true)
  useLayoutEffect(() => {
    if (firstLayout.current) {
      firstLayout.current = false
      return
    }
    scrollToRatio(ratioRef.current)
  }, [fontScale, lineHeight, readerFont, paragraphGap, pageMargin])

  function onContentClick(e) {
    if (!matchesRef.current.length || window.getSelection()?.toString()) return
    const withRects = matchesRef.current.map((m) => ({ mark: m.mark, rects: textClientRects(m.range) }))
    const hit = hitTestMarks(withRects, e.clientX, e.clientY, 4)
    if (hit) {
      // Handled: the tap opened a mark, so it must not also toggle the bars (onReadingTap).
      e.preventDefault()
      setOpenMark(hit.mark)
    }
  }

  // A tap on the text itself (not a link, image, button, mark or selection) shows or hides
  // the top bar in immersive mode.
  function onReadingTap(e) {
    if (!immersive || findOpen || e.defaultPrevented || window.getSelection()?.toString()) return
    if (e.target.closest('a, button, img, summary, input, textarea, select, .thumb')) return
    // At the top the bar is part of the page, so hiding it would only leave a gap.
    setBarsHidden((hidden) => (hidden ? false : window.scrollY >= 48))
  }

  function showMark(mark) {
    const match = matchesRef.current.find((m) => m.mark.id === mark.id)
    setSheet(null)
    setOpenMark(null)
    if (!match) return
    scrollToElementTop(match.range.getBoundingClientRect())
    flashRange(match.range)
  }

  // Selecting text in the explanation offers to mark it, in a bar at the bottom
  // (two-way-marks-sync.md §9.1). The anchor is captured as the selection settles.
  const [selected, setSelected] = useState(null) // { anchor }
  useEffect(() => {
    let timer = null
    const evaluate = () => {
      const root = contentRef.current
      const selection = window.getSelection()
      if (!root || !selection || selection.isCollapsed || !selection.rangeCount) return setSelected(null)
      const range = selection.getRangeAt(0)
      if (!root.contains(range.commonAncestorContainer)) return setSelected(null)
      const anchor = captureAnchor(root, range)
      setSelected(anchor ? { anchor } : null)
    }
    const onChange = () => {
      clearTimeout(timer)
      timer = setTimeout(evaluate, 150)
    }
    document.addEventListener('selectionchange', onChange)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('selectionchange', onChange)
    }
  }, [])

  function clearSelection() {
    window.getSelection()?.removeAllRanges()
    setSelected(null)
  }

  async function highlight(withNote) {
    const { anchor } = selected
    clearSelection()
    const root = contentRef.current
    const overlap = matchesRef.current.find((m) => {
      const other = captureAnchor(root, m.range)
      return other && other.startOffset < anchor.endOffset && anchor.startOffset < other.endOffset
    })
    if (overlap) {
      showToast('这里已经有标记')
      setOpenMark(overlap.mark)
      return
    }
    const uid = newUid()
    try {
      await saveMarkEdit(markEditStore, {
        type: 'create', uid, where, anchor, note: '', editedAt: new Date().toISOString(),
        explanationHash: await explanationHash(chapter.explanation?.content ?? ''),
      })
    } catch (e) {
      showToast(`标记失败：${e.message}`)
      return
    }
    await reloadEdits()
    if (withNote) editing.edit({ uid, quote: anchor.quote, note: '' }, where)
    else showToast('已标记（未同步）')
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
    showToast('已加书签')
  }

  const prev = chapters[index - 1]
  const next = chapters[index + 1]
  const go = (c) => navigate(paths.reader(dirId, c.key), { replace: true })

  function showToast(text) {
    setToast(text)
    setTimeout(() => setToast(null), 1800)
  }

  // Swipe left for the next chapter, right for the previous one (improvement-roadmap.md #6).
  const swipeOptions = useRef(null)
  useEffect(() => {
    swipeOptions.current = {
      enabled: swipeChapters && !findOpen,
      onSwipe: (direction) => {
        const target = direction === 'next' ? next : prev
        if (target) go(target)
        else showToast(direction === 'next' ? '已经是最后一章' : '已经是第一章')
      },
    }
  })
  const [swipe] = useState(() => swipeHandlers(() => swipeOptions.current ?? { enabled: false }))

  return (
    <div ref={pageRef} className={`page reader-page${hideBars ? ' bars-hidden' : ''}`}>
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
            {html && (
              <button type="button" className="icon-btn" aria-label="在本章中查找" aria-pressed={findOpen}
                onClick={() => {
                  setFindFocus(true)
                  setFindOpen((open) => !open)
                }}>🔍</button>
            )}
            <button type="button" className="icon-btn" aria-label="加书签"
              onClick={() => setSheet({ type: 'bookmark', excerpt: visibleExcerpt(), ratio: ratioRef.current })}>🔖</button>
            <button type="button" className="icon-btn text" aria-label="显示设置" onClick={() => setSheet({ type: 'display' })}>Aa</button>
          </>
        )}
      />
      <div className="reading-progress" style={{ width: `${ratio * 100}%` }} />
      {findOpen && (
        <div className="find-bar" role="search">
          <input className="input" type="search" enterKeyHint="search" placeholder="在本章中查找"
            aria-label="在本章中查找" autoFocus={findFocus} value={findQuery}
            onChange={(e) => {
              setFindQuery(e.target.value)
              setFindIndex(0)
            }}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return
              e.preventDefault()
              stepFind(e.shiftKey ? -1 : 1)
            }} />
          <span className="find-count muted small" aria-live="polite">
            {findTerm ? (findCount ? `${findCurrent + 1}/${findCount}` : '无结果') : ''}
          </span>
          <button type="button" className="icon-btn" aria-label="上一个" disabled={!findCount} onClick={() => stepFind(-1)}>↑</button>
          <button type="button" className="icon-btn" aria-label="下一个" disabled={!findCount} onClick={() => stepFind(1)}>↓</button>
          <button type="button" className="icon-btn" aria-label="关闭查找" onClick={closeFind}>✕</button>
        </div>
      )}

      <main className="content reader" onClick={onReadingTap} {...swipe} {...readerStyle(settings)}>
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
            <MarkList marks={marks} found={found} onPick={showMark} onOpen={setOpenMark} />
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
      <Sheet open={sheetMark !== null} title="标记" onClose={closeMark}>
        {sheetMark && (
          <MarkDetail mark={sheetMark} bookTitle={record.title}
            missing={!found.has(sheetMark.id)}
            onLocate={found.has(sheetMark.id) ? () => showMark(sheetMark) : null}
            onEdit={(m) => editing.edit(m, where)} onDelete={(m) => editing.remove(m, where)} />
        )}
      </Sheet>
      {editing.ui}

      {selected && (
        <div className="selection-bar" role="toolbar" aria-label="标记选中的文字"
          onMouseDown={(e) => e.preventDefault()}>
          <button type="button" className="btn primary" onClick={() => highlight(false)}>高亮</button>
          <button type="button" className="btn" onClick={() => highlight(true)}>高亮并写笔记</button>
          <button type="button" className="btn" onClick={clearSelection}>取消</button>
        </div>
      )}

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

function MarkList({ marks, found, onPick, onOpen }) {
  return (
    <ul className="list marks">
      {marks.map((m) => (
        <li key={m.id}>
          <button type="button" className="row mark-row"
            onClick={() => (found.has(m.id) ? onPick(m) : onOpen(m))}>
            <span className="mark-quote">{m.quote}</span>
            {m.note && <span className="mark-note small">📝 {plainText(m.note)}</span>}
            {!found.has(m.id) && <span className="muted small">讲解改过，正文中找不到这段了</span>}
            {m.edit && <span className="small"><SyncTag mark={m} /></span>}
          </button>
        </li>
      ))}
    </ul>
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
