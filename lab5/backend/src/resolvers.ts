import { GraphQLError } from 'graphql';
import type { GraphQLContext } from './context';
import { normalizeSort } from './queryHelpers';
import { runtime } from './runtime';
import {
  getAuthors,
  getBooks,
  getCategories,
  getFacets,
  getPublishers,
  getReviews,
  getStats,
  queryCache,
} from './services';
import type {
  AuthorRow,
  BookRow,
  CategoryRow,
  PublisherRow,
  ReviewRow,
} from './types';

function clamp(value: number | null | undefined, min: number, max: number, fallback: number): number {
  const num = Math.trunc(Number(value ?? fallback));
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

function inputError(message: string, code = 'BAD_USER_INPUT'): GraphQLError {
  return new GraphQLError(message, { extensions: { code, http: { status: code === 'NOT_FOUND' ? 404 : 400 } } });
}

export const resolvers = {
  Query: {
    books: (_parent: unknown, args: any, ctx: GraphQLContext) => getBooks(ctx.db, args),
    book: (_parent: unknown, args: { id: string }, ctx: GraphQLContext) =>
      ctx.loaders.bookById.load(String(args.id)),
    authors: (_parent: unknown, args: any, ctx: GraphQLContext) => getAuthors(ctx.db, args),
    categories: (_parent: unknown, args: any, ctx: GraphQLContext) => getCategories(ctx.db, args),
    publishers: (_parent: unknown, args: any, ctx: GraphQLContext) => getPublishers(ctx.db, args),
    facets: (_parent: unknown, args: any, ctx: GraphQLContext) => getFacets(ctx.db, args.filter),
    stats: (_parent: unknown, _args: unknown, ctx: GraphQLContext) => getStats(ctx.db),
    reviews: (_parent: unknown, args: any, ctx: GraphQLContext) => getReviews(ctx.db, args),
    systemStatus: (_parent: unknown, _args: unknown, ctx: GraphQLContext) => {
      const cache = queryCache.stats();
      return {
        uptimeSeconds: Math.round((Date.now() - runtime.startedAt) / 100) / 10,
        activeOperations: Math.max(0, runtime.activeOperations - 1),
        totalRequests: runtime.totalRequests,
        totalErrors: runtime.totalErrors,
        memoryMb: Math.round((process.memoryUsage().rss / (1024 * 1024)) * 10) / 10,
        nodeVersion: process.version,
        cacheHitRate: Math.round(cache.hitRate * 1000) / 1000,
        cacheEntries: cache.entries,
        databaseBooks: getStats(ctx.db).totalBooks,
      };
    },
  },

  Mutation: {
    addReview: async (_parent: unknown, args: any, ctx: GraphQLContext) => {
      const input = args.input || {};
      const bookId = Number(input.bookId);
      if (!Number.isInteger(bookId) || bookId <= 0) {
        throw inputError('Некорректный идентификатор книги');
      }
      const book = await ctx.loaders.bookById.load(String(bookId));
      if (!book) {
        throw inputError('Книга не найдена', 'NOT_FOUND');
      }
      const author = String(input.author ?? '').trim();
      if (!author || author.length > 100) {
        throw inputError('Имя автора отзыва должно быть от 1 до 100 символов');
      }
      const rating = Number(input.rating);
      if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
        throw inputError('Оценка должна быть целым числом от 1 до 5');
      }
      const text = String(input.text ?? '').trim();
      if (!text || text.length > 2000) {
        throw inputError('Текст отзыва должен быть от 1 до 2000 символов');
      }
      const createdAt = new Date().toISOString();
      const info = ctx.db
        .prepare('INSERT INTO reviews (book_id, author, rating, text, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(bookId, author, rating, text, createdAt);
      const review: ReviewRow = {
        id: Number(info.lastInsertRowid),
        book_id: bookId,
        author,
        rating,
        text,
        created_at: createdAt,
      };
      ctx.pubsub.publish('REVIEW_ADDED', { reviewAdded: review });
      queryCache.delete('stats');
      return review;
    },
    deleteReview: (_parent: unknown, args: { id: string }, ctx: GraphQLContext) => {
      const id = Number(args.id);
      if (!Number.isInteger(id) || id <= 0) return false;
      const info = ctx.db.prepare('DELETE FROM reviews WHERE id = ?').run(id);
      queryCache.delete('stats');
      return info.changes > 0;
    },
  },

  Subscription: {
    reviewAdded: {
      subscribe: async function* (
        _parent: unknown,
        args: { bookId?: string | null },
        ctx: GraphQLContext,
      ) {
        const iterator = ctx.pubsub.subscribe<{ reviewAdded: ReviewRow }>('REVIEW_ADDED');
        for await (const payload of iterator) {
          if (!args.bookId || String(payload.reviewAdded.book_id) === String(args.bookId)) {
            yield payload;
          }
        }
      },
      resolve: (payload: { reviewAdded: ReviewRow }) => payload.reviewAdded,
    },
  },

  Book: {
    source: (book: BookRow) => book.source.toUpperCase(),
    sourceId: (book: BookRow) => book.source_id,
    publishedYear: (book: BookRow) => book.published_year,
    pageCount: (book: BookRow) => book.page_count,
    ratingsCount: (book: BookRow) => book.ratings_count,
    coverUrl: (book: BookRow) => book.cover_url,
    sourceUrl: (book: BookRow) => book.source_url,
    createdAt: (book: BookRow) => book.created_at,
    updatedAt: (book: BookRow) => book.updated_at,
    publisher: (book: BookRow, _args: unknown, ctx: GraphQLContext) =>
      book.publisher_id
        ? ctx.loaders.publisherById.load(book.publisher_id)
        : Promise.resolve(null),
    authors: async (book: BookRow, args: { limit?: number | null }, ctx: GraphQLContext) => {
      const limit = clamp(args.limit, 1, 50, 20);
      const list = await ctx.loaders.authorsByBookId.load(book.id);
      return list.slice(0, limit);
    },
    categories: async (book: BookRow, args: { limit?: number | null }, ctx: GraphQLContext) => {
      const limit = clamp(args.limit, 1, 50, 20);
      const list = await ctx.loaders.categoriesByBookId.load(book.id);
      return list.slice(0, limit);
    },
    reviews: (book: BookRow, args: { limit?: number | null }, ctx: GraphQLContext) => {
      const limit = clamp(args.limit, 1, 100, 5);
      return ctx.loaders.reviewsByBookId.load(`${book.id}|${limit}`);
    },
    ratingBreakdown: (book: BookRow, _args: unknown, ctx: GraphQLContext) =>
      ctx.loaders.ratingBreakdownByBookId.load(book.id),
    recommendations: (book: BookRow, args: { limit?: number | null }, ctx: GraphQLContext) => {
      const limit = clamp(args.limit, 1, 20, 5);
      return ctx.loaders.recommendationsByBookId.load(`${book.id}|${limit}`);
    },
  },

  Author: {
    books: (author: AuthorRow, args: any, ctx: GraphQLContext) => {
      const { field, order } = normalizeSort(args.sort);
      const limit = clamp(args.limit, 1, 20, 5);
      return ctx.loaders.booksByAuthorId.load(`${author.id}|${limit}|${field}|${order}`);
    },
    bookCount: (author: AuthorRow, _args: unknown, ctx: GraphQLContext) =>
      ctx.loaders.authorBookCount.load(author.id),
  },

  Category: {
    books: (category: CategoryRow, args: any, ctx: GraphQLContext) => {
      const { field, order } = normalizeSort(args.sort);
      const limit = clamp(args.limit, 1, 20, 5);
      return ctx.loaders.booksByCategoryId.load(`${category.id}|${limit}|${field}|${order}`);
    },
    bookCount: (category: CategoryRow, _args: unknown, ctx: GraphQLContext) =>
      ctx.loaders.categoryBookCount.load(category.id),
  },

  Publisher: {
    books: (publisher: PublisherRow, args: any, ctx: GraphQLContext) => {
      const { field, order } = normalizeSort(args.sort);
      const limit = clamp(args.limit, 1, 20, 5);
      return ctx.loaders.booksByPublisherId.load(`${publisher.id}|${limit}|${field}|${order}`);
    },
    bookCount: (publisher: PublisherRow, _args: unknown, ctx: GraphQLContext) =>
      ctx.loaders.publisherBookCount.load(publisher.id),
  },

  Review: {
    bookId: (review: ReviewRow) => review.book_id,
    createdAt: (review: ReviewRow) => review.created_at,
    book: (review: ReviewRow, _args: unknown, ctx: GraphQLContext) =>
      ctx.loaders.bookById.load(String(review.book_id)),
  },
};
