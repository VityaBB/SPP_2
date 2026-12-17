import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@apollo/client';
import { BOOKS_QUERY, FACETS_QUERY } from '../graphql';
import {
  formatNumber,
  formatRating,
  getErrorMessage,
  languageLabel,
  sourceLabel,
} from '../format';
import type { BooksData, FacetsData } from '../types';
import { BookDetail } from './BookDetail';
import { Cover } from './Cover';

interface CatalogTabProps {
  onStatsChanged?: () => void;
}

interface FilterState {
  search: string;
  source: string;
  language: string;
  category: string;
  yearFrom: string;
  yearTo: string;
  minRating: string;
  hasCover: boolean;
}

const INITIAL_FILTER: FilterState = {
  search: '',
  source: '',
  language: '',
  category: '',
  yearFrom: '',
  yearTo: '',
  minRating: '',
  hasCover: false,
};

const SORT_OPTIONS = [
  { value: 'RELEVANCE:DESC', label: 'По релевантности / популярности' },
  { value: 'POPULARITY:DESC', label: 'Сначала популярные' },
  { value: 'RATING:DESC', label: 'По рейтингу (высокий → низкий)' },
  { value: 'YEAR:DESC', label: 'По году (новые → старые)' },
  { value: 'YEAR:ASC', label: 'По году (старые → новые)' },
  { value: 'TITLE:ASC', label: 'По названию (А → Я)' },
  { value: 'TITLE:DESC', label: 'По названию (Я → А)' },
  { value: 'PAGES:DESC', label: 'По количеству страниц' },
];

function getPageNumbers(current: number, total: number): Array<number | 'ellipsis'> {
  if (total <= 7) return Array.from({ length: total }, (_, index) => index + 1);
  const pages = new Set<number>([1, total, current - 1, current, current + 1]);
  if (current <= 4) [2, 3, 4, 5].forEach((page) => pages.add(page));
  if (current >= total - 3) [total - 4, total - 3, total - 2, total - 1].forEach((page) => pages.add(page));
  const sorted = [...pages].filter((page) => page >= 1 && page <= total).sort((a, b) => a - b);
  const result: Array<number | 'ellipsis'> = [];
  sorted.forEach((page, index) => {
    if (index > 0 && page - sorted[index - 1] > 1) result.push('ellipsis');
    result.push(page);
  });
  return result;
}

export function CatalogTab({ onStatsChanged }: CatalogTabProps) {
  const [filter, setFilter] = useState<FilterState>(INITIAL_FILTER);
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [sortValue, setSortValue] = useState('RELEVANCE:DESC');
  const [pageSize, setPageSize] = useState(12);
  const [page, setPage] = useState(1);
  const [selectedBookId, setSelectedBookId] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(filter.search), 350);
    return () => window.clearTimeout(timer);
  }, [filter.search]);

  const graphqlFilter = useMemo(() => {
    const result: Record<string, unknown> = {};
    if (debouncedSearch.trim()) result.search = debouncedSearch.trim();
    if (filter.source) result.source = filter.source;
    if (filter.language) result.language = filter.language;
    if (filter.category) result.category = filter.category;
    const yearFrom = Number(filter.yearFrom);
    if (filter.yearFrom.trim() && Number.isInteger(yearFrom)) result.yearFrom = yearFrom;
    const yearTo = Number(filter.yearTo);
    if (filter.yearTo.trim() && Number.isInteger(yearTo)) result.yearTo = yearTo;
    const minRating = Number(filter.minRating);
    if (filter.minRating.trim() && Number.isFinite(minRating)) result.minRating = minRating;
    if (filter.hasCover) result.hasCover = true;
    return result;
  }, [
    debouncedSearch,
    filter.source,
    filter.language,
    filter.category,
    filter.yearFrom,
    filter.yearTo,
    filter.minRating,
    filter.hasCover,
  ]);

  const sort = useMemo(() => {
    const [field, order] = sortValue.split(':');
    return { field, order };
  }, [sortValue]);

  useEffect(() => {
    setPage(1);
  }, [JSON.stringify(graphqlFilter), sortValue, pageSize]);

  const {
    data,
    previousData,
    loading,
    error,
    refetch,
  } = useQuery<BooksData>(BOOKS_QUERY, {
    variables: {
      filter: graphqlFilter,
      sort,
      pagination: { page, limit: pageSize },
    },
    notifyOnNetworkStatusChange: true,
  });

  const { data: facetsData } = useQuery<FacetsData>(FACETS_QUERY, {
    variables: { filter: graphqlFilter },
    notifyOnNetworkStatusChange: true,
  });

  const books = data?.books ?? previousData?.books;
  const facets = facetsData?.facets;

  useEffect(() => {
    if (books && books.totalPages > 0 && page > books.totalPages) {
      setPage(books.totalPages);
    }
  }, [books, page]);

  const updateFilter = <K extends keyof FilterState>(key: K, value: FilterState[K]) => {
    setFilter((current) => ({ ...current, [key]: value }));
  };

  const resetFilters = () => {
    setFilter(INITIAL_FILTER);
    setDebouncedSearch('');
    setSortValue('RELEVANCE:DESC');
    setPage(1);
  };

  const hasActiveFilters =
    Boolean(filter.search.trim()) ||
    Boolean(filter.source) ||
    Boolean(filter.language) ||
    Boolean(filter.category) ||
    Boolean(filter.yearFrom) ||
    Boolean(filter.yearTo) ||
    Boolean(filter.minRating) ||
    filter.hasCover;

  const pageNumbers = books ? getPageNumbers(books.page, books.totalPages) : [];

  return (
    <div className="catalog-layout">
      <aside className="filter-panel">
        <div className="filter-panel-head">
          <h2>Фильтры</h2>
          {hasActiveFilters && (
            <button type="button" className="link-btn" onClick={resetFilters}>
              Сбросить
            </button>
          )}
        </div>

        <label className="field">
          <span>Поиск (FTS5: название, автор, описание, категории)</span>
          <input
            type="search"
            placeholder="Например: pride prejudice"
            value={filter.search}
            onChange={(event) => updateFilter('search', event.target.value)}
          />
        </label>

        <label className="field">
          <span>Источник</span>
          <select value={filter.source} onChange={(event) => updateFilter('source', event.target.value)}>
            <option value="">Все источники</option>
            {(facets?.sources || []).map((item) => (
              <option key={item.value} value={item.value}>
                {sourceLabel(item.value)} ({formatNumber(item.count)})
              </option>
            ))}
          </select>
        </label>

        <label className="field">
          <span>Язык</span>
          <select
            value={filter.language}
            onChange={(event) => updateFilter('language', event.target.value)}
          >
            <option value="">Все языки</option>
            {(facets?.languages || []).map((item) => (
              <option key={item.value} value={item.value}>
                {languageLabel(item.value)} ({formatNumber(item.count)})
              </option>
            ))}
          </select>
        </label>

        <label className="field">
          <span>Категория</span>
          <select
            value={filter.category}
            onChange={(event) => updateFilter('category', event.target.value)}
          >
            <option value="">Все категории</option>
            {(facets?.categories || []).map((item) => (
              <option key={item.value} value={item.value}>
                {item.value} ({formatNumber(item.count)})
              </option>
            ))}
          </select>
        </label>

        <div className="field-row">
          <label className="field">
            <span>Год от</span>
            <input
              type="number"
              placeholder={facets?.yearRange.min ? String(facets.yearRange.min) : '1000'}
              value={filter.yearFrom}
              onChange={(event) => updateFilter('yearFrom', event.target.value)}
            />
          </label>
          <label className="field">
            <span>Год до</span>
            <input
              type="number"
              placeholder={facets?.yearRange.max ? String(facets.yearRange.max) : '2026'}
              value={filter.yearTo}
              onChange={(event) => updateFilter('yearTo', event.target.value)}
            />
          </label>
        </div>

        <label className="field">
          <span>Минимальный рейтинг источника</span>
          <select
            value={filter.minRating}
            onChange={(event) => updateFilter('minRating', event.target.value)}
          >
            <option value="">Любой</option>
            <option value="3">3.0 и выше</option>
            <option value="3.5">3.5 и выше</option>
            <option value="4">4.0 и выше</option>
            <option value="4.5">4.5 и выше</option>
          </select>
        </label>

        <label className="checkbox-field">
          <input
            type="checkbox"
            checked={filter.hasCover}
            onChange={(event) => updateFilter('hasCover', event.target.checked)}
          />
          <span>Только с обложкой</span>
        </label>

        <div className="filter-note">
          <strong>GraphQL-фильтрация</strong>
          <p>
            Все параметры уходят в запрос <code>books(filter, sort, pagination)</code> и
            транслируются в индексированный SQL с FTS5.
          </p>
        </div>
      </aside>

      <section className="catalog-main">
        <div className="toolbar">
          <div className="toolbar-info">
            {books ? (
              <>
                Найдено <strong>{formatNumber(books.total)}</strong> книг
                {loading && <span className="loading-inline"> · загрузка…</span>}
              </>
            ) : (
              <span>Загрузка каталога…</span>
            )}
          </div>
          <div className="toolbar-controls">
            <label className="inline-field">
              <span>Сортировка</span>
              <select value={sortValue} onChange={(event) => setSortValue(event.target.value)}>
                {SORT_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="inline-field">
              <span>На странице</span>
              <select
                value={pageSize}
                onChange={(event) => setPageSize(Number(event.target.value))}
              >
                <option value={12}>12</option>
                <option value={24}>24</option>
                <option value={48}>48</option>
              </select>
            </label>
          </div>
        </div>

        {error && !books && (
          <div className="state-box error-box">
            <p>Ошибка загрузки: {getErrorMessage(error)}</p>
            <button type="button" className="btn btn-secondary" onClick={() => void refetch()}>
              Повторить
            </button>
          </div>
        )}

        {!books && !error && (
          <div className="book-grid">
            {Array.from({ length: 6 }).map((_, index) => (
              <div className="book-card skeleton-card" key={index}>
                <div className="skeleton skeleton-cover" />
                <div className="book-info">
                  <div className="skeleton skeleton-line short" />
                  <div className="skeleton skeleton-line" />
                  <div className="skeleton skeleton-line medium" />
                </div>
              </div>
            ))}
          </div>
        )}

        {books && books.items.length === 0 && (
          <div className="state-box">
            <p>По заданным фильтрам ничего не найдено.</p>
            {hasActiveFilters && (
              <button type="button" className="btn btn-secondary" onClick={resetFilters}>
                Сбросить фильтры
              </button>
            )}
          </div>
        )}

        {books && books.items.length > 0 && (
          <>
            <div className={`book-grid ${loading ? 'is-refreshing' : ''}`}>
              {books.items.map((book) => (
                <button
                  type="button"
                  className="book-card"
                  key={book.id}
                  onClick={() => setSelectedBookId(book.id)}
                >
                  <Cover url={book.coverUrl} title={book.title} className="card-cover" />
                  <div className="book-info">
                    <div className="book-topline">
                      <span className={`source-badge source-${book.source.toLowerCase()}`}>
                        {sourceLabel(book.source)}
                      </span>
                      <span className="lang-code">{book.language}</span>
                    </div>
                    <h3 className="book-title">{book.title}</h3>
                    <p className="book-authors">
                      {book.authors.length > 0
                        ? book.authors.map((author) => author.name).join(', ')
                        : 'Автор не указан'}
                    </p>
                    <div className="book-meta">
                      <span>{book.publishedYear ?? '—'} г.</span>
                      {book.pageCount ? <span>{book.pageCount} стр.</span> : null}
                      <span className="rating-inline">
                        {book.rating ? `★ ${formatRating(book.rating)}` : '★ —'}
                        {book.ratingsCount > 0 ? ` (${formatNumber(book.ratingsCount)})` : ''}
                      </span>
                    </div>
                    {book.categories.length > 0 && (
                      <div className="chips chips-small">
                        {book.categories.map((category) => (
                          <span className="chip" key={category.id}>
                            {category.name}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </button>
              ))}
            </div>

            <div className="pagination">
              <button
                type="button"
                className="btn btn-secondary"
                disabled={!books.hasPreviousPage || loading}
                onClick={() => setPage((current) => Math.max(1, current - 1))}
              >
                ← Назад
              </button>
              <div className="page-numbers">
                {pageNumbers.map((pageNumber, index) =>
                  pageNumber === 'ellipsis' ? (
                    <span className="page-ellipsis" key={`ellipsis-${index}`}>
                      …
                    </span>
                  ) : (
                    <button
                      type="button"
                      key={pageNumber}
                      className={`page-btn ${pageNumber === books.page ? 'active' : ''}`}
                      disabled={loading}
                      onClick={() => setPage(pageNumber)}
                    >
                      {pageNumber}
                    </button>
                  ),
                )}
              </div>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={!books.hasNextPage || loading}
                onClick={() => setPage((current) => current + 1)}
              >
                Вперёд →
              </button>
            </div>
            <p className="pagination-info">
              Страница {books.page} из {books.totalPages || 1} · показано {books.items.length} из{' '}
              {formatNumber(books.total)}
            </p>
          </>
        )}
      </section>

      {selectedBookId && (
        <BookDetail
          bookId={selectedBookId}
          onClose={() => setSelectedBookId(null)}
          onSelectBook={(id) => setSelectedBookId(id)}
          onChanged={onStatsChanged}
        />
      )}
    </div>
  );
}
