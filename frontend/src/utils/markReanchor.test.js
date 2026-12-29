import { describe, expect, it } from 'vitest';
import { planStaleRelocation } from './markReanchor';

const mark = (id, quote, extra = {}) => ({
  id, quote, prefix: '', suffix: '', startOffset: 0, endOffset: quote.length, orphaned: false, ...extra,
});

describe('planStaleRelocation', () => {
  const html = '<p>Intro. Habits compound over time.</p>';

  it('re-anchors stale passages that are found and orphans the rest, leaving others alone', () => {
    const marks = [
      mark(1, 'compound', { anchorStale: true, startOffset: 2, endOffset: 10 }),
      mark(2, 'gone words', { anchorStale: true }),
      mark(3, 'Habits'),
    ];

    expect(planStaleRelocation(html, marks)).toEqual([
      { id: 1, prefix: 'Intro. Habits ', suffix: ' over time.', startOffset: 14, endOffset: 22, orphaned: false },
      { id: 2, orphaned: true },
    ]);
  });

  it('plans nothing when no passage is stale', () => {
    expect(planStaleRelocation(html, [mark(3, 'Habits')])).toEqual([]);
  });
});
