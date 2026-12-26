import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import SavedPassagesPage from './SavedPassagesPage';
import { createQueryClient } from '../queries';
import { bookDetail, installFakeBackend } from '../test/fakeBackend';

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function BookRoute() {
  const location = useLocation();
  return <div data-testid="book-page">{location.pathname} {JSON.stringify(location.state)}</div>;
}

function PassagesRoute() {
  const location = useLocation();
  return (
    <>
      <div data-testid="url">{location.search}</div>
      <SavedPassagesPage />
    </>
  );
}

const markOf = (detail, chapterIndex, id, quote, extra = {}) => {
  const chapter = detail.chapters[chapterIndex];
  return {
    id, bookId: detail.book.id, bookTitle: detail.book.title, bookAuthor: detail.book.author,
    chapterId: chapter.id, chapterTitle: chapter.title, chapterOrderIndex: chapter.orderIndex, partOrderIndex: null,
    quote, prefix: '', suffix: '', startOffset: 0, endOffset: quote.length, note: '', orphaned: false,
    createdAt: '2026-03-01T10:00:00', updatedAt: '2026-03-01T10:00:00', ...extra,
  };
};

// Zeta (book 2, saved from most recently): "zeta late" (ch 2, newest) and "zeta early" (ch 1, with a note).
// Alpha (book 1): "alpha lost" (ch 1, orphaned, oldest).
function renderPage(url = '/passages') {
  const zeta = bookDetail(2, 'Zeta', 2);
  const alpha = bookDetail(1, 'Alpha', 1);
  zeta.marks = [
    markOf(zeta, 1, 21, 'zeta late', { createdAt: '2026-03-03T10:00:00' }),
    markOf(zeta, 0, 22, 'zeta early', { note: 'my thought', createdAt: '2026-03-02T10:00:00' }),
  ];
  alpha.marks = [markOf(alpha, 0, 11, 'alpha lost', { orphaned: true })];
  const backend = installFakeBackend({ details: [zeta, alpha] });
  render(
    <QueryClientProvider client={createQueryClient()}>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path="/passages" element={<PassagesRoute />} />
          <Route path="/book/:id" element={<BookRoute />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return backend;
}

// List view rows, or full quotes in card view.
const rows = () => [...document.querySelectorAll('.passage-row-text')].map(r => r.textContent);
const quotes = () => [...document.querySelectorAll('.marks-quote')].map(q => q.textContent);
const row = (text) => screen.getByText(text, { selector: '.passage-row-text' }).closest('li');
const card = (quote) => screen.getByText(quote, { selector: '.marks-quote' }).closest('article');
const books = () => within(screen.getByRole('navigation', { name: 'Books' }));
const bookButtons = () => books().getAllByRole('button').map(b => b.querySelector('.passages-book-name').textContent);
const dialog = (title) => screen.getByRole('heading', { name: title }).closest('[role="dialog"]');
const showCards = () => fireEvent.click(screen.getByRole('button', { name: 'Card view' }));

describe('SavedPassagesPage', () => {
  it('lists books saved from most recently first, and starts on the newest passages as a list', async () => {
    renderPage();

    await screen.findByText('zeta late');
    expect(bookButtons()).toEqual(['🕘 Recently saved', 'Zeta', 'Alpha']);
    expect(books().getByRole('heading', { level: 2 }).textContent).toBe('March 2026');
    expect(rows()).toEqual(['zeta late', 'zeta early', 'alpha lost']);
    expect(within(row('zeta early')).getByText('Zeta · 1. Zeta chapter 1')).toBeTruthy();
    expect(within(row('zeta early')).getByLabelText('Has a note')).toBeTruthy();
    expect(within(row('alpha lost')).getByLabelText('Orphaned')).toBeTruthy();
  });

  it('remembers the card view', async () => {
    renderPage();
    await screen.findByText('zeta late');

    showCards();

    expect(rows()).toEqual([]);
    expect(quotes()).toEqual(['zeta late', 'zeta early', 'alpha lost']);
    expect(within(card('zeta early')).getByText('Zeta')).toBeTruthy();
    expect(localStorage.getItem('savedPassagesCards')).toBe('on');
  });

  it('shows a chosen book by chapter in reading order, kept in the URL', async () => {
    renderPage();
    await screen.findByText('zeta late');

    fireEvent.click(books().getByRole('button', { name: /^Zeta/ }));

    expect(screen.getByTestId('url').textContent).toBe('?book=2');
    expect(screen.getByRole('heading', { level: 2, name: 'Zeta' })).toBeTruthy();
    expect(screen.getAllByRole('heading', { level: 3 }).map(h => h.querySelector('.passages-chapter-name').textContent))
      .toEqual(['1. Zeta chapter 1', '2. Zeta chapter 2']);
    expect(rows()).toEqual(['zeta early', 'zeta late']);
    expect([...document.querySelectorAll('.passage-row-number')].map(n => n.textContent)).toEqual(['1', '2']);

    fireEvent.click(within(screen.getByRole('heading', { level: 3, name: /1\. Zeta chapter 1/ })).getByRole('button'));
    expect(rows()).toEqual(['zeta late']);
    fireEvent.click(screen.getByRole('button', { name: 'Collapse all' }));
    expect(rows()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Expand all' }));
    expect(rows()).toEqual(['zeta early', 'zeta late']);

    // The chapter outline lists every chapter, with its passage count.
    fireEvent.click(screen.getByRole('button', { name: /^Chapters \(now: 1\. Zeta chapter 1\)/ }));
    const outline = within(screen.getByRole('menu', { name: 'Chapters' }));
    expect(outline.getAllByRole('menuitem').map(i => i.textContent)).toEqual(['1. Zeta chapter 11', '2. Zeta chapter 21']);
    fireEvent.click(outline.getByRole('menuitem', { name: /2\. Zeta chapter 2/ }));
    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.getByRole('button', { name: /^Chapters \(now: 2\. Zeta chapter 2\)/ })).toBeTruthy();

    // Numbers stay those of the reading order.
    fireEvent.click(screen.getByRole('button', { name: 'Newest first' }));
    expect(rows()).toEqual(['zeta late', 'zeta early']);
    expect([...document.querySelectorAll('.passage-row-number')].map(n => n.textContent)).toEqual(['2', '1']);
  });

  it('opens on the book in the URL (from the library badge)', async () => {
    renderPage('/passages?book=1');

    expect(await screen.findByText('alpha lost')).toBeTruthy();
    expect(rows()).toEqual(['alpha lost']);
    expect(books().getByRole('button', { current: true }).textContent).toContain('Alpha');
  });

  it('filters both the book list and the passages; a book with no match falls back to all matches', async () => {
    renderPage('/passages?book=1');
    await screen.findByText('alpha lost');

    fireEvent.click(screen.getByRole('button', { name: /With notes/ }));

    expect(bookButtons()).toEqual(['🔍 All matches', 'Zeta']);
    expect(rows()).toEqual(['zeta early']);

    fireEvent.click(screen.getByRole('button', { name: /Orphaned/ }));
    expect(rows()).toEqual(['alpha lost']);
  });

  it('opens a passage from the list and steps through the list in the focus dialog', async () => {
    renderPage('/passages?book=2');
    await screen.findByText('zeta early');

    fireEvent.click(within(row('zeta early')).getByRole('button'));

    const focus = dialog('Zeta · 1. Zeta chapter 1');
    expect(within(focus).getByText('Passage 1 of 2')).toBeTruthy();
    fireEvent.click(within(focus).getByRole('button', { name: 'Next →' }));
    expect(dialog('Zeta · 2. Zeta chapter 2')).toBeTruthy();
  });

  it('picks passages (one by one, a whole chapter, or with Space) and reviews only those', async () => {
    renderPage('/passages?book=2');
    await screen.findByText('zeta late');

    fireEvent.click(screen.getByRole('checkbox', { name: 'Select passage 2' }));
    expect(screen.getByText('1 selected')).toBeTruthy();
    const chapterOne = screen.getByRole('checkbox', { name: 'Select all of 1. Zeta chapter 1' });
    fireEvent.click(chapterOne);
    expect(screen.getByText('2 selected')).toBeTruthy();
    fireEvent.click(chapterOne);
    expect(screen.getByText('1 selected')).toBeTruthy();

    // Space on a row picks it; ↓ / ↑ move between rows.
    const first = within(row('zeta early')).getByRole('button');
    first.focus();
    fireEvent.keyDown(first, { key: ' ' });
    expect(screen.getByText('2 selected')).toBeTruthy();
    fireEvent.keyDown(first, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(within(row('zeta late')).getByRole('button'));

    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(screen.queryByText(/^\d+ selected$/)).toBeNull();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Select passage 2' }));
    fireEvent.click(screen.getByRole('button', { name: '▶ Review selected' }));
    const focus = dialog('Zeta · 2. Zeta chapter 2');
    expect(within(focus).getByText('Passage 1 of 1')).toBeTruthy();
  });

  it('forgets the picks when another book is chosen', async () => {
    renderPage('/passages?book=2');
    await screen.findByText('zeta late');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select passage 1' }));

    fireEvent.click(books().getByRole('button', { name: /^Alpha/ }));
    expect(screen.queryByText(/^\d+ selected$/)).toBeNull();
    fireEvent.click(books().getByRole('button', { name: /^Zeta/ }));
    expect(screen.queryByText(/^\d+ selected$/)).toBeNull();
  });

  it('jumps to a passage in its book', async () => {
    renderPage();
    await screen.findByText('zeta early');
    showCards();

    fireEvent.click(within(card('zeta early')).getByRole('button', { name: 'Jump to' }));

    const state = JSON.parse((await screen.findByTestId('book-page')).textContent.replace('/book/2 ', ''));
    expect(state.openExplanation.chapterId).toBe(201);
    expect(state.openExplanation.anchor).toMatchObject({ id: 22, quote: 'zeta early' });
  });

  it('opens an orphaned passage to re-link it', async () => {
    renderPage();
    await screen.findByText('alpha lost');
    showCards();

    fireEvent.click(within(card('alpha lost')).getByRole('button', { name: 'Re-link' }));

    const state = JSON.parse((await screen.findByTestId('book-page')).textContent.replace('/book/1 ', ''));
    expect(state.openExplanation.relinkMark).toMatchObject({ id: 11 });
  });

  it('edits a note in the focus dialog and deletes a passage after confirming', async () => {
    const { writes } = renderPage();
    await screen.findByText('zeta late');

    fireEvent.click(within(row('zeta late')).getByRole('button'));
    const focus = dialog('Zeta · 2. Zeta chapter 2');
    fireEvent.click(within(focus).getByRole('button', { name: '✎ Add note' }));
    fireEvent.change(within(focus).getByRole('textbox'), { target: { value: 'new idea' } });
    fireEvent.click(within(focus).getByRole('button', { name: 'Save note' }));
    await waitFor(() => expect(writes).toEqual([{ method: 'PATCH', path: '/api/marks/21', body: { note: 'new idea' } }]));

    fireEvent.click(within(focus).getByRole('button', { name: 'Delete' }));
    fireEvent.click(within(dialog('Confirm')).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(writes[1]).toEqual({ method: 'DELETE', path: '/api/marks/21', body: undefined }));
    // The dialog moves on to the next passage.
    expect(await screen.findByRole('heading', { name: 'Zeta · 1. Zeta chapter 1' })).toBeTruthy();
    await waitFor(() => expect(rows()).toEqual(['zeta early', 'alpha lost']));
  });

  it('reviews the chosen book’s passages in random order', async () => {
    renderPage('/passages?book=2');
    await screen.findByText('zeta late');
    vi.spyOn(Math, 'random').mockReturnValue(0);

    fireEvent.click(screen.getByRole('button', { name: 'Random review' }));

    // Fisher–Yates with random() = 0 over [early, late] gives [late, early].
    const focus = dialog('🎲 Zeta · 2. Zeta chapter 2');
    expect(within(focus).getByText('Passage 1 of 2')).toBeTruthy();
    fireEvent.click(within(focus).getByRole('button', { name: 'Next →' }));
    expect(dialog('🎲 Zeta · 1. Zeta chapter 1')).toBeTruthy();
  });

  it('searches on the server', async () => {
    const { requests } = renderPage();
    await screen.findByText('zeta late');

    fireEvent.change(screen.getByRole('textbox', { name: 'Search saved passages' }), { target: { value: 'lost' } });

    await waitFor(() => expect(requests).toContain('GET /api/marks?q=lost'));
  });
});
