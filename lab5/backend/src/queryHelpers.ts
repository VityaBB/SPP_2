import { BookFilterInput, BookSortInput, PaginationInput } from './types';

export type SortField = 'RELEVANCE' | 'TITLE' | 'YEAR' | 'RATING' | 'POPULARITY' | 'PAGES';
export type SortOrder = 'ASC' | 'DESC';

export function sanitizeSortField(field?: string | null): SortField {
  const allowed: SortField[] = ['RELEVANCE', 'TITLE', 'YEAR', 'RATING', 'POPULARITY', 'PAGES'];
  const value = String(field || 'RELEVANCE').toUpperCase() as SortField;
  return allowed.includes(value) ? value : 'RELEVANCE';
}

export function sanitizeSortOrder(order?: string | null): SortOrder {
  return String(order || 'DESC').toUpperCase() === 'ASC' ? 'ASC' : 'DESC';
}

export function sortToSql(
  field: SortField,
  order: SortOrder,
  hasSearch: boolean,
  alias = 'b',
): string {
  const direction = order === 'ASC' ? 'ASC' : 'DESC';
  switch (field) {
    case 'TITLE':
      return `${alias}.title COLLATE NOCASE ${direction}, ${alias}.id ASC`;
    case 'YEAR':
      return `${alias}.published_year IS NULL, ${alias}.published_year ${direction}, ${alias}.id ASC`;
    case 'RATING':
      return `${alias}.rating IS NULL, ${alias}.rating ${direction}, ${alias}.ratings_count DESC, ${alias}.id ASC`;
    case 'POPULARITY':
      return `${alias}.popularity ${direction}, ${alias}.id ASC`;
    case 'PAGES':
      return `${alias}.page_count IS NULL, ${alias}.page_count ${direction}, ${alias}.id ASC`;
    case 'RELEVANCE':
    default:
      if (hasSearch) {
        return `bm25(books_fts) ASC, ${alias}.popularity DESC, ${alias}.id ASC`;
      }
      return `${alias}.popularity DESC, ${alias}.id ASC`;
  }
}

export function buildFtsQuery(search: string): string {
  const terms = search
    .toLowerCase()
    .normalize('NFKC')
    .match(/[\p{L}\p{N}]+/gu);
  if (!terms || terms.length === 0) return '';
  return terms
    .slice(0, 8)
    .map((term) => `"${term.replace(/"/g, '""')}"*`)
    .join(' AND ');
}

export interface WhereBuildOptions {
  ignoreCategory?: boolean;
  ignoreLanguage?: boolean;
  ignoreSource?: boolean;
  respectSource?: boolean;
}

export interface WhereParts {
  joins: string;
  where: string[];
  params: unknown[];
  hasSearch: boolean;
}

export function buildFilterWhere(
  filter?: BookFilterInput | null,
  options: WhereBuildOptions = {},
): WhereParts {
  const joins: string[] = [];
  const where: string[] = [];
  const params: unknown[] = [];
  let hasSearch = false;

  if (filter?.search && filter.search.trim()) {
    const ftsQuery = buildFtsQuery(filter.search);
    if (ftsQuery) {
      joins.push('JOIN books_fts ON books_fts.book_id = b.id');
      where.push('books_fts MATCH ?');
      params.push(ftsQuery);
      hasSearch = true;
    } else {
      where.push('1 = 0');
    }
  }

  if (!options.ignoreSource && options.respectSource !== false && filter?.source) {
    where.push('b.source = ?');
    params.push(String(filter.source).toLowerCase());
  }
  if (!options.ignoreLanguage && filter?.language) {
    where.push('b.language = ?');
    params.push(String(filter.language).toLowerCase());
  }
  if (typeof filter?.yearFrom === 'number' && Number.isFinite(filter.yearFrom)) {
    where.push('b.published_year >= ?');
    params.push(Math.trunc(filter.yearFrom));
  }
  if (typeof filter?.yearTo === 'number' && Number.isFinite(filter.yearTo)) {
    where.push('b.published_year <= ?');
    params.push(Math.trunc(filter.yearTo));
  }
  if (typeof filter?.minRating === 'number' && Number.isFinite(filter.minRating)) {
    where.push('b.rating IS NOT NULL AND b.rating >= ?');
    params.push(filter.minRating);
  }
  if (filter?.hasCover === true) {
    where.push("b.cover_url IS NOT NULL AND b.cover_url <> ''");
  }

  if (!options.ignoreCategory && filter?.category && filter.category.trim()) {
    where.push(
      'EXISTS (SELECT 1 FROM book_categories bc_f JOIN categories c_f ON c_f.id = bc_f.category_id WHERE bc_f.book_id = b.id AND c_f.name = ? COLLATE NOCASE)',
    );
    params.push(filter.category.trim());
  }

  if (filter?.author && filter.author.trim()) {
    where.push(
      'EXISTS (SELECT 1 FROM book_authors ba_f JOIN authors a_f ON a_f.id = ba_f.author_id WHERE ba_f.book_id = b.id AND instr(lower(a_f.name), lower(?)) > 0)',
    );
    params.push(filter.author.trim());
  }

  if (filter?.publisher && filter.publisher.trim()) {
    where.push(
      'EXISTS (SELECT 1 FROM publishers p_f WHERE p_f.id = b.publisher_id AND instr(lower(p_f.name), lower(?)) > 0)',
    );
    params.push(filter.publisher.trim());
  }

  return { joins: joins.join(' '), where, params, hasSearch };
}

export function normalizePagination(pagination?: PaginationInput | null): {
  page: number;
  limit: number;
  offset: number;
} {
  const page = Math.max(1, Math.trunc(Number(pagination?.page ?? 1)) || 1);
  const rawLimit = Math.trunc(Number(pagination?.limit ?? 20)) || 20;
  const limit = Math.min(100, Math.max(1, rawLimit));
  return { page, limit, offset: (page - 1) * limit };
}

export function normalizeSort(sort?: BookSortInput | null): {
  field: SortField;
  order: SortOrder;
} {
  return {
    field: sanitizeSortField(sort?.field),
    order: sanitizeSortOrder(sort?.order),
  };
}
