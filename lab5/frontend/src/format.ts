export const SOURCE_LABELS: Record<string, string> = {
  GUTENBERG: 'Project Gutenberg',
  OPENLIBRARY: 'Open Library',
  CROSSREF: 'Crossref',
};

export const SOURCE_COLORS: Record<string, string> = {
  GUTENBERG: 'source-gutenberg',
  OPENLIBRARY: 'source-openlibrary',
  CROSSREF: 'source-crossref',
};

export const LANGUAGE_LABELS: Record<string, string> = {
  en: 'Английский',
  ru: 'Русский',
  fr: 'Французский',
  de: 'Немецкий',
  es: 'Испанский',
  it: 'Итальянский',
  pt: 'Португальский',
  nl: 'Нидерландский',
  ja: 'Японский',
  zh: 'Китайский',
  ar: 'Арабский',
  hi: 'Хинди',
  sa: 'Санскрит',
  sv: 'Шведский',
  da: 'Датский',
  no: 'Норвежский',
  fi: 'Финский',
  pl: 'Польский',
  cs: 'Чешский',
  el: 'Греческий',
  he: 'Иврит',
  tr: 'Турецкий',
  la: 'Латинский',
  ko: 'Корейский',
  uk: 'Украинский',
  be: 'Белорусский',
  eo: 'Эсперанто',
  hu: 'Венгерский',
  ro: 'Румынский',
  ca: 'Каталонский',
  fa: 'Персидский',
  ur: 'Урду',
  bn: 'Бенгальский',
  ta: 'Тамильский',
  te: 'Телугу',
  vi: 'Вьетнамский',
  th: 'Тайский',
  id: 'Индонезийский',
  ms: 'Малайский',
  unknown: 'Неизвестный',
};

export function languageLabel(code: string): string {
  return LANGUAGE_LABELS[code] || code.toUpperCase();
}

export function sourceLabel(source: string): string {
  return SOURCE_LABELS[source] || source;
}

export function formatDate(value?: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat('ru-RU').format(value);
}

export function formatRating(value?: number | null): string {
  if (value === null || value === undefined) return '—';
  return value.toFixed(1).replace('.', ',');
}

export function getErrorMessage(error: unknown): string {
  const anyError = error as {
    graphQLErrors?: Array<{ message?: string; extensions?: { code?: string } }>;
    networkError?: { message?: string } | null;
    message?: string;
  };
  if (anyError?.graphQLErrors?.length) {
    return anyError.graphQLErrors.map((item) => item.message || 'Ошибка GraphQL').join('; ');
  }
  if (anyError?.networkError?.message) return anyError.networkError.message;
  if (anyError?.message) return anyError.message;
  return 'Неизвестная ошибка';
}
