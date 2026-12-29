import { useEffect, useState } from 'react';
import { markApi } from '../../api';
import ConfirmDialog from '../ConfirmDialog';
import Modal from '../Modal';
import { attempt } from '../feedback/toast';

const TRASH_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

function deletedWhen(iso) {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return '';
  return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function daysLeft(iso, now) {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return null;
  return Math.max(0, Math.ceil((d.getTime() + TRASH_DAYS * DAY_MS - now) / DAY_MS));
}

/**
 * "Recently deleted": passages deleted on the phone and sent back by mobile sync
 * (doc/mobile-app/two-way-marks-sync.md §5.3, §8). They stay here for 30 days and can be
 * restored (they return to the phone on its next sync) or deleted for good.
 * `onChanged` runs after anything was restored or deleted, to refresh the lists.
 */
export default function RecentlyDeletedDialog({ onChanged, onClose }) {
  const [items, setItems] = useState(null);
  const [error, setError] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [confirm, setConfirm] = useState(null); // { mark } | { all: true } | null
  const [now] = useState(() => Date.now());

  useEffect(() => {
    const controller = new AbortController();
    markApi.trash({ signal: controller.signal }).then(
      list => setItems(list ?? []),
      err => { if (err?.name !== 'AbortError') setError(err.message || 'Could not load recently deleted passages'); },
    );
    return () => controller.abort();
  }, []);

  const drop = (ids) => setItems(prev => prev.filter(m => !ids.includes(m.id)));

  const restore = async (mark) => {
    setBusyId(mark.id);
    const ok = await attempt('Could not restore the passage', () => markApi.restore(mark.id));
    setBusyId(null);
    if (!ok) return;
    drop([mark.id]);
    onChanged?.();
  };

  const confirmDelete = async () => {
    const target = confirm;
    if (target.all) {
      if (!await attempt('Could not empty recently deleted', () => markApi.emptyTrash())) return;
      setItems([]);
    } else {
      if (!await attempt('Could not delete the passage', () => markApi.deleteForever(target.mark.id))) return;
      drop([target.mark.id]);
    }
    setConfirm(null);
    onChanged?.();
  };

  return (
    <Modal title="🗑 Recently deleted" size="lg" onClose={onClose} closeOnEsc={!confirm}>
      <p className="trash-hint">
        Passages deleted on the phone are kept here for {TRASH_DAYS} days. A restored passage returns
        to the phone the next time it syncs.
      </p>
      {error && <div className="bank-error">{error}</div>}
      {!error && items === null && <div className="loading">Loading</div>}
      {items && items.length === 0 && <p className="empty-state-text">Nothing was deleted recently.</p>}
      {items && items.length > 0 && (
        <>
          <ul className="trash-list">
            {items.map(mark => {
              const left = daysLeft(mark.deletedAt, now);
              return (
                <li key={mark.id} className="trash-item">
                  <div className="marks-source">
                    <span className="marks-source-book">{mark.bookTitle}</span>
                    <span className="marks-source-sep"> · </span>
                    <span className="marks-source-chapter">{mark.chapterTitle}</span>
                  </div>
                  <blockquote className="marks-quote">{mark.quote}</blockquote>
                  {mark.note && <div className="trash-note">{mark.note.replace(/<[^>]+>/g, ' ').trim()}</div>}
                  <div className="marks-meta">
                    <span>
                      Deleted {mark.deletedBy === 'phone' ? 'on the phone ' : ''}{deletedWhen(mark.deletedAt)}
                      {left !== null && ` · ${left} ${left === 1 ? 'day' : 'days'} left`}
                    </span>
                    <span style={{ flex: 1 }} />
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={busyId === mark.id}
                      onClick={() => restore(mark)}
                    >Restore</button>
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      disabled={busyId === mark.id}
                      onClick={() => setConfirm({ mark })}
                    >Delete forever</button>
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="modal-actions">
            <button type="button" className="btn btn-danger" onClick={() => setConfirm({ all: true })}>
              Empty recently deleted
            </button>
          </div>
        </>
      )}

      {confirm && (
        <ConfirmDialog
          message={confirm.all
            ? `Delete all ${items.length} recently deleted ${items.length === 1 ? 'passage' : 'passages'} for good? This cannot be undone.`
            : 'Delete this passage for good? This cannot be undone.'}
          confirmLabel={confirm.all ? 'Empty' : 'Delete forever'}
          onConfirm={confirmDelete}
          onClose={() => setConfirm(null)}
        />
      )}
    </Modal>
  );
}
