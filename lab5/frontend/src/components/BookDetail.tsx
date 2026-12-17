import { FormEvent, useEffect, useState } from 'react';
import { useMutation, useQuery, useSubscription } from '@apollo/client';
import {
  ADD_REVIEW_MUTATION,
  BOOK_DETAIL_QUERY,
  DELETE_REVIEW_MUTATION,
  REVIEW_ADDED_SUBSCRIPTION,
} from '../graphql';
import {
  formatDate,
  formatNumber,
  formatRating,
  getErrorMessage,
  languageLabel,
  sourceLabel,
} from '../format';
import type { BookDetailData } from '../types';
import { Cover } from './Cover';

interface BookDetailProps {
  bookId: string;
  onClose: () => void;
  onSelectBook: (id: string) => void;
  onChanged?: () => void;
}

export function BookDetail({ bookId, onClose, onSelectBook, onChanged }: BookDetailProps) {
  const { data, loading, error, refetch, previousData } = useQuery<BookDetailData>(BOOK_DETAIL_QUERY, {
    variables: { id: bookId },
    notifyOnNetworkStatusChange: true,
  });
  const [addReview, { loading: addingReview, error: addReviewError }] = useMutation(
    ADD_REVIEW_MUTATION,
  );
  const [deleteReview, { loading: deletingReview }] = useMutation(DELETE_REVIEW_MUTATION);

  const [reviewAuthor, setReviewAuthor] = useState('');
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewText, setReviewText] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [subscriptionError, setSubscriptionError] = useState<string | null>(null);

  useSubscription(REVIEW_ADDED_SUBSCRIPTION, {
    variables: { bookId },
    onData: () => {
      void refetch();
      onChanged?.();
    },
    onError: (subError) => {
      setSubscriptionError(getErrorMessage(subError));
    },
  });

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = '';
    };
  }, [onClose]);

  const book = data?.book ?? previousData?.book;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    if (!reviewAuthor.trim()) {
      setFormError('Укажите имя автора отзыва');
      return;
    }
    if (!reviewText.trim()) {
      setFormError('Введите текст отзыва');
      return;
    }
    try {
      await addReview({
        variables: {
          input: {
            bookId,
            author: reviewAuthor.trim(),
            rating: reviewRating,
            text: reviewText.trim(),
          },
        },
      });
      setReviewText('');
      await refetch();
      onChanged?.();
    } catch (submitError) {
      setFormError(getErrorMessage(submitError));
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteReview({ variables: { id } });
      await refetch();
      onChanged?.();
    } catch (deleteError) {
      setFormError(getErrorMessage(deleteError));
    }
  };

  return (
    <div
      className="modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={book?.title || 'Информация о книге'}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal-panel">
        <button type="button" className="modal-close" onClick={onClose} aria-label="Закрыть">
          ×
        </button>

        {!book && loading && <div className="state-box">Загрузка книги…</div>}
        {!book && error && (
          <div className="state-box error-box">
            <p>Не удалось загрузить книгу: {getErrorMessage(error)}</p>
            <button type="button" className="btn btn-secondary" onClick={() => void refetch()}>
              Повторить
            </button>
          </div>
        )}

        {book && (
          <div className="detail-content">
            <div className="detail-header">
              <Cover url={book.coverUrl} title={book.title} className="detail-cover" />
              <div className="detail-headline">
                <div className="book-topline">
                  <span className={`source-badge source-${book.source.toLowerCase()}`}>
                    {sourceLabel(book.source)}
                  </span>
                  <span className="lang-pill">{languageLabel(book.language)}</span>
                  {loading && <span className="loading-inline">обновление…</span>}
                </div>
                <h2>{book.title}</h2>
                <p className="detail-authors">
                  {book.authors.length > 0
                    ? book.authors.map((author) => author.name).join(', ')
                    : 'Автор не указан'}
                </p>
                <div className="detail-stats">
                  <span>
                    <strong>{book.publishedYear ?? '—'}</strong> год
                  </span>
                  <span>
                    <strong>{book.pageCount ?? '—'}</strong> стр.
                  </span>
                  <span>
                    <strong>{formatRating(book.rating)}</strong> рейтинг источника
                  </span>
                  <span>
                    <strong>{formatNumber(book.popularity)}</strong> популярность
                  </span>
                </div>
                {book.sourceUrl && (
                  <a
                    className="source-link"
                    href={book.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Открыть первоисточник ↗
                  </a>
                )}
              </div>
            </div>

            {book.description && <p className="detail-description">{book.description}</p>}

            <div className="detail-grid">
              <div className="detail-block">
                <h4>Издательство</h4>
                <p>
                  {book.publisher ? (
                    <>
                      {book.publisher.name}{' '}
                      <span className="muted">({book.publisher.bookCount} книг)</span>
                    </>
                  ) : (
                    '—'
                  )}
                </p>
              </div>
              <div className="detail-block">
                <h4>ISBN</h4>
                <p>{book.isbn || '—'}</p>
              </div>
              <div className="detail-block">
                <h4>Язык</h4>
                <p>{languageLabel(book.language)}</p>
              </div>
              <div className="detail-block">
                <h4>ID источника</h4>
                <p className="mono">{book.sourceId}</p>
              </div>
            </div>

            {book.categories.length > 0 && (
              <div className="detail-section">
                <h4>Категории</h4>
                <div className="chips">
                  {book.categories.map((category) => (
                    <span key={category.id} className="chip" title={`${category.bookCount} книг`}>
                      {category.name}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div className="detail-section">
              <div className="section-title-row">
                <h4>Отзывы</h4>
                <span className="muted">
                  локальный рейтинг: {formatRating(book.ratingBreakdown.average)} ·{' '}
                  {book.ratingBreakdown.count} отзыв(ов)
                </span>
              </div>

              <div className="rating-breakdown">
                {book.ratingBreakdown.distribution.map((bucket) => {
                  const total = Math.max(1, book.ratingBreakdown.count);
                  return (
                    <div className="rating-row" key={bucket.stars}>
                      <span className="rating-stars">{bucket.stars} ★</span>
                      <div className="rating-bar">
                        <div
                          className="rating-bar-fill"
                          style={{ width: `${(bucket.count / total) * 100}%` }}
                        />
                      </div>
                      <span className="rating-count">{bucket.count}</span>
                    </div>
                  );
                })}
              </div>

              {subscriptionError && (
                <p className="hint warning">
                  WebSocket-подписка недоступна: {subscriptionError}. Обновите страницу или
                  проверьте backend.
                </p>
              )}

              <form className="review-form" onSubmit={handleSubmit}>
                <div className="review-form-row">
                  <input
                    type="text"
                    placeholder="Ваше имя"
                    value={reviewAuthor}
                    maxLength={100}
                    onChange={(event) => setReviewAuthor(event.target.value)}
                  />
                  <div className="star-picker" aria-label="Оценка">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        type="button"
                        key={star}
                        className={`star-btn ${star <= reviewRating ? 'active' : ''}`}
                        onClick={() => setReviewRating(star)}
                        aria-label={`Оценка ${star}`}
                      >
                        ★
                      </button>
                    ))}
                  </div>
                </div>
                <textarea
                  placeholder="Текст отзыва"
                  value={reviewText}
                  maxLength={2000}
                  rows={3}
                  onChange={(event) => setReviewText(event.target.value)}
                />
                {(formError || addReviewError) && (
                  <p className="form-error">
                    {formError || getErrorMessage(addReviewError)}
                  </p>
                )}
                <div className="review-form-actions">
                  <button type="submit" className="btn btn-primary" disabled={addingReview}>
                    {addingReview ? 'Отправка…' : 'Добавить отзыв'}
                  </button>
                  <span className="muted tiny">
                    Mutation addReview → Subscription reviewAdded
                  </span>
                </div>
              </form>

              <div className="reviews-list">
                {book.reviews.length === 0 && (
                  <p className="muted">Пока нет отзывов. Станьте первым!</p>
                )}
                {book.reviews.map((review) => (
                  <article className="review-card" key={review.id}>
                    <div className="review-head">
                      <strong>{review.author}</strong>
                      <span className="review-stars">{'★'.repeat(review.rating)}{'☆'.repeat(5 - review.rating)}</span>
                      <span className="muted tiny">{formatDate(review.createdAt)}</span>
                      <button
                        type="button"
                        className="link-danger"
                        disabled={deletingReview}
                        onClick={() => void handleDelete(review.id)}
                        title="Удалить отзыв"
                      >
                        удалить
                      </button>
                    </div>
                    <p>{review.text}</p>
                  </article>
                ))}
              </div>
            </div>

            {book.recommendations.length > 0 && (
              <div className="detail-section">
                <h4>Похожие книги</h4>
                <div className="recommendations">
                  {book.recommendations.map((rec) => (
                    <button
                      type="button"
                      className="recommendation-card"
                      key={rec.id}
                      onClick={() => onSelectBook(rec.id)}
                    >
                      <Cover url={rec.coverUrl} title={rec.title} className="rec-cover" />
                      <span className="rec-title">{rec.title}</span>
                      <span className="muted tiny">
                        {rec.publishedYear ?? '—'} · ★ {formatRating(rec.rating)}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
