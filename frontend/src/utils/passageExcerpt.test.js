import { describe, expect, it } from 'vitest';
import { passageExcerptHtml } from './passageExcerpt';

const html = [
  '<p>Earlier paragraph.</p>',
  '<p>Long before. People like:</p>',
  '<ul><li>one;</li><li>two;</li></ul>',
  '<p>However, change.</p>',
  '<h3>2. Next section</h3>',
  '<p>Far away.</p>',
].join('');

const box = (excerpt) => {
  const el = document.createElement('div');
  el.innerHTML = excerpt;
  return el;
};
const quoted = (el) => [...el.querySelectorAll('.passage-focus-quote')].map(s => s.textContent);

describe('passageExcerptHtml', () => {
  it('keeps lists and paragraphs, with whole blocks and one block either side', () => {
    const el = box(passageExcerptHtml(html, { quote: 'People like: one; two; However, change.' }));
    expect([...el.children].map(c => c.tagName)).toEqual(['P', 'P', 'UL', 'P', 'H3']);
    expect(el.textContent).toContain('Earlier paragraph.');
    expect(el.textContent).not.toContain('Far away.');
    expect(quoted(el)).toEqual(['People like:', 'one;', 'two;', 'However, change.']);
    expect(el.querySelector('li .passage-focus-quote').textContent).toBe('one;');
  });

  it('highlights a quote inside a paragraph, across inline formatting', () => {
    const el = box(passageExcerptHtml('<p>Before. <strong>Key idea</strong> here. After.</p><p>Next.</p>', {
      quote: 'Key idea here.',
    }));
    expect(el.querySelector('p').textContent).toBe('Before. Key idea here. After.');
    expect(el.querySelector('strong .passage-focus-quote').textContent).toBe('Key idea');
    expect(quoted(el)).toEqual(['Key idea', ' here.']);
  });

  it('returns null when the passage is not in the explanation', () => {
    expect(passageExcerptHtml(html, { quote: 'missing text' })).toBeNull();
    expect(passageExcerptHtml('', { quote: 'one;' })).toBeNull();
  });
});
