export interface BookRow {
  id: number;
  source: string;
  source_id: string;
  title: string;
  description: string | null;
  language: string;
  published_year: number | null;
  page_count: number | null;
  rating: number | null;
  ratings_count: number;
  popularity: number;
  isbn: string | null;
  cover_url: string | null;
  source_url: string | null;
  publisher_id: number | null;
  created_at: string;
  updated_at: string;
}

export interface AuthorRow {
  id: number;
  name: string;
}

export interface CategoryRow {
  id: number;
  name: string;
}

export interface PublisherRow {
  id: number;
  name: string;
}

export interface ReviewRow {
  id: number;
  book_id: number;
  author: string;
  rating: number;
  text: string;
  created_at: string;
}

export interface BookFilterInput {
  search?: string | null;
  source?: string | null;
  language?: string | null;
  yearFrom?: number | null;
  yearTo?: number | null;
  minRating?: number | null;
  category?: string | null;
  author?: string | null;
  publisher?: string | null;
  hasCover?: boolean | null;
}

export interface BookSortInput {
  field?: string | null;
  order?: string | null;
}

export interface PaginationInput {
  page?: number | null;
  limit?: number | null;
}

export interface RatingBreakdown {
  average: number;
  count: number;
  distribution: Array<{ stars: number; count: number }>;
}
