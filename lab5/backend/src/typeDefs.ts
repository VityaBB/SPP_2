export const typeDefs = /* GraphQL */ `
  enum Source {
    GUTENBERG
    OPENLIBRARY
    CROSSREF
  }

  enum SortField {
    RELEVANCE
    TITLE
    YEAR
    RATING
    POPULARITY
    PAGES
  }

  enum SortOrder {
    ASC
    DESC
  }

  input BookSort {
    field: SortField = RELEVANCE
    order: SortOrder = DESC
  }

  input BookFilter {
    search: String
    source: Source
    language: String
    yearFrom: Int
    yearTo: Int
    minRating: Float
    category: String
    author: String
    publisher: String
    hasCover: Boolean
  }

  input PaginationInput {
    page: Int = 1
    limit: Int = 20
  }

  input ReviewInput {
    bookId: ID!
    author: String!
    rating: Int!
    text: String!
  }

  type RatingBucket {
    stars: Int!
    count: Int!
  }

  type RatingBreakdown {
    average: Float!
    count: Int!
    distribution: [RatingBucket!]!
  }

  type Review {
    id: ID!
    bookId: ID!
    author: String!
    rating: Int!
    text: String!
    createdAt: String!
    book: Book
  }

  type Author {
    id: ID!
    name: String!
    books(limit: Int = 5, sort: BookSort): [Book!]!
    bookCount: Int!
  }

  type Category {
    id: ID!
    name: String!
    books(limit: Int = 5, sort: BookSort): [Book!]!
    bookCount: Int!
  }

  type Publisher {
    id: ID!
    name: String!
    books(limit: Int = 5, sort: BookSort): [Book!]!
    bookCount: Int!
  }

  type Book {
    id: ID!
    source: Source!
    sourceId: String!
    title: String!
    description: String
    language: String!
    publishedYear: Int
    pageCount: Int
    rating: Float
    ratingsCount: Int!
    popularity: Int!
    isbn: String
    coverUrl: String
    sourceUrl: String
    publisher: Publisher
    authors(limit: Int = 20): [Author!]!
    categories(limit: Int = 20): [Category!]!
    reviews(limit: Int = 5): [Review!]!
    ratingBreakdown: RatingBreakdown!
    recommendations(limit: Int = 5): [Book!]!
    createdAt: String!
    updatedAt: String!
  }

  type BookConnection {
    items: [Book!]!
    total: Int!
    page: Int!
    limit: Int!
    totalPages: Int!
    hasNextPage: Boolean!
    hasPreviousPage: Boolean!
  }

  type AuthorConnection {
    items: [Author!]!
    total: Int!
    page: Int!
    limit: Int!
    totalPages: Int!
    hasNextPage: Boolean!
    hasPreviousPage: Boolean!
  }

  type FacetValue {
    value: String!
    count: Int!
  }

  type YearRange {
    min: Int
    max: Int
  }

  type Facets {
    sources: [FacetValue!]!
    languages: [FacetValue!]!
    categories: [FacetValue!]!
    yearRange: YearRange!
  }

  type CatalogStats {
    totalBooks: Int!
    totalAuthors: Int!
    totalCategories: Int!
    totalPublishers: Int!
    totalReviews: Int!
    bySource: [FacetValue!]!
  }

  type SystemStatus {
    uptimeSeconds: Float!
    activeOperations: Int!
    totalRequests: Int!
    totalErrors: Int!
    memoryMb: Float!
    nodeVersion: String!
    cacheHitRate: Float!
    cacheEntries: Int!
    databaseBooks: Int!
  }

  type Query {
    books(filter: BookFilter, sort: BookSort, pagination: PaginationInput): BookConnection!
    book(id: ID!): Book
    authors(search: String, pagination: PaginationInput): AuthorConnection!
    categories(search: String, limit: Int = 100): [Category!]!
    publishers(search: String, limit: Int = 50): [Publisher!]!
    facets(filter: BookFilter): Facets!
    stats: CatalogStats!
    reviews(bookId: ID, limit: Int = 20): [Review!]!
    systemStatus: SystemStatus!
  }

  type Mutation {
    addReview(input: ReviewInput!): Review!
    deleteReview(id: ID!): Boolean!
  }

  type Subscription {
    reviewAdded(bookId: ID): Review!
  }
`;
