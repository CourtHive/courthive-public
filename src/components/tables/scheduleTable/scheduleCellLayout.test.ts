import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CELL_LAYOUT_STORAGE_KEY,
  DEFAULT_PUBLIC_CELL_LAYOUT,
  PUBLIC_CELL_LAYOUTS,
  getCellLayout,
  setCellLayout,
} from './scheduleCellLayout';

function memoryStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    values,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the public schedule cell layout', () => {
  it('offers Cards and Tiles, and never Classic or Draw', () => {
    expect([...PUBLIC_CELL_LAYOUTS]).toEqual(['cards', 'tiles']);
    expect(PUBLIC_CELL_LAYOUTS).not.toContain('classic');
    expect(PUBLIC_CELL_LAYOUTS).not.toContain('draw');
  });

  it('is Cards for a viewer who has not chosen', () => {
    vi.stubGlobal('localStorage', memoryStorage());
    expect(DEFAULT_PUBLIC_CELL_LAYOUT).toBe('cards');
    expect(getCellLayout()).toBe('cards');
  });

  it("keeps the viewer's choice", () => {
    const storage = memoryStorage();
    vi.stubGlobal('localStorage', storage);
    setCellLayout('tiles');
    expect(storage.values.get(CELL_LAYOUT_STORAGE_KEY)).toBe('tiles');
    expect(getCellLayout()).toBe('tiles');
  });

  it.each(['classic', 'draw'])('reads a stored %s, no longer offered, as Cards', (stored) => {
    vi.stubGlobal('localStorage', memoryStorage({ [CELL_LAYOUT_STORAGE_KEY]: stored }));
    expect(getCellLayout()).toBe('cards');
  });

  it('refuses to store a layout that is not offered', () => {
    const storage = memoryStorage();
    vi.stubGlobal('localStorage', storage);
    setCellLayout('classic' as any);
    expect(storage.values.has(CELL_LAYOUT_STORAGE_KEY)).toBe(false);
  });

  it('falls back to Cards when the browser refuses storage', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('SecurityError');
      },
    });
    expect(getCellLayout()).toBe('cards');
    expect(() => setCellLayout('tiles')).not.toThrow();
  });
});
