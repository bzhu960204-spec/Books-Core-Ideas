import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import LibraryPage from './LibraryPage';
import Toaster from '../components/feedback/Toaster';
import { clearToasts } from '../components/feedback/toast';
import { createQueryClient } from '../queries';
import { bookDetail, installFakeBackend } from '../test/fakeBackend';

afterEach(() => {
  cleanup();
  clearToasts();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const BOOK = {
  title: 'Imported',
  author: 'A',
  chapters: [{
    title: 'Chapter 1',
    orderIndex: 1,
    summary: 'Overview',
  }],
};

describe('LibraryPage JSON import (FE-08)', () => {
  // Regression (BUG-06): the browser created the book piece by piece.
  it('sends the whole book, chapters included, in one import request', async () => {
    const { writes } = installFakeBackend();
    render(
      <QueryClientProvider client={createQueryClient()}>
        <MemoryRouter><LibraryPage /></MemoryRouter>
      </QueryClientProvider>,
    );

    fireEvent.click(await screen.findByRole('button', { name: /Import JSON/ }));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: JSON.stringify(BOOK) } });
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));

    expect(await screen.findByText('Imported successfully!')).toBeTruthy();
    expect(writes).toEqual([{ method: 'POST', path: '/api/books/import', body: { books: [BOOK] } }]);
  });
});

describe('LibraryPage continue reading', () => {
  it('puts the latest unfinished chapter up front and the other recent reads as links', async () => {
    const finished = bookDetail(1, 'Done Book', 1);
    finished.progress = [{ chapterId: 101, scrollRatio: 1, updatedAt: '2026-01-02T00:00:00Z' }];
    const reading = bookDetail(2, 'Half Book', 1);
    reading.progress = [{ chapterId: 201, scrollRatio: 0.29, updatedAt: '2026-01-01T00:00:00Z' }];
    installFakeBackend({ details: [finished, reading] });
    render(
      <QueryClientProvider client={createQueryClient()}>
        <MemoryRouter><LibraryPage /></MemoryRouter>
      </QueryClientProvider>,
    );

    const shelf = await screen.findByRole('region', { name: 'Continue reading' });
    expect(within(shelf).getByRole('button', { name: '▶ Continue' })).toBeTruthy();
    expect(shelf.querySelector('.continue-shelf-main').textContent).toContain('Half Book');
    expect(shelf.querySelector('.continue-shelf-main').textContent).toContain('29%');
    expect(within(shelf).getByTitle('Continue “Done Book” at Done Book chapter 1').textContent)
      .toBe('Done Book · ✓ Chapter read');
  });
});

describe('LibraryPage failures (FE-05)', () => {
  const renderLibrary = (fail) => {
    installFakeBackend({ details: [bookDetail(1, 'Book One', 1)], fail });
    render(
      <QueryClientProvider client={createQueryClient()}>
        <MemoryRouter><LibraryPage /></MemoryRouter>
        <Toaster />
      </QueryClientProvider>,
    );
  };

  // Regression (BUG-19): a failed load showed "Your library is empty" and
  // "+ Add Your First Book", as if the books were gone.
  it('says the library could not be loaded instead of showing it empty, and retries', async () => {
    let down = true;
    renderLibrary((method, path) => (down && path === '/api/books' ? 'network' : null));

    const error = await screen.findByRole('alert', {}, { timeout: 5000 });
    expect(error.textContent).toContain('Could not load the library — Cannot reach the server');
    expect(screen.queryByText(/Your library is empty/)).toBeNull();

    down = false;
    fireEvent.click(within(error).getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Book One')).toBeTruthy();
  });

  it('reports a failed delete and keeps the confirmation open', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    renderLibrary((method) => (method === 'DELETE' ? 500 : null));

    fireEvent.click(await screen.findByTitle('Delete'));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));

    expect((await screen.findByRole('alert')).textContent).toContain('Could not delete the book — Failed: DELETE /api/books/1');
    expect(screen.getByText('Are you sure you want to delete "Book One"? All chapters and explanations will be lost.')).toBeTruthy();
  });

  it('reports a failed rating', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    renderLibrary((method) => (method === 'PUT' ? 'network' : null));

    fireEvent.click((await screen.findAllByTitle('Rate 4 stars'))[0]);
    expect((await screen.findByRole('alert')).textContent).toContain('Could not change the rating — Cannot reach the server');
  });
});
