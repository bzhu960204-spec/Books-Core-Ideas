import { useEffect, useState } from 'react';

const read = (key) => {
  try { return localStorage.getItem(key) === 'on'; } catch { return false; }
};

/** An on/off flag remembered in localStorage under `key`. */
export function useStoredFlag(key) {
  const [on, setOn] = useState(() => read(key));

  useEffect(() => {
    try { localStorage.setItem(key, on ? 'on' : 'off'); } catch { /* ignore */ }
  }, [key, on]);

  return [on, setOn];
}

/** Whether the Saved Passages dialog is maximized, remembered across sessions. */
export function useSavedPassagesMaximized() {
  return useStoredFlag('savedPassagesMaximized');
}
