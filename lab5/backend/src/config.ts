import path from 'node:path';

const BACKEND_ROOT = path.resolve(__dirname, '..');

const commonTarget = Number(process.env.TARGET_PER_SOURCE || 0);

export const config = {
  port: Number(process.env.PORT || 4000),
  dbPath: process.env.DB_PATH || path.join(BACKEND_ROOT, 'data', 'catalog.db'),
  cacheTtlMs: Number(process.env.CACHE_TTL_MS || 30_000),
  rateLimitPerMinute: Number(process.env.RATE_LIMIT_PER_MINUTE || 120),
  maxConcurrentOperations: Number(process.env.MAX_CONCURRENT_OPERATIONS || 25),
  maxQueryDepth: Number(process.env.MAX_QUERY_DEPTH || 8),
  maxQueryComplexity: Number(process.env.MAX_QUERY_COMPLEXITY || 250),
  collectTargetPerSource: commonTarget || 4000,
  collectTargetGutenberg: Number(process.env.TARGET_GUTENBERG || commonTarget || 3000),
  collectTargetOpenLibrary: Number(process.env.TARGET_OPENLIBRARY || commonTarget || 4000),
  collectTargetCrossref: Number(process.env.TARGET_CROSSREF || commonTarget || 4000),
  collectTargetOpenLibraryRussian: Number(process.env.TARGET_OL_RUSSIAN || 1700),
  collectTargetCrossrefRussian: Number(process.env.TARGET_CROSSREF_RUSSIAN || 800),
};
