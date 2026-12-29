import { describe, expect, it } from 'vitest';
import { bookReadProgress } from './readingProgress';

const chapter = (id, hasExplanation = true) => ({ id, hasExplanation });

describe('bookReadProgress', () => {
  it('counts chapters read to the threshold among those with an explanation', () => {
    const chapters = [chapter(1), chapter(2), chapter(3), chapter(4, false)];
    const progress = [
      { chapterId: 1, scrollRatio: 0.9 },
      { chapterId: 2, scrollRatio: 0.5 },
      { chapterId: 4, scrollRatio: 1 },
    ];
    expect(bookReadProgress(chapters, progress)).toEqual({ read: 1, total: 3, started: true });
  });

  it('counts every chapter when none has an explanation, and is not started without progress', () => {
    const chapters = [chapter(1, false), chapter(2, false)];
    expect(bookReadProgress(chapters, [])).toEqual({ read: 0, total: 2, started: false });
    expect(bookReadProgress(chapters, [{ chapterId: 2, scrollRatio: 1 }])).toEqual({ read: 1, total: 2, started: true });
  });
});
