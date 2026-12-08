import { describe, expect, it } from 'vitest';
import { shouldRecordKey } from '../src/controller/keys';

describe('shouldRecordKey (FX-05 / AC-F1)', () => {
  it('records trusted, non-repeat key presses only', () => {
    expect(shouldRecordKey({ isTrusted: true, repeat: false })).toBe(true);
    expect(shouldRecordKey({ isTrusted: true, repeat: true })).toBe(false);
    expect(shouldRecordKey({ isTrusted: false, repeat: false })).toBe(false);
  });
});
