// Прокручивается только лента (.book), страница стоит на месте — см. app.css «рамка приложения».

let book: HTMLElement | null = null;

export function setScroller(el: HTMLElement | null): void {
  book = el;
}

/** Лента у самого низа — новые записи, рост поля ввода и клавиатура не отрывают её от низа. */
export function nearBottom(px = 120): boolean {
  return !!book && book.scrollTop + book.clientHeight >= book.scrollHeight - px;
}

export function toBottom(smooth = false): void {
  if (!book) return;
  if (smooth) book.scrollTo({ top: book.scrollHeight, behavior: 'smooth' });
  else book.scrollTop = book.scrollHeight;
}
