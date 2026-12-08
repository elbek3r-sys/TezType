import { afterEach, describe, expect, it, vi } from 'vitest';
import { browserStore, memoryStore, safeGet, safeSet } from '../src/controller/storage';

afterEach(() => vi.unstubAllGlobals());

describe('storage', () => {
  it('memoryStore yozadi va o‘qiydi', () => {
    const s = memoryStore();
    s.setItem('a', '1');
    expect(s.getItem('a')).toBe('1');
    s.removeItem('a');
    expect(s.getItem('a')).toBeNull();
  });

  it('localStorage taqiqlangan bo‘lsa — xotiradagi omborga o‘tadi', () => {
    vi.stubGlobal('localStorage', {
      setItem() {
        throw new Error('SecurityError');
      },
    });
    const s = browserStore();
    s.setItem('x', 'y');
    expect(s.getItem('x')).toBe('y');
  });

  it('safeSet kvota xatosida false qaytaradi, safeGet xatoda null', () => {
    const bad = { getItem: () => { throw new Error('x'); }, setItem: () => { throw new Error('QuotaExceededError'); }, removeItem: () => undefined };
    expect(safeSet(bad, 'k', 'v')).toBe(false);
    expect(safeGet(bad, 'k')).toBeNull();
  });
});
