import { describe, expect, it } from 'vitest';
import { fitWithin } from './photo';

describe('fitWithin', () => {
  it('большое горизонтальное фото', () => {
    expect(fitWithin(4032, 3024)).toEqual({ width: 2048, height: 1536 });
  });
  it('большое вертикальное фото', () => {
    expect(fitWithin(3024, 4032)).toEqual({ width: 1536, height: 2048 });
  });
  it('маленькое фото не увеличивается', () => {
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 });
  });
  it('пустое изображение', () => {
    expect(fitWithin(0, 100)).toEqual({ width: 0, height: 0 });
  });
});
