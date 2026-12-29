import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import BookmarksPage from './BookmarksPage';
import { createQueryClient } from '../queries';
import { bookDetail, installFakeBackend } from '../test/fakeBackend';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function BookRoute() {
  const location = useLocation();
  return <div data-testid="book-page">{location.pathname} {JSON.stringify(location.state)}</div>;
}

const bookmark = (d, id, chapterIndex, note, excerpt, createdAt) => ({
  id, chapterId: d.chapters[chapterIndex].id, chapterTitle: d.chapters[chapterIndex].title,
  bookId: d.book.id, bookTitle: d.book.title, bookAuthor: d.book.author, bookCoverUrl: null,
  scrollRatio: 0.25, excerpt, note, createdAt,
});

function renderPage() {
  const alpha = bookDetail(1, 'Alpha', 2);
  const zeta = bookDetail(2, 'Zeta', 2);
  alpha.bookmarks = [bookmark(alpha, 11, 1, 'definition of System 1', 'System 1 operates automatically', '2026-01-05T10:00:00')];
  zeta.bookmarks = [bookmark(zeta, 21, 0, '', 'Habits are the compound interest', '2026-01-04T09:00:00')];
  const backend = installFakeBackend({ details: [alpha, zeta] });
  render(
    <QueryClientProvider client={createQueryClient()}>
      <MemoryRouter initialEntries={['/bookmarks']}>
        <Routes>
          <Route path="/bookmarks" element={<BookmarksPage />} />
          <Route path="/book/:id" element={<BookRoute />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return backend;
}

describe('BookmarksPage', () => {
  it('lists every bookmark with its book, chapter, first words and note, and searches them', async () => {
    renderPage();

    const card = (await screen.findByText('definition of System 1')).closest('article');
    expect(within(card).getByText('Alpha · Author')).toBeTruthy();
    expect(within(card).getByText('Alpha chapter 2')).toBeTruthy();
    expect(within(card).getByText('“System 1 operates automatically…”')).toBeTruthy();
    expect(within(card).getByText('~25%')).toBeTruthy();
    expect(screen.getByText('“Habits are the compound interest…”')).toBeTruthy();
    expect(screen.getByText('2 bookmarks')).toBeTruthy();

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search bookmarks' }), { target: { value: 'compound' } });
    expect(screen.queryByText('definition of System 1')).toBeNull();
    expect(screen.getByText('1 bookmark')).toBeTruthy();

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search bookmarks' }), { target: { value: 'nothing like it' } });
    expect(screen.getByText('No bookmarks match.')).toBeTruthy();
  });

  it('adds a note in place and deletes a bookmark after confirming', async () => {
    const { writes } = renderPage();

    const card = (await screen.findByText('“Habits are the compound interest…”')).closest('article');
    fireEvent.click(within(card).getByRole('button', { name: 'Add note' }));
    fireEvent.change(within(card).getByRole('textbox', { name: 'Bookmark note' }), { target: { value: 'reread' } });
    fireEvent.click(within(card).getByRole('button', { name: 'Save note' }));
    await waitFor(() => expect(writes).toEqual([{ method: 'PATCH', path: '/api/bookmarks/21', body: { note: 'reread' } }]));
    expect(await screen.findByText('reread')).toBeTruthy();

    fireEvent.click(within(screen.getByText('reread').closest('article')).getByRole('button', { name: 'Delete' }));
    const confirm = screen.getByRole('heading', { name: 'Confirm' }).closest('[role="dialog"]');
    fireEvent.click(within(confirm).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(writes[1]).toEqual({ method: 'DELETE', path: '/api/bookmarks/21', body: undefined }));
    await waitFor(() => expect(screen.queryByText('reread')).toBeNull());
  });

  it('opens a bookmark at its spot in the book', async () => {
    renderPage();

    const card = (await screen.findByText('definition of System 1')).closest('article');
    fireEvent.click(within(card).getByRole('button', { name: 'Open' }));

    expect((await screen.findByTestId('book-page')).textContent).toBe(
      '/book/1 {"openExplanation":{"chapterId":102,"bookmark":{"excerpt":"System 1 operates automatically","scrollRatio":0.25}}}');
  });
});
