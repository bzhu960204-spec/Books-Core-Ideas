import { useEffect, useMemo, useRef, useState } from 'react';
import { explanationApi } from '../../api';
import { normalizeReviewContent } from '../../utils/reviewContent';
import { passageExcerptHtml } from '../../utils/passageExcerpt';

// The explanation content of a chapter, for PassageFocusDialog's `loadExplanation`.
export const fetchExplanationContent = (chapterId) =>
  explanationApi.get(chapterId).then(data => data?.content || '');

// The formatted excerpt of `mark` (see passageExcerptHtml), or null while its
// chapter loads, when it can't be found, or without `loadExplanation`. Each
// chapter is fetched once per dialog.
export function usePassageExcerpt(mark, loadExplanation) {
  const [htmlByChapter, setHtmlByChapter] = useState(() => new Map());
  const requested = useRef(new Set());
  const chapterId = mark?.chapterId;

  useEffect(() => {
    if (!loadExplanation || chapterId == null || requested.current.has(chapterId)) return;
    requested.current.add(chapterId);
    Promise.resolve()
      .then(() => loadExplanation(chapterId))
      .then(content => normalizeReviewContent(content || ''), () => '')
      .then(html => setHtmlByChapter(prev => new Map(prev).set(chapterId, html)));
  }, [loadExplanation, chapterId]);

  const html = chapterId == null ? undefined : htmlByChapter.get(chapterId);
  return useMemo(
    () => (html && mark && !mark.orphaned ? passageExcerptHtml(html, mark) : null),
    [html, mark],
  );
}
