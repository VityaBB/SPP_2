# Лабораторная работа №5 — BookVerse

Клиент-серверный агрегатор книг. Взаимодействие frontend и backend — **только через GraphQL**.

## Стек

- **Backend:** Node.js 22, TypeScript, Express, Apollo Server 4, graphql-ws, better-sqlite3 (SQLite + FTS5), DataLoader, prom-client
- **Frontend:** React 18, TypeScript, Vite, Apollo Client 3, graphql-ws
- **Данные:** Project Gutenberg через Gutendex API, Open Library Search API, Crossref REST API (`filter=type:book`)

## Запуск

```bash
cd lab5
npm install
npm run dev
```

- Frontend: http://localhost:5173
- GraphQL HTTP: http://localhost:4000/graphql
- GraphQL WebSocket: ws://localhost:4000/graphql
- Prometheus: http://localhost:4000/metrics
- Health: http://localhost:4000/health

База `backend/data/catalog.db` уже заполнена (13 700+ книг из 3 источников, включая ~2 400 книг на русском языке и более 1 200 авторов с кириллическими именами). Повторный сбор:

```bash
npm run collect
```

Переменные окружения сборщика: `TARGET_GUTENBERG` (по умолчанию 3000), `TARGET_OPENLIBRARY` (4000), `TARGET_CROSSREF` (4000), `TARGET_OL_RUSSIAN` (1700), `TARGET_CROSSREF_RUSSIAN` (800), либо общий `TARGET_PER_SOURCE`.

Дополнительно собираются русскоязычные книги: Open Library (`language:rus` + `subject:"Russian fiction"`) и Crossref (поиск по русским запросам с отбором записей с кириллицей), язык таких записей определяется как `ru`. В фильтре источников всегда отображаются все три источника (даже если по текущему фильтру у источника 0 совпадений), а список языков не «схлопывается» при выборе языка.

## Соответствие требованиям

1. **GraphQL-only** — Apollo Server, единственный data endpoint `/graphql`; frontend использует Apollo Client (`HttpLink` + `GraphQLWsLink`).
2. **Автоматизированный сбор минимум из 3 источников, ≥ 10 000 записей** — `backend/src/collector/collect.ts`: Gutendex (Project Gutenberg), Open Library, Crossref; ретраи, таймауты, устойчивость к сбоям отдельных источников, дедупликация и upsert.
3. **Различные типы операций, вложенность, динамическое формирование** — `Query` (`books`, `book`, `authors`, `categories`, `publishers`, `facets`, `stats`, `reviews`, `systemStatus`), `Mutation` (`addReview`, `deleteReview`), `Subscription` (`reviewAdded`); вложенность `Book → authors → books → publisher/categories`, `Book → recommendations → authors`, `Book → reviews → book`; вкладка «Конструктор запроса» динамически собирает GraphQL-документ из выбранных полей.
4. **Фильтрация, сортировка, поиск, пагинация** — `BookFilter` (поиск FTS5, источник, язык, категория, год, рейтинг, обложка), `BookSort` (7 вариантов), offset-пагинация с `total/totalPages/hasNextPage/hasPreviousPage`.
5. **Производительность и отказоустойчивость** — SQLite WAL, индексы, FTS5, DataLoader (батчинг N+1), TTL-кэш, ретраи/таймауты сбора, graceful shutdown, обработка ошибок.

Дополнительно (8–10):
- **Контроль нагрузки** — token-bucket rate limit по IP (120/мин), лимит одновременных операций (25), лимит глубины (8) и сложности (250) запроса.
- **Мониторинг и трассировка** — Prometheus-метрики `/metrics`, `systemStatus` через GraphQL, заголовок `x-trace-id` и структурированные JSON-логи с длительностью операций.

## Полезные запросы

```graphql
query Books {
  books(
    filter: { search: "pride", source: GUTENBERG, minRating: 4 }
    sort: { field: POPULARITY, order: DESC }
    pagination: { page: 1, limit: 12 }
  ) {
    total
    totalPages
    items { id title authors { name } categories { name } publisher { name } }
  }
}
```

```graphql
mutation AddReview {
  addReview(input: { bookId: "1", author: "Иван", rating: 5, text: "Отличная книга" }) {
    id author rating text createdAt
  }
}
```

```graphql
subscription ReviewAdded {
  reviewAdded(bookId: "1") { id author rating text createdAt }
}
```

## Структура

```
lab5/
├─ backend/
│  ├─ src/
│  │  ├─ index.ts            # Apollo Server + Express + WebSocket + /metrics + /health
│  │  ├─ typeDefs.ts         # GraphQL-схема
│  │  ├─ resolvers.ts        # Query/Mutation/Subscription/вложенные резолверы
│  │  ├─ loaders.ts          # DataLoader для связей
│  │  ├─ services.ts         # SQL-запросы, фильтрация, сортировка, кэш
│  │  ├─ observability.ts    # rate limit, depth/complexity, метрики, трассировка
│  │  ├─ collector/          # автоматический сбор из 3 источников
│  │  └─ db.ts               # схема SQLite, индексы, FTS5
│  └─ data/catalog.db        # заполненная база
└─ frontend/
   └─ src/
      ├─ App.tsx
      ├─ apollo.ts
      ├─ graphql.ts
      └─ components/         # Каталог, карточка книги, конструктор запроса, мониторинг
```
