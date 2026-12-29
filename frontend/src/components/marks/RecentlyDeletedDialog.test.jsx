import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import RecentlyDeletedDialog from './RecentlyDeletedDialog';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const entry = (id, quote, extra = {}) => ({
  id, bookId: 1, bookTitle: 'Atomic Habits', bookAuthor: 'James Clear', chapterId: 2, chapterTitle: 'Compounding',
  quote, note: '', source: 'desktop', deletedBy: 'phone', deletedAt: new Date().toISOString(), ...extra,
});

// A fake /api/marks/trash backend that records the writes.
function fakeTrash(items) {
  let trash = [...items];
  const writes = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options = {}) => {
    const method = options.method ?? 'GET';
    const path = String(url).replace(/^\/api/, '');
    if (method === 'GET' && path === '/marks/trash') {
      return new Response(JSON.stringify(trash), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    writes.push(`${method} ${path}`);
    const id = Number(path.match(/\/marks\/(\d+)/)?.[1]);
    if (path === '/marks/trash') trash = [];
    else trash = trash.filter(m => m.id !== id);
    return method === 'POST'
      ? new Response(JSON.stringify({ id }), { status: 200, headers: { 'Content-Type': 'application/json' } })
      : new Response(null, { status: 204 });
  }));
  return writes;
}

const confirmDialog = () => within(screen.getAllByRole('dialog').at(-1));

describe('RecentlyDeletedDialog', () => {
  it('lists passages deleted on the phone and restores one', async () => {
    const writes = fakeTrash([entry(7, 'habits compound', { note: '<p>my note</p>' }), entry(8, 'second')]);
    const onChanged = vi.fn();
    render(<RecentlyDeletedDialog onChanged={onChanged} onClose={() => {}} />);

    expect(await screen.findByText('habits compound')).toBeTruthy();
    expect(screen.getByText('my note')).toBeTruthy();
    expect(screen.getAllByText(/Deleted on the phone .* · 30 days left/)).toHaveLength(2);

    fireEvent.click(screen.getAllByRole('button', { name: 'Restore' })[0]);

    await waitFor(() => expect(screen.queryByText('habits compound')).toBeNull());
    expect(writes).toEqual(['POST /marks/7/restore']);
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(screen.getByText('second')).toBeTruthy();
  });

  it('deletes one passage for good after confirming', async () => {
    const writes = fakeTrash([entry(7, 'habits compound')]);
    render(<RecentlyDeletedDialog onChanged={() => {}} onClose={() => {}} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Delete forever' }));
    expect(writes).toEqual([]);
    fireEvent.click(confirmDialog().getByRole('button', { name: 'Delete forever' }));

    await waitFor(() => expect(writes).toEqual(['DELETE /marks/7?permanent=true']));
    expect(await screen.findByText('Nothing was deleted recently.')).toBeTruthy();
  });

  it('empties recently deleted after confirming', async () => {
    const writes = fakeTrash([entry(7, 'a'), entry(8, 'b')]);
    const onChanged = vi.fn();
    render(<RecentlyDeletedDialog onChanged={onChanged} onClose={() => {}} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Empty recently deleted' }));
    expect(confirmDialog().getByText(/Delete all 2 recently deleted passages for good/)).toBeTruthy();
    fireEvent.click(confirmDialog().getByRole('button', { name: 'Empty' }));

    expect(await screen.findByText('Nothing was deleted recently.')).toBeTruthy();
    expect(writes).toEqual(['DELETE /marks/trash']);
    expect(onChanged).toHaveBeenCalledTimes(1);
  });
});
