import { FONT_SCALES, LINE_HEIGHTS, THEME_OPTIONS, useSettings } from '../settingsContext.js'

export default function DisplaySettings({ showThemes = true }) {
  const { fontScale, lineHeight, theme, update } = useSettings()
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
