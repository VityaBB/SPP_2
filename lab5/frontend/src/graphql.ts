import { gql } from '@apollo/client';

export const STATS_QUERY = gql`
  query Stats {
    stats {
      totalBooks
      totalAuthors
      totalCategories
      totalPublishers
      totalReviews
      bySource {
        value
        count
      }
    }
  }
`;

export const FACETS_QUERY = gql`
  query Facets($filter: BookFilter) {
    facets(filter: $filter) {
      sources {
        value
        count
      }
      languages {
        value
        count
      }
      categories {
        value
        count
      }
      yearRange {
        min
        max
      }
    }
  }
`;

export const BOOKS_QUERY = gql`
  query Books($filter: BookFilter, $sort: BookSort, $pagination: PaginationInput) {
    books(filter: $filter, sort: $sort, pagination: $pagination) {
      total
      page
      limit
      totalPages
      hasNextPage
      hasPreviousPage
      items {
        id
        title
        source
        language
        publishedYear
        pageCount
        rating
        ratingsCount
        popularity
        coverUrl
        authors(limit: 4) {
          id
          name
        }
        categories(limit: 3) {
          id
          name
        }
        publisher {
          id
          name
        }
      }
    }
  }
`;

export const BOOK_DETAIL_QUERY = gql`
  query BookDetail($id: ID!) {
    book(id: $id) {
      id
      title
      source
      sourceId
      description
      language
      publishedYear
      pageCount
      rating
      ratingsCount
      popularity
      isbn
      coverUrl
      sourceUrl
      authors(limit: 10) {
        id
        name
        bookCount
      }
      categories(limit: 10) {
        id
        name
        bookCount
      }
      publisher {
        id
        name
        bookCount
      }
      reviews(limit: 20) {
        id
        author
        rating
        text
        createdAt
      }
      ratingBreakdown {
        average
        count
        distribution {
          stars
          count
        }
      }
      recommendations(limit: 5) {
        id
        title
        coverUrl
        rating
        publishedYear
        authors(limit: 2) {
          name
        }
      }
    }
  }
`;

export const ADD_REVIEW_MUTATION = gql`
  mutation AddReview($input: ReviewInput!) {
    addReview(input: $input) {
      id
      bookId
      author
      rating
      text
      createdAt
    }
  }
`;

export const DELETE_REVIEW_MUTATION = gql`
  mutation DeleteReview($id: ID!) {
    deleteReview(id: $id)
  }
`;

export const REVIEW_ADDED_SUBSCRIPTION = gql`
  subscription ReviewAdded($bookId: ID) {
    reviewAdded(bookId: $bookId) {
      id
      bookId
      author
      rating
      text
      createdAt
    }
  }
`;

export const SYSTEM_STATUS_QUERY = gql`
  query SystemStatus {
    systemStatus {
      uptimeSeconds
      activeOperations
      totalRequests
      totalErrors
      memoryMb
      nodeVersion
      cacheHitRate
      cacheEntries
      databaseBooks
    }
  }
`;
