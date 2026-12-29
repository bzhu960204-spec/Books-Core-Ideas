import { vi } from 'vitest';

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const notFound = (path) =>
  new Response(JSON.stringify({ status: 404, detail: `Not found: ${path}` }), {
    status: 404, headers: { 'Content-Type': 'application/problem+json' },
  });

/**
 * A fake backend at the fetch level, serving books described as GET /books/{id}/detail
 * responses: the detail endpoint and every fine-grained endpoint it replaces, so the
 * same test runs against code that uses either. Records every request as "METHOD path"
 * and the bodies of writes. `delay(path)` may return a promise to hold a response back.
 * `fail(method, path)` may return a status to answer with a ProblemDetail error instead,
 * or 'network' to fail as fetch does when the server is down.
 */
export function installFakeBackend({ details = [], delay = () => null, fail = () => null } = {}) {
  const requests = [];
  const writes = []; // { method, path, body } of every non-GET request
  let nextId = 9000;
  const byId = new Map(details.map(d => [String(d.book.id), d]));
  const chapters = new Map();
  for (const d of details) for (const c of d.chapters) chapters.set(String(c.id), c);

  const write = (method, path, body) => {
    // Reading progress is kept (one entry per chapter, most recent first), as the server does.
    const progress = path.match(/^\/api\/chapters\/(\d+)\/progress$/);
    if (progress && method === 'PUT') {
      const chapterId = Number(progress[1]);
      const d = details.find(x => x.chapters.some(c => c.id === chapterId));
      if (!d) return notFound(path);
      const saved = { chapterId, bookId: d.book.id, scrollRatio: body.scrollRatio, updatedAt: new Date().toISOString() };
      d.progress = [saved, ...(d.progress ?? []).filter(p => p.chapterId !== chapterId)];
      return json(saved);
    }
    // Bookmarks are kept too: created with the chapter / book they point at, note edits, deletes.
    const newBookmark = path.match(/^\/api\/chapters\/(\d+)\/bookmarks$/);
    if (newBookmark && method === 'POST') {
      const chapterId = Number(newBookmark[1]);
      const d = details.find(x => x.chapters.some(c => c.id === chapterId));
      if (!d) return notFound(path);
      const saved = {
        id: nextId++, chapterId, chapterTitle: d.chapters.find(c => c.id === chapterId).title,
        bookId: d.book.id, bookTitle: d.book.title, bookAuthor: d.book.author, bookCoverUrl: d.book.coverUrl,
        scrollRatio: body?.scrollRatio ?? null, excerpt: body?.excerpt ?? '', note: body?.note ?? '',
        createdAt: new Date().toISOString(),
      };
      d.bookmarks = [saved, ...d.bookmarks];
      return json(saved, 201);
    }
    const bookmark = path.match(/^\/api\/bookmarks\/(\d+)$/);
    if (bookmark) {
      for (const d of details) {
        const at = d.bookmarks.findIndex(b => String(b.id) === bookmark[1]);
        if (at < 0) continue;
        if (method === 'DELETE') d.bookmarks.splice(at, 1);
        if (method === 'PATCH') {
          d.bookmarks[at] = { ...d.bookmarks[at], note: body?.note ?? '' };
          return json(d.bookmarks[at]);
        }
      }
    }
    // Favorites are kept, so a refresh after starring shows the star (as the real server does).
    const favorite = path.match(/^\/api\/chapters\/(\d+)\/favorite$/);
    if (favorite && chapters.has(favorite[1])) {
      const c = chapters.get(favorite[1]);
      c.favorite = method === 'PUT';
      if (method === 'PUT' && body?.note !== undefined) c.favoriteNote = body.note;
      if (method === 'DELETE') delete c.favoriteNote;
    }
    const mark = path.match(/^\/api\/marks\/(\d+)$/);
    if (mark) {
      for (const d of details) {
        const at = d.marks.findIndex(x => String(x.id) === mark[1]);
        if (at < 0) continue;
        if (method === 'DELETE') d.marks.splice(at, 1);
        if (method === 'PATCH') {
          d.marks[at] = { ...d.marks[at], note: body?.note ?? '' };
          return json(d.marks[at]);
        }
      }
    }
    const anchors = path.match(/^\/api\/chapters\/(\d+)\/marks\/anchors$/);
    if (anchors && method === 'PUT') {
      // As the server: apply the updates (clearing anchorStale), answer the chapter's passages.
      const chapterId = Number(anchors[1]);
      for (const d of details) {
        d.marks = d.marks.map((x) => {
          const update = body.marks.find(u => u.id === x.id);
          return update && x.chapterId === chapterId ? { ...x, ...update, anchorStale: false } : x;
        });
      }
      return json(details.flatMap(d => d.marks).filter(x => x.chapterId === chapterId));
    }
    if (method === 'DELETE') return new Response(null, { status: 204 });
    if (path === '/api/books/import') {
      return json(body.books.map(b => ({ ...b, id: nextId++, chapterCount: (b.chapters || []).length })), 201);
    }
    if (/^\/api\/books\/\d+\/import$/.test(path)) {
      return json({ parts: 0, chapters: 0 });
    }
    // Any other create/update: echo the body with an id, as the real endpoints do.
    return json({ ...body, id: nextId++ }, method === 'POST' ? 201 : 200);
  };

  const route = (method, path, query, body) => {
    let m;
    if (method !== 'GET') return write(method, path, body);
    if (path === '/api/books') return json(details.map(d => d.book));
    if (path === '/api/books/categories') return json([]);
    if (path === '/api/bookmarks') {
      const d = byId.get(query.get('bookId'));
      return json(d ? d.bookmarks : details.flatMap(x => x.bookmarks));
    }
    if (path === '/api/progress/recent') {
      return json(details
        .filter(d => d.progress?.length)
        .map(d => {
          const p = d.progress[0];
          return {
            bookId: d.book.id, bookTitle: d.book.title, bookAuthor: d.book.author, bookCoverUrl: d.book.coverUrl,
            chapterId: p.chapterId, chapterTitle: d.chapters.find(c => c.id === p.chapterId)?.title,
            scrollRatio: p.scrollRatio, updatedAt: p.updatedAt,
          };
        })
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .slice(0, Number(query.get('limit') || 3)));
    }
    if (path === '/api/favorites') {
      const bookId = query.get('bookId');
      return json(details
        .filter(d => !bookId || String(d.book.id) === bookId)
        .flatMap(d => d.chapters.filter(c => c.favorite).map(c => ({
          id: c.id, chapterId: c.id, chapterTitle: c.title, chapterOrderIndex: c.orderIndex,
          chapterSummary: c.summary, hasExplanation: c.hasExplanation, bookId: d.book.id,
          bookTitle: d.book.title, bookAuthor: d.book.author, bookCoverUrl: d.book.coverUrl,
          note: c.favoriteNote ?? '', createdAt: '2026-03-04T10:00:00',
        }))));
    }
    if (path === '/api/marks') {
      const bookId = query.get('bookId');
      const q = (query.get('q') || '').toLowerCase();
      return json(details
        .filter(d => !bookId || String(d.book.id) === bookId)
        .flatMap(d => d.marks)
        .filter(m => !q || [m.quote, m.note, m.chapterTitle, m.bookTitle].some(t => (t || '').toLowerCase().includes(q)))
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '') || b.id - a.id));
    }
    if ((m = path.match(/^\/api\/books\/(\d+)(\/.*)?$/))) {
      const d = byId.get(m[1]);
      if (!d) return notFound(path);
      switch (m[2]) {
        case undefined: return json(d.book);
        case '/detail': return json(d);
        case '/parts': return json(d.parts);
        case '/marks': return json(d.marks);
        case '/chapters':
          return json(d.chapters.map(({ id, title, orderIndex, summary, partId }) =>
            ({ id, title, orderIndex, summary, partId })));
        case '/explanation-chapter-ids': return json(d.chapters.filter(c => c.hasExplanation).map(c => c.id));
        case '/export': return json({ title: d.book.title, chapters: [] });
        default: return notFound(path);
      }
    }
    if ((m = path.match(/^\/api\/chapters\/(\d+)\/explanation$/))) {
      const c = chapters.get(m[1]);
      if (!c) return notFound(path);
      if (!c.hasExplanation) return new Response(null, { status: 204 });
      return json({ chapterId: c.id, content: `<p>Explanation of ${c.title}</p>`, updatedAt: '2026-01-02T09:30:00' });
    }
    if ((m = path.match(/^\/api\/chapters\/(\d+)\/images$/))) {
      const c = chapters.get(m[1]);
      if (!c) return notFound(path);
      return json(Array.from({ length: c.imageCount }, (_, i) => ({ id: i + 1, originalName: `${i + 1}.png` })));
    }
    return notFound(path);
  };

  const fetchMock = vi.fn(async (url, options = {}) => {
    const method = (options.method || 'GET').toUpperCase();
    const parsed = new URL(url, 'http://localhost');
    requests.push(`${method} ${parsed.pathname}${parsed.search}`);
    const body = typeof options.body === 'string' ? JSON.parse(options.body) : undefined;
    if (method !== 'GET') writes.push({ method, path: parsed.pathname, body });
    const hold = delay(parsed.pathname);
    if (hold) await hold;
    const failure = fail(method, parsed.pathname);
    if (failure === 'network') throw new TypeError('Failed to fetch');
    if (failure) {
      return new Response(JSON.stringify({ status: failure, detail: `Failed: ${method} ${parsed.pathname}` }), {
        status: failure, headers: { 'Content-Type': 'application/problem+json' },
      });
    }
    return route(method, parsed.pathname, parsed.searchParams, body);
  });
  vi.stubGlobal('fetch', fetchMock);
  return { requests, writes };
}

/** A detail response for a CHAPTERS book with `chapterCount` chapters; the first has an explanation. */
export function bookDetail(id, title, chapterCount = 3) {
  const chapters = Array.from({ length: chapterCount }, (_, i) => {
    const chapterId = id * 100 + i + 1;
    return {
      id: chapterId, title: `${title} chapter ${i + 1}`, orderIndex: i + 1, summary: null, partId: null,
      imageCount: 0,
      hasExplanation: i === 0,
      favorite: false,
    };
  });
  return {
    book: {
      id, title, author: 'Author', isbn: null, description: null, coverUrl: null, dateAdded: '2026-01-01',
      rating: null, category: null, readingStatus: null, startDate: null, finishDate: null,
      chapterImagesEnabled: false, structureType: 'CHAPTERS', chapterCount,
    },
    parts: [],
    chapters,
    bookmarks: [],
    marks: [],
    progress: [],
  };
}

/**
 * A PARTS book: part 11 "Part Two" (orderIndex 2, listed first) holds chapter 2,
 * part 12 "Part One" (orderIndex 1) holds chapter 1, and chapter 3 is ungrouped.
 * Every chapter has an explanation.
 */
export function partsBookDetail(id, title) {
  const d = bookDetail(id, title, 3);
  const partOf = [12, 11, null];
  return {
    ...d,
    book: { ...d.book, structureType: 'PARTS' },
    parts: [
      { id: 11, title: 'Part Two', orderIndex: 2, summary: null },
      { id: 12, title: 'Part One', orderIndex: 1, summary: null },
    ],
    chapters: d.chapters.map((c, i) => ({ ...c, partId: partOf[i], hasExplanation: true })),
  };
}
