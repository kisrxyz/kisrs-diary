// Переносы по слогам (пакет hyphen, правила TeX для русского языка). Своих типов у пакета нет.
declare module 'hyphen/ru' {
  export function hyphenateSync(text: string, options?: { hyphenChar?: string; minWordLength?: number; exceptions?: string[] }): string;
}
