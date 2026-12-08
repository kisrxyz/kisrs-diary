import { describe, expect, it } from 'vitest';
import { fromBase64, fromUtf8, toBase64, utf8 } from './bytes';

describe('байты', () => {
  it('base64 туда и обратно, в том числе большие массивы', () => {
    const big = new Uint8Array(300_000).map((_, i) => (i * 31) & 0xff);
    expect(fromBase64(toBase64(big))).toEqual(big);
    expect(toBase64(utf8('Дневник'))).toBe(Buffer.from('Дневник').toString('base64'));
    expect(toBase64(new Uint8Array())).toBe('');
  });

  it('битый base64 — ошибка, а не мусор', () => {
    expect(() => fromBase64('не base64!')).toThrow();
  });

  it('UTF-8 туда и обратно', () => {
    expect(fromUtf8(utf8('Ёжик «в тумане» — 🙂'))).toBe('Ёжик «в тумане» — 🙂');
  });
});
