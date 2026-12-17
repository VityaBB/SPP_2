export interface FacetValue {
  value: string;
  count: number;
}

export interface CatalogStats {
  totalBooks: number;
  totalAuthors: number;
  totalCategories: number;
  totalPublishers: number;
  totalReviews: number;
  bySource: FacetValue[];
}

export interface StatsData {
  stats: CatalogStats;
}

export interface FacetsData {
  facets: {
    sources: FacetValue[];
    languages: FacetValue[];
    categories: FacetValue[];
    yearRange: {
      min: number | null;
      max: number | null;
    };
  };
}

export interface BookSummary {
  id: string;
  title: string;
  source: string;
  language: string;
  publishedYear: number | null;
  pageCount: number | null;
  rating: number | null;
  ratingsCount: number;
  popularity: number;
  coverUrl: string | null;
  authors: Array<{ id: string; name: string }>;
  categories: Array<{ id: string; name: string }>;
  publisher: { id: string; name: string } | null;
}

export interface BooksData {
  books: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
    hasNextPage: boolean;
    hasPreviousPage: boolean;
    items: BookSummary[];
  };
}

export interface ReviewItem {
  id: string;
  author: string;
  rating: number;
  text: string;
  createdAt: string;
}

export interface RatingBreakdownData {
  average: number;
  count: number;
  distribution: Array<{ stars: number; count: number }>;
}

export interface Recommendation {
  id: string;
  title: string;
  coverUrl: string | null;
  rating: number | null;
  publishedYear: number | null;
  authors: Array<{ name: string }>;
}

export interface BookDetailData {
  book: {
    id: string;
    title: string;
    source: string;
    sourceId: string;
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
    authors: Array<{ id: string; name: string; bookCount: number }>;
    categories: Array<{ id: string; name: string; bookCount: number }>;
    publisher: { id: string; name: string; bookCount: number } | null;
    reviews: ReviewItem[];
    ratingBreakdown: RatingBreakdownData;
    recommendations: Recommendation[];
  } | null;
}

export interface SystemStatusData {
  systemStatus: {
    uptimeSeconds: number;
    activeOperations: number;
    totalRequests: number;
    totalErrors: number;
    memoryMb: number;
    nodeVersion: string;
    cacheHitRate: number;
    cacheEntries: number;
    databaseBooks: number;
  };
}
