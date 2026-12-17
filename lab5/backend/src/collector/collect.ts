import Database from 'better-sqlite3';
import { initDb } from '../db';
import { config } from '../config';
import { CollectedBook, CollectorRunResult, SourceName } from './types';

const USER_AGENT = 'BookAggregatorLab/1.0 (educational project)';
const MAX_YEAR = new Date().getFullYear() + 1;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function decodeEntities(text: string): string {
  return text
    .replace(/&#(\d+);/g, (_match, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_match, code) => String.fromCharCode(parseInt(code, 16)))
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function clean(value: unknown, maxLength = 300): string | null {
  if (value === null || value === undefined) return null;
  const text = decodeEntities(String(Array.isArray(value) ? value[0] : value))
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return null;
  return text.slice(0, maxLength);
}

function hasCyrillic(value: unknown): boolean {
  return /[\u0400-\u04FF]/.test(String(value || ''));
}

function cleanList(values: unknown, maxItems: number, maxLength = 120): string[] {
  const raw = Array.isArray(values) ? values : values ? [values] : [];
  const result: string[] = [];
  const seen = new Set<string>();
  for (const value of raw) {
    const item = clean(value, maxLength);
    if (!item) continue;
    const key = item.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(item);
    if (result.length >= maxItems) break;
  }
  return result;
}

function toInt(value: unknown, min = 0, max = Number.MAX_SAFE_INTEGER): number | null {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(Array.isArray(value) ? value[0] : value);
  if (!Number.isFinite(num)) return null;
  const int = Math.trunc(num);
  if (int < min || int > max) return null;
  return int;
}

function toRating(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(Array.isArray(value) ? value[0] : value);
  if (!Number.isFinite(num) || num <= 0 || num > 5) return null;
  return Math.round(num * 100) / 100;
}

const LANGUAGE_NAMES: Record<string, string> = {
  english: 'en',
  russian: 'ru',
  french: 'fr',
  german: 'de',
  spanish: 'es',
  italian: 'it',
  portuguese: 'pt',
  dutch: 'nl',
  japanese: 'ja',
  chinese: 'zh',
  arabic: 'ar',
  hindi: 'hi',
  sanskrit: 'sa',
  swedish: 'sv',
  danish: 'da',
  norwegian: 'no',
  finnish: 'fi',
  polish: 'pl',
  czech: 'cs',
  greek: 'el',
  hebrew: 'he',
  turkish: 'tr',
  latin: 'la',
  korean: 'ko',
  ukrainian: 'uk',
  belarusian: 'be',
  esperanto: 'eo',
  hungarian: 'hu',
  romanian: 'ro',
  catalan: 'ca',
  persian: 'fa',
  urdu: 'ur',
  bengali: 'bn',
  tamil: 'ta',
  telugu: 'te',
  vietnamese: 'vi',
  thai: 'th',
  indonesian: 'id',
  malay: 'ms',
  unk: 'unknown',
};

const LANGUAGE_CODES: Record<string, string> = {
  eng: 'en',
  en: 'en',
  rus: 'ru',
  ru: 'ru',
  fre: 'fr',
  fra: 'fr',
  fr: 'fr',
  ger: 'de',
  deu: 'de',
  de: 'de',
  spa: 'es',
  es: 'es',
  ita: 'it',
  it: 'it',
  por: 'pt',
  pt: 'pt',
  dut: 'nl',
  nld: 'nl',
  nl: 'nl',
  jpn: 'ja',
  ja: 'ja',
  zho: 'zh',
  chi: 'zh',
  zh: 'zh',
  ara: 'ar',
  ar: 'ar',
  hin: 'hi',
  hi: 'hi',
  san: 'sa',
  sa: 'sa',
  swe: 'sv',
  sv: 'sv',
  dan: 'da',
  da: 'da',
  nor: 'no',
  no: 'no',
  fin: 'fi',
  fi: 'fi',
  pol: 'pl',
  pl: 'pl',
  cze: 'cs',
  ces: 'cs',
  cs: 'cs',
  gre: 'el',
  ell: 'el',
  el: 'el',
  heb: 'he',
  he: 'he',
  tur: 'tr',
  tr: 'tr',
  lat: 'la',
  la: 'la',
  kor: 'ko',
  ko: 'ko',
  ukr: 'uk',
  uk: 'uk',
  bel: 'be',
  be: 'be',
  epo: 'eo',
  eo: 'eo',
  hun: 'hu',
  hu: 'hu',
  rum: 'ro',
  ron: 'ro',
  ro: 'ro',
  cat: 'ca',
  ca: 'ca',
  per: 'fa',
  fas: 'fa',
  fa: 'fa',
  urd: 'ur',
  ur: 'ur',
  ben: 'bn',
  bn: 'bn',
  tam: 'ta',
  ta: 'ta',
  tel: 'te',
  te: 'te',
  vie: 'vi',
  vi: 'vi',
  tha: 'th',
  th: 'th',
  ind: 'id',
  id: 'id',
  may: 'ms',
  msa: 'ms',
  ms: 'ms',
};

function normalizeLanguage(value: unknown): string {
  const raw = clean(Array.isArray(value) ? value[0] : value, 40)?.toLowerCase();
  if (!raw) return 'unknown';
  if (LANGUAGE_NAMES[raw]) return LANGUAGE_NAMES[raw];
  if (LANGUAGE_CODES[raw]) return LANGUAGE_CODES[raw];
  if (/^[a-z]{2}$/.test(raw)) return raw;
  if (/^[a-z]{3}$/.test(raw)) return raw;
  return 'unknown';
}

async function fetchJson<T>(
  url: string,
  label: string,
  attempts = 2,
  timeoutMs = 4_000,
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      return (await response.json()) as T;
    } catch (error) {
      lastError = error;
      if (attempt < attempts) {
        await sleep(300 * attempt);
      }
    }
  }
  throw new Error(`${label}: ${lastError instanceof Error ? lastError.message : String(lastError)}`);
}

async function mapLimit<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const index = nextIndex;
      nextIndex += 1;
      if (index >= items.length) return;
      results[index] = await worker(items[index], index);
    }
  });
  await Promise.all(runners);
  return results;
}

interface WriteResult {
  inserted: boolean;
}

function createWriter(db: Database.Database) {
  const findBook = db.prepare('SELECT id FROM books WHERE source = ? AND source_id = ?');
  const insertBook = db.prepare(`
    INSERT INTO books (
      source, source_id, title, description, language, published_year, page_count,
      rating, ratings_count, popularity, isbn, cover_url, source_url, publisher_id
    ) VALUES (
      @source, @sourceId, @title, @description, @language, @publishedYear, @pageCount,
      @rating, @ratingsCount, @popularity, @isbn, @coverUrl, @sourceUrl, @publisherId
    )
  `);
  const updateBook = db.prepare(`
    UPDATE books SET
      title = @title,
      description = @description,
      language = @language,
      published_year = @publishedYear,
      page_count = @pageCount,
      rating = @rating,
      ratings_count = @ratingsCount,
      popularity = @popularity,
      isbn = @isbn,
      cover_url = @coverUrl,
      source_url = @sourceUrl,
      publisher_id = @publisherId,
      updated_at = CURRENT_TIMESTAMP
    WHERE id = @id
  `);
  const deleteBookAuthors = db.prepare('DELETE FROM book_authors WHERE book_id = ?');
  const deleteBookCategories = db.prepare('DELETE FROM book_categories WHERE book_id = ?');
  const deleteFts = db.prepare('DELETE FROM books_fts WHERE book_id = ?');
  const insertBookAuthor = db.prepare(
    'INSERT OR IGNORE INTO book_authors (book_id, author_id, position) VALUES (?, ?, ?)',
  );
  const insertBookCategory = db.prepare(
    'INSERT OR IGNORE INTO book_categories (book_id, category_id) VALUES (?, ?)',
  );
  const insertFts = db.prepare(`
    INSERT INTO books_fts (book_id, title, description, authors, categories, publisher)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  const idCache: Record<'author' | 'category' | 'publisher', Map<string, number>> = {
    author: new Map(),
    category: new Map(),
    publisher: new Map(),
  };
  const tableMap = {
    author: 'authors',
    category: 'categories',
    publisher: 'publishers',
  } as const;

  function getOrCreateId(kind: 'author' | 'category' | 'publisher', name: string): number {
    const key = name.toLowerCase();
    const cached = idCache[kind].get(key);
    if (cached) return cached;
    const table = tableMap[kind];
    const existing = db
      .prepare(`SELECT id FROM ${table} WHERE name = ? COLLATE NOCASE`)
      .get(name) as { id: number } | undefined;
    let id: number;
    if (existing) {
      id = existing.id;
    } else {
      const info = db.prepare(`INSERT INTO ${table} (name) VALUES (?)`).run(name);
      id = Number(info.lastInsertRowid);
    }
    idCache[kind].set(key, id);
    return id;
  }

  const upsertOne = db.transaction((book: CollectedBook, normalized: NormalizedBook) => {
    const publisherId = normalized.publisher
      ? getOrCreateId('publisher', normalized.publisher)
      : null;
    const existing = findBook.get(book.source, book.sourceId) as { id: number } | undefined;
    let bookId: number;
    let inserted = false;
    if (existing) {
      bookId = existing.id;
      updateBook.run({ ...normalized, publisherId, id: bookId });
    } else {
      const info = insertBook.run({ ...normalized, source: book.source, sourceId: book.sourceId, publisherId });
      bookId = Number(info.lastInsertRowid);
      inserted = true;
    }

    deleteBookAuthors.run(bookId);
    deleteBookCategories.run(bookId);
    normalized.authors.forEach((name, index) => {
      insertBookAuthor.run(bookId, getOrCreateId('author', name), index);
    });
    normalized.categories.forEach((name) => {
      insertBookCategory.run(bookId, getOrCreateId('category', name));
    });

    deleteFts.run(bookId);
    insertFts.run(
      bookId,
      normalized.title,
      normalized.description || '',
      normalized.authors.join(' '),
      normalized.categories.join(' '),
      normalized.publisher || '',
    );
    return inserted;
  });

  return {
    persistBatch(books: CollectedBook[]): WriteResult[] {
      const results: WriteResult[] = [];
      for (const book of books) {
        const normalized = normalizeBook(book);
        if (!normalized) continue;
        const inserted = upsertOne(book, normalized);
        results.push({ inserted });
      }
      return results;
    },
  };
}

interface NormalizedBook {
  title: string;
  description: string | null;
  language: string;
  publishedYear: number | null;
  pageCount: number | null;
  rating: number | null;
  ratingsCount: number;
  popularity: number;
  isbn: string | null;
  coverUrl: string | null;
  sourceUrl: string | null;
  authors: string[];
  categories: string[];
  publisher: string | null;
}

function normalizeBook(book: CollectedBook): NormalizedBook | null {
  const title = clean(book.title, 500);
  const sourceId = clean(book.sourceId, 300);
  if (!title || !sourceId) return null;
  const publisher = clean(book.publisher, 200);
  return {
    title,
    description: clean(book.description, 2000),
    language: normalizeLanguage(book.language),
    publishedYear: toInt(book.publishedYear, 1, MAX_YEAR),
    pageCount: toInt(book.pageCount, 1, 100_000),
    rating: toRating(book.rating),
    ratingsCount: toInt(book.ratingsCount, 0, 100_000_000) ?? 0,
    popularity: toInt(book.popularity, 0, 1_000_000_000) ?? 0,
    isbn: clean(book.isbn, 32),
    coverUrl: clean(book.coverUrl, 600),
    sourceUrl: clean(book.sourceUrl, 600),
    authors: cleanList(book.authors, 8, 160),
    categories: cleanList(book.categories, 6, 100),
    publisher,
  };
}

// ----------------------------- Sources ------------------------------------

interface GutendexResponse {
  results: Array<{
    id: number;
    title: string;
    authors?: Array<{ name: string }>;
    summaries?: string[];
    subjects?: string[];
    bookshelves?: string[];
    languages?: string[];
    formats?: Record<string, string>;
    download_count?: number;
  }>;
}

function normalizeGutenberg(item: GutendexResponse['results'][number]): CollectedBook {
  const formats = item.formats || {};
  const cover = formats['image/jpeg'] || formats['image/jpeg; charset=utf-8'] || null;
  const categories = [
    ...(item.subjects || []),
    ...(item.bookshelves || []).map((shelf) => shelf.replace(/^Category:\s*/i, '')),
  ];
  return {
    source: 'gutenberg',
    sourceId: String(item.id),
    title: item.title,
    description: item.summaries?.[0] || null,
    authors: (item.authors || []).map((a) => a.name),
    categories,
    publisher: 'Project Gutenberg',
    language: item.languages?.[0] || 'unknown',
    popularity: item.download_count ?? 0,
    coverUrl: cover,
    sourceUrl: `https://www.gutenberg.org/ebooks/${item.id}`,
  };
}

interface OpenLibraryResponse {
  docs: Array<{
    key: string;
    title: string;
    author_name?: string[];
    first_publish_year?: number;
    language?: string[];
    subject?: string[];
    publisher?: string[];
    ratings_average?: number;
    ratings_count?: number;
    isbn?: string[];
    cover_i?: number;
    number_of_pages_median?: number;
    edition_count?: number;
  }>;
}

function normalizeOpenLibrary(doc: OpenLibraryResponse['docs'][number]): CollectedBook {
  const authors = doc.author_name || [];
  const title = doc.title;
  const language =
    (doc.language || []).includes('rus') && (hasCyrillic(title) || authors.some(hasCyrillic))
      ? 'ru'
      : doc.language?.[0] || 'unknown';
  return {
    source: 'openlibrary',
    sourceId: doc.key.replace(/^\/works\//, ''),
    title,
    description: null,
    authors,
    categories: (doc.subject || []).slice(0, 6),
    publisher: doc.publisher?.[0] || null,
    language,
    publishedYear: doc.first_publish_year ?? null,
    pageCount: doc.number_of_pages_median ?? null,
    rating: doc.ratings_average ?? null,
    ratingsCount: doc.ratings_count ?? 0,
    popularity: doc.edition_count ?? 0,
    isbn: doc.isbn?.[0] || null,
    coverUrl: doc.cover_i ? `https://covers.openlibrary.org/b/id/${doc.cover_i}-M.jpg` : null,
    sourceUrl: `https://openlibrary.org${doc.key}`,
  };
}

function normalizeOpenLibraryRussian(doc: OpenLibraryResponse['docs'][number]): CollectedBook {
  const book = normalizeOpenLibrary(doc);
  return { ...book, language: 'ru' };
}

const RUSSIAN_CROSSREF_QUERIES = [
  'история',
  'русская литература',
  'экономика',
  'учебник',
  'философия',
  'право',
  'математика',
  'физика',
  'химия',
  'биология',
  'медицина',
  'психология',
  'педагогика',
  'социология',
  'политология',
  'культурология',
  'языкознание',
  'литературоведение',
  'менеджмент',
  'маркетинг',
  'финансы',
  'бухгалтерский учет',
  'юриспруденция',
  'информатика',
  'программирование',
  'инженерия',
  'строительство',
  'транспорт',
  'сельское хозяйство',
  'экология',
  'география',
  'геология',
  'астрономия',
  'спорт',
  'туризм',
  'кулинария',
  'искусство',
  'музыка',
  'религия',
  'роман',
  'повесть',
  'рассказы',
  'поэзия',
  'стихи',
  'детская литература',
  'фантастика',
  'детектив',
  'приключения',
  'война',
  'общество',
  'наука',
  'техника',
  'образование',
  'культура',
  'здоровье',
  'бизнес',
  'иностранные языки',
];

interface CrossrefResponse {
  message: {
    items: Array<{
      DOI: string;
      title?: string[];
      author?: Array<{ given?: string; family?: string; name?: string }>;
      publisher?: string;
      issued?: { 'date-parts'?: Array<Array<number | null>> };
      ISBN?: string[];
      subject?: string[];
      'is-referenced-by-count'?: number;
      URL?: string;
    }>;
  };
}

function normalizeCrossref(item: CrossrefResponse['message']['items'][number]): CollectedBook {
  const authors = (item.author || [])
    .map((author) => {
      if (author.family) {
        return `${author.given || ''} ${author.family}`.trim();
      }
      return (author.name || '').trim();
    })
    .filter(Boolean);
  const title = item.title?.[0] || item.DOI;
  const language = hasCyrillic(title) || authors.some(hasCyrillic) ? 'ru' : 'unknown';
  return {
    source: 'crossref',
    sourceId: item.DOI,
    title,
    description: null,
    authors,
    categories: item.subject || [],
    publisher: item.publisher || 'Crossref',
    language,
    publishedYear: item.issued?.['date-parts']?.[0]?.[0] ?? null,
    popularity: item['is-referenced-by-count'] ?? 0,
    isbn: item.ISBN?.[0] || null,
    coverUrl: null,
    sourceUrl: item.URL || `https://doi.org/${item.DOI}`,
  };
}

class Collector {
  private db: Database.Database;
  private writer: ReturnType<typeof createWriter>;
  private seen: Record<SourceName, Set<string>> = {
    gutenberg: new Set(),
    openlibrary: new Set(),
    crossref: new Set(),
  };

  constructor(db: Database.Database) {
    this.db = db;
    this.writer = createWriter(db);
  }

  private persistAdditive(
    source: SourceName,
    books: CollectedBook[],
    remaining: number,
  ): { processed: number; inserted: number; updated: number } {
    if (remaining <= 0) return { processed: 0, inserted: 0, updated: 0 };
    const before = this.seen[source].size;
    return this.persist(source, books, before + remaining);
  }

  private persist(source: SourceName, books: CollectedBook[], targetCount: number): { processed: number; inserted: number; updated: number } {
    const fresh: CollectedBook[] = [];
    for (const book of books) {
      if (this.seen[source].size >= targetCount) break;
      const id = String(book.sourceId);
      if (!id || this.seen[source].has(id)) continue;
      const title = clean(book.title, 500);
      if (!title) continue;
      this.seen[source].add(id);
      fresh.push(book);
    }
    if (fresh.length === 0) return { processed: 0, inserted: 0, updated: 0 };
    const results = this.db.transaction(() => this.writer.persistBatch(fresh))();
    const inserted = results.filter((r) => r.inserted).length;
    return { processed: results.length, inserted, updated: results.length - inserted };
  }

  async collectGutenberg(target: number): Promise<CollectorRunResult> {
    const source: SourceName = 'gutenberg';
    let inserted = 0;
    let updated = 0;
    let failedRequests = 0;
    const maxPages = Math.ceil(target / 32) + 20;
    for (let page = 1; page <= maxPages && this.seen[source].size < target; page += 4) {
      const pages = [page, page + 1, page + 2, page + 3].filter((p) => p <= maxPages);
      const responses = await mapLimit(pages, 4, async (p) => {
        try {
          const data = await fetchJson<GutendexResponse>(
            `https://gutendex.com/books/?page=${p}`,
            `gutendex page ${p}`,
          );
          return data.results.map(normalizeGutenberg);
        } catch (error) {
          failedRequests += 1;
          console.warn(`[collect] ${error instanceof Error ? error.message : error}`);
          return [] as CollectedBook[];
        }
      });
      const all = responses.flat();
      const result = this.persist(source, all, target);
      inserted += result.inserted;
      updated += result.updated;
      if (result.processed > 0) {
        console.log(`[collect] gutenberg: ${this.seen[source].size}/${target} (inserted ${inserted})`);
      }
    }
    return { source, collected: this.seen[source].size, inserted, updated, failedRequests };
  }

  async collectOpenLibrary(target: number): Promise<CollectorRunResult> {
    const source: SourceName = 'openlibrary';
    const subjects = [
      'fiction',
      'history',
      'science',
      'biography',
      'poetry',
      'fantasy',
      'romance',
      'mystery',
      'children\'s fiction',
      'philosophy',
      'religion',
      'travel',
      'art',
      'music',
      'business',
      'psychology',
      'education',
      'cooking',
      'health',
      'sports',
    ];
    const fields = [
      'key',
      'title',
      'author_name',
      'first_publish_year',
      'language',
      'subject',
      'publisher',
      'ratings_average',
      'ratings_count',
      'isbn',
      'cover_i',
      'number_of_pages_median',
      'edition_count',
    ].join(',');
    let inserted = 0;
    let updated = 0;
    let failedRequests = 0;
    for (let page = 1; page <= 30 && this.seen[source].size < target; page += 1) {
      const requests = subjects.map((subject) => ({ subject, page }));
      const responses = await mapLimit(requests, 4, async ({ subject, page: p }) => {
        const url =
          `https://openlibrary.org/search.json?q=${encodeURIComponent(`subject:${subject}`)}` +
          `&page=${p}&limit=100&fields=${encodeURIComponent(fields)}`;
        try {
          const data = await fetchJson<OpenLibraryResponse>(url, `openlibrary ${subject} page ${p}`);
          return (data.docs || [])
            .filter((doc) => doc && doc.key && doc.title)
            .map(normalizeOpenLibrary);
        } catch (error) {
          failedRequests += 1;
          console.warn(`[collect] ${error instanceof Error ? error.message : error}`);
          return [] as CollectedBook[];
        }
      });
      const result = this.persist(source, responses.flat(), target);
      inserted += result.inserted;
      updated += result.updated;
      if (result.processed > 0) {
        console.log(`[collect] openlibrary: ${this.seen[source].size}/${target} (inserted ${inserted})`);
      }
    }
    return { source, collected: this.seen[source].size, inserted, updated, failedRequests };
  }

  async collectCrossref(target: number): Promise<CollectorRunResult> {
    const source: SourceName = 'crossref';
    let inserted = 0;
    let updated = 0;
    let failedRequests = 0;
    const rows = 500;
    const select =
      'DOI,title,author,publisher,issued,ISBN,subject,is-referenced-by-count,URL';
    const maxOffset = Math.max(target * 3, 20_000);
    for (let offset = 0; offset < maxOffset && this.seen[source].size < target; offset += rows * 2) {
      const offsets = [offset, offset + rows];
      const responses = await mapLimit(offsets, 2, async (off) => {
        const url =
          `https://api.crossref.org/works?filter=type:book&rows=${rows}&offset=${off}` +
          `&select=${encodeURIComponent(select)}&mailto=student@example.com`;
        try {
          const data = await fetchJson<CrossrefResponse>(
            url,
            `crossref offset ${off}`,
            3,
            20_000,
          );
          return (data.message?.items || [])
            .filter((item) => item && item.DOI && item.title && item.title[0])
            .map(normalizeCrossref);
        } catch (error) {
          failedRequests += 1;
          console.warn(`[collect] ${error instanceof Error ? error.message : error}`);
          return [] as CollectedBook[];
        }
      });
      const result = this.persist(source, responses.flat(), target);
      inserted += result.inserted;
      updated += result.updated;
      if (result.processed > 0) {
        console.log(`[collect] crossref: ${this.seen[source].size}/${target} (inserted ${inserted})`);
      }
    }
    return { source, collected: this.seen[source].size, inserted, updated, failedRequests };
  }

  async collectOpenLibraryRussian(target: number): Promise<CollectorRunResult> {
    const source: SourceName = 'openlibrary';
    let inserted = 0;
    let updated = 0;
    let failedRequests = 0;
    let collected = 0;
    const fields = [
      'key',
      'title',
      'author_name',
      'first_publish_year',
      'language',
      'subject',
      'publisher',
      'ratings_average',
      'ratings_count',
      'isbn',
      'cover_i',
      'number_of_pages_median',
      'edition_count',
    ].join(',');

    // Фаза 1: книги с русским языком (q=language:rus), свежие поступления.
    const phaseATarget = Math.min(1200, target);
    const maxPagesA = Math.ceil(phaseATarget / 100) + 10;
    for (let page = 1; page <= maxPagesA && collected < phaseATarget; page += 4) {
      const pages = [page, page + 1, page + 2, page + 3].filter((p) => p <= maxPagesA);
      const responses = await mapLimit(pages, 4, async (p) => {
        const url =
          `https://openlibrary.org/search.json?q=${encodeURIComponent('language:rus')}` +
          `&sort=new&page=${p}&limit=100&fields=${encodeURIComponent(fields)}`;
        try {
          const data = await fetchJson<OpenLibraryResponse>(url, `openlibrary ru page ${p}`, 3, 15_000);
          return (data.docs || [])
            .filter(
              (doc) =>
                doc &&
                doc.key &&
                doc.title &&
                doc.title.length <= 300 &&
                (doc.language || []).includes('rus'),
            )
            .map(normalizeOpenLibraryRussian);
        } catch (error) {
          failedRequests += 1;
          console.warn(`[collect] ${error instanceof Error ? error.message : error}`);
          return [] as CollectedBook[];
        }
      });
      for (const list of responses) {
        if (collected >= phaseATarget) break;
        const result = this.persistAdditive(source, list, phaseATarget - collected);
        collected += result.processed;
        inserted += result.inserted;
        updated += result.updated;
      }
      if (collected > 0) {
        console.log(`[collect] openlibrary-ru: ${collected}/${target} (inserted ${inserted})`);
      }
    }

    // Фаза 2: русская проза (subject:"Russian fiction") — больше русских авторов.
    const maxPagesB = 20;
    for (let page = 1; page <= maxPagesB && collected < target; page += 4) {
      const pages = [page, page + 1, page + 2, page + 3].filter((p) => p <= maxPagesB);
      const responses = await mapLimit(pages, 4, async (p) => {
        const url =
          `https://openlibrary.org/search.json?q=${encodeURIComponent('subject:"Russian fiction"')}` +
          `&page=${p}&limit=100&fields=${encodeURIComponent(fields)}`;
        try {
          const data = await fetchJson<OpenLibraryResponse>(url, `openlibrary russian fiction page ${p}`, 3, 15_000);
          return (data.docs || [])
            .filter((doc) => doc && doc.key && doc.title && doc.title.length <= 300)
            .map(normalizeOpenLibrary);
        } catch (error) {
          failedRequests += 1;
          console.warn(`[collect] ${error instanceof Error ? error.message : error}`);
          return [] as CollectedBook[];
        }
      });
      for (const list of responses) {
        if (collected >= target) break;
        const result = this.persistAdditive(source, list, target - collected);
        collected += result.processed;
        inserted += result.inserted;
        updated += result.updated;
      }
      if (collected > 0) {
        console.log(`[collect] openlibrary-ru: ${collected}/${target} (inserted ${inserted})`);
      }
    }

    return { source, collected, inserted, updated, failedRequests };
  }

  async collectCrossrefRussian(target: number): Promise<CollectorRunResult> {
    const source: SourceName = 'crossref';
    let inserted = 0;
    let updated = 0;
    let failedRequests = 0;
    let collected = 0;
    const rows = 200;
    const select =
      'DOI,title,author,publisher,issued,ISBN,subject,is-referenced-by-count,URL';
    for (
      let qi = 0;
      qi < RUSSIAN_CROSSREF_QUERIES.length && collected < target;
      qi += 2
    ) {
      const batch = RUSSIAN_CROSSREF_QUERIES.slice(qi, qi + 2);
      const responses = await mapLimit(batch, 2, async (query) => {
        const url =
          `https://api.crossref.org/works?filter=type:book&rows=${rows}&offset=0` +
          `&query=${encodeURIComponent(query)}` +
          `&select=${encodeURIComponent(select)}&mailto=student@example.com`;
        try {
          const data = await fetchJson<CrossrefResponse>(
            url,
            `crossref ru "${query}"`,
            3,
            20_000,
          );
          return (data.message?.items || [])
            .filter((item) => item && item.DOI && item.title && item.title[0])
            .map(normalizeCrossref)
            .filter((book) => book.language === 'ru');
        } catch (error) {
          failedRequests += 1;
          console.warn(`[collect] ${error instanceof Error ? error.message : error}`);
          return [] as CollectedBook[];
        }
      });
      for (const list of responses) {
        if (collected >= target) break;
        const result = this.persistAdditive(source, list, target - collected);
        collected += result.processed;
        inserted += result.inserted;
        updated += result.updated;
      }
      if (collected > 0) {
        console.log(`[collect] crossref-ru: ${collected}/${target} (inserted ${inserted})`);
      }
    }
    return { source, collected, inserted, updated, failedRequests };
  }
}

function pruneStaleSources(db: Database.Database): void {
  const activeSources = ['gutenberg', 'openlibrary', 'crossref'];
  const placeholdersSql = activeSources.map(() => '?').join(',');
  const stale = db
    .prepare(`SELECT id FROM books WHERE source NOT IN (${placeholdersSql})`)
    .all(...activeSources) as Array<{ id: number }>;
  if (stale.length === 0) return;
  const deleteFts = db.prepare('DELETE FROM books_fts WHERE book_id = ?');
  const deleteBook = db.prepare('DELETE FROM books WHERE id = ?');
  db.transaction(() => {
    for (const row of stale) {
      deleteFts.run(row.id);
      deleteBook.run(row.id);
    }
    db.exec(`
      DELETE FROM authors WHERE id NOT IN (SELECT DISTINCT author_id FROM book_authors);
      DELETE FROM categories WHERE id NOT IN (SELECT DISTINCT category_id FROM book_categories);
      DELETE FROM publishers WHERE id NOT IN (SELECT DISTINCT publisher_id FROM books WHERE publisher_id IS NOT NULL);
    `);
  })();
  console.log(`[collect] removed ${stale.length} records from obsolete sources`);
}

async function main() {
  const targets = {
    gutenberg: config.collectTargetGutenberg,
    openlibrary: config.collectTargetOpenLibrary,
    crossref: config.collectTargetCrossref,
    openlibraryRussian: config.collectTargetOpenLibraryRussian,
    crossrefRussian: config.collectTargetCrossrefRussian,
  };
  console.log(
    `[collect] start: targets gutenberg=${targets.gutenberg}, openlibrary=${targets.openlibrary}, ` +
      `crossref=${targets.crossref}, openlibraryRu=${targets.openlibraryRussian}, crossrefRu=${targets.crossrefRussian}`,
  );
  const db = initDb();
  pruneStaleSources(db);
  const collector = new Collector(db);
  const startedAt = Date.now();
  const results: CollectorRunResult[] = [];

  const runners: Array<() => Promise<CollectorRunResult>> = [
    () => collector.collectGutenberg(targets.gutenberg),
    () => collector.collectOpenLibrary(targets.openlibrary),
    () => collector.collectCrossref(targets.crossref),
    () => collector.collectOpenLibraryRussian(targets.openlibraryRussian),
    () => collector.collectCrossrefRussian(targets.crossrefRussian),
  ];
  for (const run of runners) {
    try {
      results.push(await run());
    } catch (error) {
      console.error(`[collect] source failed: ${error instanceof Error ? error.message : error}`);
    }
  }

  console.log('[collect] summary:');
  for (const result of results) {
    console.log(
      `  ${result.source}: collected=${result.collected}, inserted=${result.inserted}, updated=${result.updated}, failedRequests=${result.failedRequests}`,
    );
  }
  const totals = db
    .prepare('SELECT source, COUNT(*) AS count FROM books GROUP BY source ORDER BY source')
    .all() as Array<{ source: string; count: number }>;
  const total = totals.reduce((sum, row) => sum + row.count, 0);
  console.log(`[collect] database total: ${total} books (${Math.round((Date.now() - startedAt) / 1000)}s)`);
  console.log(`[collect] by source: ${totals.map((t) => `${t.source}=${t.count}`).join(', ')}`);
  db.close();
  if (total < 10000) {
    console.warn('[collect] WARNING: fewer than 10000 books collected');
  }
}

main().catch((error) => {
  console.error('[collect] fatal:', error);
  process.exitCode = 1;
});
