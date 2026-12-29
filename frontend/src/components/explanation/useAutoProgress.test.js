import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { ENGAGED_DWELL_MS, SAVE_DELAY_MS, useAutoProgress } from './useAutoProgress';

const VIEWPORT = 500;
const CONTENT = 2500; // max scrollTop 2000

let visibility = 'visible';

function scroller() {
  const el = document.createElement('div');
  Object.defineProperty(el, 'scrollHeight', { configurable: true, value: CONTENT });
  Object.defineProperty(el, 'clientHeight', { configurable: true, value: VIEWPORT });
  return el;
}

function setup(el = scroller()) {
  const onSave = vi.fn();
  const bodyRef = { current: el };
  const hook = renderHook(({ active }) => useAutoProgress({ bodyRef, active, onSave }), {
    initialProps: { active: true },
  });
  act(() => { vi.advanceTimersByTime(20); }); // the start frame
  return { el, onSave, hook };
}

function scrollTo(el, top) {
  act(() => {
    el.scrollTop = top;
    el.dispatchEvent(new Event('scroll'));
  });
}

function wait(ms) {
  act(() => { vi.advanceTimersByTime(ms); });
}

function setVisibility(state) {
  visibility = state;
  act(() => { document.dispatchEvent(new Event('visibilitychange')); });
}

beforeEach(() => {
  vi.useFakeTimers();
  visibility = 'visible';
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('useAutoProgress', () => {
  it('saves nothing for a quick look, even with scrolling', () => {
    const { el, onSave, hook } = setup();
    scrollTo(el, 1000);
    wait(ENGAGED_DWELL_MS - 1000);
    hook.unmount();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('needs a screen of scrolling as well as the time', () => {
    const { el, onSave } = setup();
    wait(ENGAGED_DWELL_MS);
    scrollTo(el, VIEWPORT - 100);
    expect(onSave).not.toHaveBeenCalled();

    scrollTo(el, VIEWPORT);
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenLastCalledWith(VIEWPORT / (CONTENT - VIEWPORT), {});
  });

  it('becomes reading when the time is up after enough scrolling', () => {
    const { el, onSave } = setup();
    scrollTo(el, 1000);
    wait(ENGAGED_DWELL_MS);
    expect(onSave).toHaveBeenCalledWith(0.5, {});
  });

  it('does not count time while the page is hidden, and saves when it is hidden while reading', () => {
    const { el, onSave } = setup();
    scrollTo(el, 1000);
    wait(10_000);
    setVisibility('hidden');
    wait(ENGAGED_DWELL_MS);
    expect(onSave).not.toHaveBeenCalled();

    setVisibility('visible');
    wait(ENGAGED_DWELL_MS - 10_000);
    expect(onSave).toHaveBeenCalledTimes(1);

    setVisibility('hidden');
    expect(onSave).toHaveBeenCalledTimes(2);
    expect(onSave).toHaveBeenLastCalledWith(0.5, { keepalive: true });
  });

  it('once reading, saves after scrolling stops and when the reader closes', () => {
    const { el, onSave, hook } = setup();
    scrollTo(el, 1000);
    wait(ENGAGED_DWELL_MS);
    expect(onSave).toHaveBeenCalledTimes(1);

    scrollTo(el, 1500);
    scrollTo(el, 2000);
    wait(SAVE_DELAY_MS - 1);
    expect(onSave).toHaveBeenCalledTimes(1);
    wait(1);
    expect(onSave).toHaveBeenCalledTimes(2);
    expect(onSave).toHaveBeenLastCalledWith(1, {});

    hook.unmount();
    expect(onSave).toHaveBeenCalledTimes(3);
    expect(onSave).toHaveBeenLastCalledWith(1, { keepalive: true });
  });

  it('does not count the restored position as scrolling', () => {
    const el = scroller();
    el.scrollTop = 1500; // where the reader reopened the chapter
    const { onSave } = setup(el);
    wait(ENGAGED_DWELL_MS);
    scrollTo(el, 1600);
    expect(onSave).not.toHaveBeenCalled();
  });

  it('does not count a jump made by the reader (e.g. to a bookmark) as scrolling', () => {
    const { el, onSave, hook } = setup();
    wait(ENGAGED_DWELL_MS);
    el.scrollTop = 1800;
    hook.result.current.jumped();
    scrollTo(el, 1800); // the scroll event of the jump
    scrollTo(el, 1900);
    expect(onSave).not.toHaveBeenCalled();
  });

  it('pauses while editing', () => {
    const { el, onSave, hook } = setup();
    scrollTo(el, 1000);
    wait(10_000);
    hook.rerender({ active: false });
    wait(ENGAGED_DWELL_MS);
    expect(onSave).not.toHaveBeenCalled();

    hook.rerender({ active: true });
    wait(20);
    wait(ENGAGED_DWELL_MS - 10_000);
    expect(onSave).toHaveBeenCalledTimes(1);
  });
});
