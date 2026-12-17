export type SourceName = 'gutenberg' | 'openlibrary' | 'crossref';

export interface CollectedBook {
  source: SourceName;
  sourceId: string;
  title: string;
  description?: string | null;
  authors: string[];
  categories: string[];
  publisher?: string | null;
  language?: string | null;
  publishedYear?: number | null;
  pageCount?: number | null;
  rating?: number | null;
  ratingsCount?: number | null;
  popularity?: number | null;
  isbn?: string | null;
  coverUrl?: string | null;
  sourceUrl?: string | null;
}

export interface CollectorRunResult {
  source: SourceName;
  collected: number;
  inserted: number;
  updated: number;
  failedRequests: number;
}
