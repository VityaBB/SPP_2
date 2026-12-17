import Database from 'better-sqlite3';
import DataLoader from 'dataloader';
import {
  AuthorRow,
  BookRow,
  CategoryRow,
  PublisherRow,
  RatingBreakdown,
  ReviewRow,
} from './types';
import { sanitizeSortField, sanitizeSortOrder, sortToSql } from './queryHelpers';

function placeholders(count: number): string {
  return new Array(count).fill('?').join(',');
}

function sanitizeLimit(limit: number, fallback = 5, max = 50): number {
  const value = Math.trunc(Number(limit));
  if (!Number.isFinite(value) || value <= 0) return fallback;
  return Math.min(max, value);
}

function createBooksByRelationLoader(
  db: Database.Database,
  relationTable: 'book_authors' | 'book_categories' | 'books',
  relationColumn: 'author_id' | 'category_id' | 'publisher_id',
) {
  return new DataLoader<string, BookRow[]>(async (keys) => {
    interface Group {
      relationIds: number[];
      limit: number;
      field: ReturnType<typeof sanitizeSortField>;
      order: ReturnType<typeof sanitizeSortOrder>;
      parsedKeys: Array<{ key: string; relationId: number }>;
    }
    const groups = new Map<string, Group>();
    const parsedAll: Array<{ key: string; relationId: number; groupKey: string }> = [];

    for (const key of keys) {
      const [rawId, rawLimit, rawField, rawOrder] = key.split('|');
      const relationId = Number(rawId);
      const limit = sanitizeLimit(Number(rawLimit), 5, 50);
      const field = sanitizeSortField(rawField);
      const order = sanitizeSortOrder(rawOrder);
      if (!Number.isInteger(relationId)) continue;
      const groupKey = `${field}|${order}|${limit}`;
      let group = groups.get(groupKey);
      if (!group) {
        group = { relationIds: [], limit, field, order, parsedKeys: [] };
        groups.set(groupKey, group);
      }
      if (!group.relationIds.includes(relationId)) {
        group.relationIds.push(relationId);
      }
      group.parsedKeys.push({ key, relationId });
      parsedAll.push({ key, relationId, groupKey });
    }

    const results = new Map<string, BookRow[]>();

    for (const [groupKey, group] of groups) {
      if (group.relationIds.length === 0) continue;
      const orderBy = sortToSql(group.field, group.order, false, 'b');
      const relationSubquery =
        relationTable === 'books'
          ? `SELECT id AS book_id, publisher_id AS _relation_id
             FROM books
             WHERE publisher_id IN (${placeholders(group.relationIds.length)})`
          : `SELECT book_id, ${relationColumn} AS _relation_id
             FROM ${relationTable}
             WHERE ${relationColumn} IN (${placeholders(group.relationIds.length)})`;
      const sql = `
        SELECT * FROM (
          SELECT b.*, rel._relation_id AS _relation_id,
                 ROW_NUMBER() OVER (PARTITION BY rel._relation_id ORDER BY ${orderBy}) AS _rn
          FROM books b
          JOIN (${relationSubquery}) rel ON rel.book_id = b.id
        )
        WHERE _rn <= ?
      `;
      const rows = db.prepare(sql).all(...group.relationIds, group.limit) as Array<
        BookRow & { _relation_id: number }
      >;
      for (const row of rows) {
        const mapKey = `${row._relation_id}|${group.limit}|${group.field}|${group.order}`;
        const list = results.get(mapKey) ?? [];
        list.push(row);
        results.set(mapKey, list);
      }
      void groupKey;
    }

    return keys.map((key) => results.get(key) ?? []);
  });
}

export interface Loaders {
  bookById: DataLoader<string, BookRow | null>;
  authorsByBookId: DataLoader<number, AuthorRow[]>;
  categoriesByBookId: DataLoader<number, CategoryRow[]>;
  publisherById: DataLoader<number, PublisherRow | null>;
  reviewsByBookId: DataLoader<string, ReviewRow[]>;
  ratingBreakdownByBookId: DataLoader<number, RatingBreakdown>;
  recommendationsByBookId: DataLoader<string, BookRow[]>;
  booksByAuthorId: DataLoader<string, BookRow[]>;
  booksByCategoryId: DataLoader<string, BookRow[]>;
  booksByPublisherId: DataLoader<string, BookRow[]>;
  authorBookCount: DataLoader<number, number>;
  categoryBookCount: DataLoader<number, number>;
  publisherBookCount: DataLoader<number, number>;
}

export function createLoaders(db: Database.Database): Loaders {
  const bookById = new DataLoader<string, BookRow | null>(async (ids) => {
    const numericIds = ids
      .map((id) => Number(id))
      .filter((id) => Number.isInteger(id) && id > 0);
    const map = new Map<string, BookRow>();
    if (numericIds.length > 0) {
      const rows = db
        .prepare(`SELECT * FROM books WHERE id IN (${placeholders(numericIds.length)})`)
        .all(...numericIds) as BookRow[];
      for (const row of rows) map.set(String(row.id), row);
    }
    return ids.map((id) => map.get(String(id)) ?? null);
  });

  const authorsByBookId = new DataLoader<number, AuthorRow[]>(async (bookIds) => {
    const ids = [...new Set(bookIds.map(Number).filter(Number.isInteger))];
    const grouped = new Map<number, AuthorRow[]>();
    if (ids.length > 0) {
      const rows = db
        .prepare(
          `SELECT ba.book_id, a.id, a.name
           FROM book_authors ba
           JOIN authors a ON a.id = ba.author_id
           WHERE ba.book_id IN (${placeholders(ids.length)})
           ORDER BY ba.book_id ASC, ba.position ASC, a.name ASC`,
        )
        .all(...ids) as Array<AuthorRow & { book_id: number }>;
      for (const row of rows) {
        const list = grouped.get(row.book_id) ?? [];
        list.push({ id: row.id, name: row.name });
        grouped.set(row.book_id, list);
      }
    }
    return bookIds.map((id) => grouped.get(Number(id)) ?? []);
  });

  const categoriesByBookId = new DataLoader<number, CategoryRow[]>(async (bookIds) => {
    const ids = [...new Set(bookIds.map(Number).filter(Number.isInteger))];
    const grouped = new Map<number, CategoryRow[]>();
    if (ids.length > 0) {
      const rows = db
        .prepare(
          `SELECT bc.book_id, c.id, c.name
           FROM book_categories bc
           JOIN categories c ON c.id = bc.category_id
           WHERE bc.book_id IN (${placeholders(ids.length)})
           ORDER BY bc.book_id ASC, c.name ASC`,
        )
        .all(...ids) as Array<CategoryRow & { book_id: number }>;
      for (const row of rows) {
        const list = grouped.get(row.book_id) ?? [];
        list.push({ id: row.id, name: row.name });
        grouped.set(row.book_id, list);
      }
    }
    return bookIds.map((id) => grouped.get(Number(id)) ?? []);
  });

  const publisherById = new DataLoader<number, PublisherRow | null>(async (ids) => {
    const numericIds = [...new Set(ids.map(Number).filter((id) => Number.isInteger(id) && id > 0))];
    const map = new Map<number, PublisherRow>();
    if (numericIds.length > 0) {
      const rows = db
        .prepare(`SELECT id, name FROM publishers WHERE id IN (${placeholders(numericIds.length)})`)
        .all(...numericIds) as PublisherRow[];
      for (const row of rows) map.set(row.id, row);
    }
    return ids.map((id) => map.get(Number(id)) ?? null);
  });

  const reviewsByBookId = new DataLoader<string, ReviewRow[]>(async (keys) => {
    const groups = new Map<number, Map<number, number>>();
    for (const key of keys) {
      const [rawId, rawLimit] = key.split('|');
      const bookId = Number(rawId);
      const limit = sanitizeLimit(Number(rawLimit), 5, 100);
      if (!Number.isInteger(bookId)) continue;
      let group = groups.get(limit);
      if (!group) {
        group = new Map();
        groups.set(limit, group);
      }
      if (!group.has(bookId)) group.set(bookId, limit);
    }

    const results = new Map<string, ReviewRow[]>();
    for (const [limit, bookMap] of groups) {
      const ids = [...bookMap.keys()];
      if (ids.length === 0) continue;
      const rows = db
        .prepare(
          `SELECT * FROM (
             SELECT r.*, ROW_NUMBER() OVER (PARTITION BY r.book_id ORDER BY r.created_at DESC, r.id DESC) AS _rn
             FROM reviews r
             WHERE r.book_id IN (${placeholders(ids.length)})
           )
           WHERE _rn <= ?
           ORDER BY book_id ASC, created_at DESC, id DESC`,
        )
        .all(...ids, limit) as ReviewRow[];
      for (const row of rows) {
        const key = `${row.book_id}|${limit}`;
        const list = results.get(key) ?? [];
        list.push(row);
        results.set(key, list);
      }
    }
    return keys.map((key) => results.get(key) ?? []);
  });

  const ratingBreakdownByBookId = new DataLoader<number, RatingBreakdown>(async (bookIds) => {
    const ids = [...new Set(bookIds.map(Number).filter(Number.isInteger))];
    const grouped = new Map<number, Array<{ rating: number; count: number }>>();
    if (ids.length > 0) {
      const rows = db
        .prepare(
          `SELECT book_id, rating, COUNT(*) AS count
           FROM reviews
           WHERE book_id IN (${placeholders(ids.length)})
           GROUP BY book_id, rating`,
        )
        .all(...ids) as Array<{ book_id: number; rating: number; count: number }>;
      for (const row of rows) {
        const list = grouped.get(row.book_id) ?? [];
        list.push({ rating: row.rating, count: row.count });
        grouped.set(row.book_id, list);
      }
    }
    return bookIds.map((id) => {
      const rows = grouped.get(Number(id)) ?? [];
      const byStars = new Map(rows.map((row) => [row.rating, row.count]));
      const count = rows.reduce((sum, row) => sum + row.count, 0);
      const weighted = rows.reduce((sum, row) => sum + row.rating * row.count, 0);
      return {
        average: count > 0 ? Math.round((weighted / count) * 100) / 100 : 0,
        count,
        distribution: [5, 4, 3, 2, 1].map((stars) => ({ stars, count: byStars.get(stars) ?? 0 })),
      };
    });
  });

  const recommendationsByBookId = new DataLoader<string, BookRow[]>(async (keys) => {
    const stmt = db.prepare(`
      SELECT b.*, COUNT(DISTINCT bc.category_id) AS _shared
      FROM books b
      JOIN book_categories bc ON bc.book_id = b.id
      WHERE bc.category_id IN (
        SELECT category_id FROM book_categories WHERE book_id = ?
      )
      AND b.id <> ?
      GROUP BY b.id
      ORDER BY _shared DESC, b.popularity DESC, b.id ASC
      LIMIT ?
    `);
    const results = new Map<string, BookRow[]>();
    for (const key of keys) {
      const [rawId, rawLimit] = key.split('|');
      const bookId = Number(rawId);
      const limit = sanitizeLimit(Number(rawLimit), 5, 20);
      if (!Number.isInteger(bookId)) continue;
      results.set(key, stmt.all(bookId, bookId, limit) as BookRow[]);
    }
    return keys.map((key) => results.get(key) ?? []);
  });

  const booksByAuthorId = createBooksByRelationLoader(db, 'book_authors', 'author_id');
  const booksByCategoryId = createBooksByRelationLoader(db, 'book_categories', 'category_id');
  const booksByPublisherId = createBooksByRelationLoader(db, 'books', 'publisher_id');

  function createCountLoader(
    table: string,
    column: string,
  ): DataLoader<number, number> {
    return new DataLoader<number, number>(async (ids) => {
      const unique = [...new Set(ids.map(Number).filter((id) => Number.isInteger(id) && id > 0))];
      const map = new Map<number, number>();
      if (unique.length > 0) {
        const rows = db
          .prepare(
            `SELECT ${column} AS id, COUNT(*) AS count
             FROM ${table}
             WHERE ${column} IN (${placeholders(unique.length)})
             GROUP BY ${column}`,
          )
          .all(...unique) as Array<{ id: number; count: number }>;
        for (const row of rows) map.set(row.id, row.count);
      }
      return ids.map((id) => map.get(Number(id)) ?? 0);
    });
  }

  const authorBookCount = createCountLoader('book_authors', 'author_id');
  const categoryBookCount = createCountLoader('book_categories', 'category_id');
  const publisherBookCount = createCountLoader('books', 'publisher_id');

  return {
    bookById,
    authorsByBookId,
    categoriesByBookId,
    publisherById,
    reviewsByBookId,
    ratingBreakdownByBookId,
    recommendationsByBookId,
    booksByAuthorId,
    booksByCategoryId,
    booksByPublisherId,
    authorBookCount,
    categoryBookCount,
    publisherBookCount,
  };
}
