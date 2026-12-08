import { describe, expect, it } from 'vitest';
import { pageGeometry, pageLabel, swipeFlip, wheelFlipper } from './pages';

describe('pageGeometry: как страница ложится в окно', () => {
  it('телефон: одна страница почти во всю ширину', () => {
    const g = pageGeometry(390, 640);
    expect(g.spread).toBe(false);
    expect(g.pageW).toBe(346);
    expect(g.padX).toBe(22);
    expect(g.sheetLeft).toBe(0);
    expect(g.sheetW).toBe(390);
    expect(g.flowW).toBe(346);
    // Шаг листания — страница и промежуток: соседняя страница целиком за краем экрана.
    expect(g.stride).toBe(346 + 44);
    expect(g.pageH).toBe(640 - 2 * g.padY);
  });

  it('узкое окно на Mac: одна страница не шире книжной', () => {
    const g = pageGeometry(800, 700);
    expect(g.spread).toBe(false);
    expect(g.pageW).toBe(600);
    expect(g.padX).toBe(100);
    expect(g.stride).toBe(600 + 200);
  });

  it('широкое окно на Mac: разворот из двух страниц по центру', () => {
    const g = pageGeometry(1440, 800);
    expect(g.spread).toBe(true);
    expect(g.flowW).toBe(2 * g.pageW + g.gap);
    expect(g.sheetW).toBe(g.flowW + 2 * g.padX);
    expect(g.sheetLeft).toBe((1440 - g.sheetW) / 2);
    expect(g.sheetLeft).toBeGreaterThan(0);
    // Листается сразу разворот.
    expect(g.stride).toBe(2 * (g.pageW + g.gap));
    expect(g.col).toBe(g.pageW + g.gap);
    // Третья колонка не видна: начинается за правым краем листа.
    expect(g.padX + 2 * g.col).toBeGreaterThanOrEqual(g.sheetW);
  });

  it('целые пиксели', () => {
    const g = pageGeometry(1111, 777);
    for (const v of Object.values(g)) if (typeof v === 'number') expect(Number.isInteger(v)).toBe(true);
  });
});

describe('pageLabel: номер внизу', () => {
  it('одна страница', () => {
    expect(pageLabel(0, false, '')).toBe('1');
    expect(pageLabel(11, false, 'Декабрь')).toBe('Декабрь · 12');
  });
  it('разворот', () => {
    expect(pageLabel(0, true, 'Ноябрь')).toBe('Ноябрь · 1–2');
    expect(pageLabel(3, true, 'Декабрь')).toBe('Декабрь · 7–8');
  });
});

describe('swipeFlip: свайп по странице', () => {
  it('влево — следующая, вправо — предыдущая', () => {
    expect(swipeFlip(-150, 10, 300, 390)).toBe(1);
    expect(swipeFlip(150, -10, 300, 390)).toBe(-1);
  });
  it('короткий медленный сдвиг — остаёмся на месте', () => {
    expect(swipeFlip(-40, 0, 600, 390)).toBe(0);
  });
  it('короткий быстрый смахивающий жест — листает', () => {
    expect(swipeFlip(-45, 5, 90, 390)).toBe(1);
  });
  it('вертикальное движение не листает', () => {
    expect(swipeFlip(-120, 200, 300, 390)).toBe(0);
  });
});

describe('wheelFlipper: трекпад и колесо', () => {
  it('один жест — одна страница, сколько бы ни шла инерция', () => {
    const flip = wheelFlipper();
    const out: number[] = [];
    let t = 0;
    // Жест и инерция: события каждые 16 мс полторы секунды, затухают.
    for (let i = 0; i < 95; i++) out.push(flip(Math.max(1, 60 - i), 0, (t += 16)));
    expect(out.filter((x) => x !== 0)).toEqual([1]);
  });

  it('после паузы следующий жест листает снова', () => {
    const flip = wheelFlipper();
    expect(flip(50, 0, 0)).toBe(1);
    expect(flip(50, 0, 16)).toBe(0);
    expect(flip(-50, 0, 600)).toBe(-1);
  });

  it('колесо мыши: вниз — дальше, вверх — назад; щелчки с паузой листают по одной', () => {
    const flip = wheelFlipper();
    expect(flip(0, 100, 0)).toBe(1);
    expect(flip(0, 100, 400)).toBe(1);
    expect(flip(0, -100, 800)).toBe(-1);
  });

  it('мелкое дрожание не листает', () => {
    const flip = wheelFlipper();
    expect(flip(3, 2, 0)).toBe(0);
    expect(flip(-2, 4, 10)).toBe(0);
    expect(flip(3, 1, 20)).toBe(0);
  });

  it('берётся главное направление жеста', () => {
    const flip = wheelFlipper();
    expect(flip(-60, 20, 0)).toBe(-1);
  });
});
