import { FONT_SCALES, LINE_HEIGHTS, PAGE_MARGINS, PARAGRAPH_GAPS, READER_FONTS, THEME_OPTIONS, useSettings } from '../settingsContext.js'

function ChoiceRow({ label, options, value, onChange }) {
  return (
    <div className="setting-row">
      <span>{label}</span>
      <div className="chips">
        {options.map((o) => (
          <button key={o.value} type="button" className={`chip${o.value === value ? ' selected' : ''}`}
            aria-pressed={o.value === value} onClick={() => onChange(o.value)}>{o.name}</button>
        ))}
      </div>
    </div>
  )
}

export default function DisplaySettings({ showThemes = true }) {
  const {
    fontScale, lineHeight, theme, readerFont, paragraphGap, pageMargin, keepAwake, immersive, swipeChapters, update,
  } = useSettings()
  const i = FONT_SCALES.indexOf(fontScale)
  const at = i < 0 ? FONT_SCALES.indexOf(1) : i

  return (
    <div className="display-settings">
      <div className="setting-row">
        <span>字号</span>
        <div className="stepper">
          <button type="button" className="btn" disabled={at <= 0}
            onClick={() => update({ fontScale: FONT_SCALES[at - 1] })} aria-label="缩小字号">A−</button>
          <span className="stepper-value">{Math.round(FONT_SCALES[at] * 100)}%</span>
          <button type="button" className="btn" disabled={at >= FONT_SCALES.length - 1}
            onClick={() => update({ fontScale: FONT_SCALES[at + 1] })} aria-label="放大字号">A+</button>
        </div>
      </div>
      <div className="setting-row">
        <span>行距</span>
        <div className="chips">
          {LINE_HEIGHTS.map((h) => (
            <button key={h} type="button" className={`chip${h === lineHeight ? ' selected' : ''}`}
              aria-pressed={h === lineHeight} onClick={() => update({ lineHeight: h })}>{h}</button>
          ))}
        </div>
      </div>
      <div className="setting-block">
        <span>字体</span>
        <div className="chips wrap">
          {READER_FONTS.map((f) => (
            <button key={f.key} type="button" className={`chip${f.key === readerFont ? ' selected' : ''}`}
              aria-pressed={f.key === readerFont} onClick={() => update({ readerFont: f.key })}>{f.name}</button>
          ))}
        </div>
      </div>
      <ChoiceRow label="段间距" options={PARAGRAPH_GAPS} value={paragraphGap} onChange={(v) => update({ paragraphGap: v })} />
      <ChoiceRow label="页边距" options={PAGE_MARGINS} value={pageMargin} onChange={(v) => update({ pageMargin: v })} />
      <label className="setting-row">
        <span>阅读时屏幕常亮</span>
        <input type="checkbox" className="switch" checked={keepAwake} role="switch"
          onChange={(e) => update({ keepAwake: e.target.checked })} />
      </label>
      <label className="setting-row">
        <span>阅读时自动隐藏顶栏</span>
        <input type="checkbox" className="switch" checked={immersive} role="switch"
          onChange={(e) => update({ immersive: e.target.checked })} />
      </label>
      <label className="setting-row">
        <span>左右滑动切换章节</span>
        <input type="checkbox" className="switch" checked={swipeChapters} role="switch"
          onChange={(e) => update({ swipeChapters: e.target.checked })} />
      </label>
      {showThemes && (
        <div className="setting-block">
          <span>主题</span>
          <div className="chips wrap">
            {THEME_OPTIONS.map((t) => (
              <button key={t.key} type="button" className={`chip${t.key === theme ? ' selected' : ''}`}
                aria-pressed={t.key === theme} onClick={() => update({ theme: t.key })}>{t.name}</button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
