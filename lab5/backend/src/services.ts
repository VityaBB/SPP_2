import Database from 'better-sqlite3';
import { config } from './config';
import { stableStringify, TtlCache } from './cache';
import {
  buildFilterWhere,
  normalizePagination,
  normalizeSort,
  sortToSql,
} from './queryHelpers';
import {
  AuthorRow,
  BookFilterInput,
  BookRow,
  BookSortInput,
  CategoryRow,
  PaginationInput,
  PublisherRow,
  ReviewRow,
} from './types';

export const queryCache = new TtlCache(config.cacheTtlMs, 500);

export interface BookConnection {
  items: BookRow[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}

export interface FacetValue {
  value: string;
  count: number;
}

export interface Facets {
  sources: FacetValue[];
  languages: FacetValue[];
  categories: FacetValue[];
  yearRange: { min: number | null; max: number | null };
}

export interface CatalogStats {
  totalBooks: number;
  totalAuthors: number;
  totalCategories: number;
  totalPublishers: number;
  totalReviews: number;
  bySource: FacetValue[];
}

export function getBooks(
  db: Database.Database,
  args: {
    filter?: BookFilterInput | null;
    sort?: BookSortInput | null;
    pagination?: PaginationInput | null;
  },
): BookConnection {
  const { field, order } = normalizeSort(args.sort);
  const { page, limit, offset } = normalizePagination(args.pagination);
  const filter = args.filter ?? {};
  const cacheKey = `books:${stableStringify({ filter, field, order, page, limit })}`;
  const cached = queryCache.get<BookConnection>(cacheKey);
  if (cached) return cached;

  const { joins, where, params, hasSearch } = buildFilterWhere(filter);
  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

  const totalRow = db
    .prepare(`SELECT COUNT(*) AS total FROM books b ${joins} ${whereSql}`)
    .get(...params) as { total: number };
  const total = totalRow.total;

  const orderBy = sortToSql(field, order, hasSearch, 'b');
  const items = db
    .prepare(
      `SELECT b.* FROM books b ${joins} ${whereSql} ORDER BY ${orderBy} LIMIT ? OFFSET ?`,
    )
    .all(...params, limit, offset) as BookRow[];

  const totalPages = total === 0 ? 0 : Math.ceil(total / limit);
  const result: BookConnection = {
    items,
    total,
    page,
    limit,
    totalPages,
    hasNextPage: offset + items.length < total,
    hasPreviousPage: page > 1 && total > 0,
  };
  queryCache.set(cacheKey, result);
  return result;
}

export function getFacets(db: Database.Database, filter?: BookFilterInput | null): Facets {
  const cacheKey = `facets:${stableStringify(filter ?? {})}`;
  const cached = queryCache.get<Facets>(cacheKey);
  if (cached) return cached;

  const full = buildFilterWhere(filter);
  const fullWhere = full.where.length > 0 ? `WHERE ${full.where.join(' AND ')}` : '';

  // Источники: считаем с учётом остальных фильтров, но без фильтра по источнику,
  // и всегда возвращаем все доступные источники (даже с count = 0).
  const noSourceFilter = buildFilterWhere(filter, { ignoreSource: true });
  const noSourceWhere =
    noSourceFilter.where.length > 0 ? `WHERE ${noSourceFilter.where.join(' AND ')}` : '';
  const sourceCounts = new Map(
    (
      db
        .prepare(
          `SELECT b.source AS value, COUNT(*) AS count
           FROM books b ${noSourceFilter.joins} ${noSourceWhere}
           GROUP BY b.source`,
        )
        .all(...noSourceFilter.params) as Array<{ value: string; count: number }>
    ).map((row) => [row.value.toLowerCase(), row.count]),
  );
  const allSources = db
    .prepare('SELECT source, COUNT(*) AS count FROM books GROUP BY source ORDER BY count DESC, source ASC')
    .all() as Array<{ source: string; count: number }>;
  const sources = allSources
    .map((row) => ({
      value: row.source.toUpperCase(),
      count: sourceCounts.get(row.source.toLowerCase()) ?? 0,
    }))
    .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));

  // Языки: не учитываем текущий фильтр по языку, чтобы можно было переключать язык.
  const noLanguage = buildFilterWhere(filter, { ignoreLanguage: true });
  const noLanguageWhere =
    noLanguage.where.length > 0 ? `WHERE ${noLanguage.where.join(' AND ')}` : '';
  const languages = db
    .prepare(
      `SELECT b.language AS value, COUNT(*) AS count
       FROM books b ${noLanguage.joins} ${noLanguageWhere}
       GROUP BY b.language
       ORDER BY count DESC, b.language ASC
       LIMIT 30`,
    )
    .all(...noLanguage.params) as FacetValue[];

  const noCategory = buildFilterWhere(filter, { ignoreCategory: true });
  const catWhere = noCategory.where.length > 0 ? `WHERE ${noCategory.where.join(' AND ')}` : '';
  const categories = db
    .prepare(
      `SELECT c.name AS value, COUNT(*) AS count
       FROM books b
       ${noCategory.joins}
       JOIN book_categories bc ON bc.book_id = b.id
       JOIN categories c ON c.id = bc.category_id
       ${catWhere}
       GROUP BY c.id
       ORDER BY count DESC, c.name COLLATE NOCASE ASC
       LIMIT 30`,
    )
    .all(...noCategory.params) as FacetValue[];

  const yearRow = db
    .prepare(
      `SELECT MIN(b.published_year) AS min, MAX(b.published_year) AS max
       FROM books b ${full.joins} ${fullWhere}`,
    )
    .get(...full.params) as { min: number | null; max: number | null };

  const result: Facets = {
    sources,
    languages,
    categories,
    yearRange: { min: yearRow.min ?? null, max: yearRow.max ?? null },
  };
  queryCache.set(cacheKey, result);
  return result;
}

export function getStats(db: Database.Database): CatalogStats {
  const cacheKey = 'stats';
  const cached = queryCache.get<CatalogStats>(cacheKey);
  if (cached) return cached;

  const totalBooks = (db.prepare('SELECT COUNT(*) AS count FROM books').get() as { count: number }).count;
  const totalAuthors = (db.prepare('SELECT COUNT(*) AS count FROM authors').get() as { count: number }).count;
  const totalCategories = (db.prepare('SELECT COUNT(*) AS count FROM categories').get() as { count: number }).count;
  const totalPublishers = (db.prepare('SELECT COUNT(*) AS count FROM publishers').get() as { count: number }).count;
  const totalReviews = (db.prepare('SELECT COUNT(*) AS count FROM reviews').get() as { count: number }).count;
  const bySource = (
    db
      .prepare('SELECT source AS value, COUNT(*) AS count FROM books GROUP BY source ORDER BY count DESC')
      .all() as Array<{ value: string; count: number }>
  ).map((row) => ({ value: row.value.toUpperCase(), count: row.count }));

  const result: CatalogStats = {
    totalBooks,
    totalAuthors,
    totalCategories,
    totalPublishers,
    totalReviews,
    bySource,
  };
  queryCache.set(cacheKey, result);
  return result;
}

export interface AuthorConnection {
  items: AuthorRow[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}

export function getAuthors(
  db: Database.Database,
  args: { search?: string | null; pagination?: PaginationInput | null },
): AuthorConnection {
  const { page, limit, offset } = normalizePagination(args.pagination);
  const search = args.search?.trim();
  const params: unknown[] = [];
  let whereSql = '';
  if (search) {
    whereSql = 'WHERE instr(lower(a.name), lower(?)) > 0';
    params.push(search);
  }
  const total = (
    db.prepare(`SELECT COUNT(*) AS total FROM authors a ${whereSql}`).get(...params) as {
      total: number;
    }
  ).total;
  const items = db
    .prepare(
      `SELECT a.id, a.name
       FROM authors a
       LEFT JOIN book_authors ba ON ba.author_id = a.id
       ${whereSql}
       GROUP BY a.id
       ORDER BY COUNT(ba.book_id) DESC, a.name COLLATE NOCASE ASC
       LIMIT ? OFFSET ?`,
    )
    .all(...params, limit, offset) as AuthorRow[];
  const totalPages = total === 0 ? 0 : Math.ceil(total / limit);
  return {
    items,
    total,
    page,
    limit,
    totalPages,
    hasNextPage: offset + items.length < total,
    hasPreviousPage: page > 1 && total > 0,
  };
}

export function getCategories(
  db: Database.Database,
  args: { search?: string | null; limit?: number | null },
): CategoryRow[] {
  const limit = Math.min(200, Math.max(1, Math.trunc(Number(args.limit ?? 100)) || 100));
  const search = args.search?.trim();
  const params: unknown[] = [];
  let whereSql = '';
  if (search) {
    whereSql = 'WHERE instr(lower(c.name), lower(?)) > 0';
    params.push(search);
  }
  return db
    .prepare(
      `SELECT c.id, c.name
       FROM categories c
       ${whereSql}
       ORDER BY c.name COLLATE NOCASE ASC
       LIMIT ?`,
    )
    .all(...params, limit) as CategoryRow[];
}

export function getPublishers(
  db: Database.Database,
  args: { search?: string | null; limit?: number | null },
): PublisherRow[] {
  const limit = Math.min(200, Math.max(1, Math.trunc(Number(args.limit ?? 50)) || 50));
  const search = args.search?.trim();
  const params: unknown[] = [];
  let whereSql = '';
  if (search) {
    whereSql = 'WHERE instr(lower(p.name), lower(?)) > 0';
    params.push(search);
  }
  return db
    .prepare(
      `SELECT p.id, p.name
       FROM publishers p
       ${whereSql}
       ORDER BY (SELECT COUNT(*) FROM books b WHERE b.publisher_id = p.id) DESC, p.name COLLATE NOCASE ASC
       LIMIT ?`,
    )
    .all(...params, limit) as PublisherRow[];
}

export function getReviews(
  db: Database.Database,
  args: { bookId?: string | null; limit?: number | null },
): ReviewRow[] {
  const limit = Math.min(100, Math.max(1, Math.trunc(Number(args.limit ?? 20)) || 20));
  if (args.bookId) {
    const bookId = Number(args.bookId);
    if (!Number.isInteger(bookId)) return [];
    return db
      .prepare('SELECT * FROM reviews WHERE book_id = ? ORDER BY created_at DESC, id DESC LIMIT ?')
      .all(bookId, limit) as ReviewRow[];
  }
  return db
    .prepare('SELECT * FROM reviews ORDER BY created_at DESC, id DESC LIMIT ?')
    .all(limit) as ReviewRow[];
}
