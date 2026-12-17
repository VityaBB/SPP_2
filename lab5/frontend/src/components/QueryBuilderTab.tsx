import { useMemo, useState } from 'react';
import { gql, useApolloClient } from '@apollo/client';
import { formatNumber, getErrorMessage, sourceLabel } from '../format';

const BASIC_FIELDS = [
  { name: 'title', label: 'Название' },
  { name: 'language', label: 'Язык' },
  { name: 'publishedYear', label: 'Год издания' },
  { name: 'pageCount', label: 'Страниц' },
  { name: 'rating', label: 'Рейтинг' },
  { name: 'ratingsCount', label: 'Кол-во оценок' },
  { name: 'popularity', label: 'Популярность' },
  { name: 'coverUrl', label: 'Обложка (URL)' },
  { name: 'description', label: 'Описание' },
];

interface NestedBlock {
  name: string;
  label: string;
  args: string;
  fields: Array<{ name: string; label: string }>;
}

const NESTED_BLOCKS: NestedBlock[] = [
  {
    name: 'authors',
    label: 'Авторы',
    args: '(limit: 3)',
    fields: [
      { name: 'name', label: 'Имя' },
      { name: 'bookCount', label: 'Кол-во книг' },
    ],
  },
  {
    name: 'categories',
    label: 'Категории',
    args: '(limit: 3)',
    fields: [
      { name: 'name', label: 'Название' },
      { name: 'bookCount', label: 'Кол-во книг' },
    ],
  },
  {
    name: 'publisher',
    label: 'Издательство',
    args: '',
    fields: [
      { name: 'name', label: 'Название' },
      { name: 'bookCount', label: 'Кол-во книг' },
    ],
  },
  {
    name: 'reviews',
    label: 'Отзывы',
    args: '(limit: 2)',
    fields: [
      { name: 'author', label: 'Автор отзыва' },
      { name: 'rating', label: 'Оценка' },
      { name: 'text', label: 'Текст' },
      { name: 'createdAt', label: 'Дата' },
    ],
  },
  {
    name: 'recommendations',
    label: 'Рекомендации',
    args: '(limit: 3)',
    fields: [
      { name: 'title', label: 'Название' },
      { name: 'rating', label: 'Рейтинг' },
      { name: 'publishedYear', label: 'Год' },
    ],
  },
];

function toggleItem(list: string[], value: string): string[] {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}

export function QueryBuilderTab() {
  const client = useApolloClient();
  const [selectedBasic, setSelectedBasic] = useState<string[]>(['title', 'publishedYear', 'rating']);
  const [selectedNested, setSelectedNested] = useState<Record<string, string[]>>({
    authors: ['name'],
    categories: ['name'],
  });
  const [search, setSearch] = useState('');
  const [source, setSource] = useState('');
  const [limit, setLimit] = useState(5);
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [elapsedMs, setElapsedMs] = useState<number | null>(null);

  const nestedLines = useMemo(
    () =>
      NESTED_BLOCKS.filter((block) => (selectedNested[block.name] || []).length > 0).map(
        (block) => {
          const fields = selectedNested[block.name] || [];
          const args = block.args ? ` ${block.args}` : '';
          return `${block.name}${args} { ${fields.join(' ')} }`;
        },
      ),
    [selectedNested],
  );

  const selectedFieldCount = selectedBasic.length + nestedLines.length;

  const queryText = useMemo(() => {
    if (selectedFieldCount === 0) return '';
    const lines = [...selectedBasic, ...nestedLines];
    return [
      'query DynamicBooks($filter: BookFilter, $pagination: PaginationInput) {',
      '  books(filter: $filter, pagination: $pagination) {',
      '    total',
      '    items {',
      ...lines.map((line) => `      ${line}`),
      '    }',
      '  }',
      '}',
    ].join('\n');
  }, [selectedBasic, nestedLines, selectedFieldCount]);

  const toggleNestedField = (blockName: string, fieldName: string) => {
    setSelectedNested((current) => ({
      ...current,
      [blockName]: toggleItem(current[blockName] || [], fieldName),
    }));
  };

  const handleRun = async () => {
    if (!queryText) return;
    setRunning(true);
    setError(null);
    setResult(null);
    const startedAt = performance.now();
    try {
      const filter: Record<string, unknown> = {};
      if (search.trim()) filter.search = search.trim();
      if (source) filter.source = source;
      const variables: Record<string, unknown> = {
        pagination: { page: 1, limit: Math.min(50, Math.max(1, Number(limit) || 5)) },
      };
      if (Object.keys(filter).length > 0) variables.filter = filter;
      const response = await client.query({
        query: gql(queryText),
        variables,
        fetchPolicy: 'network-only',
      });
      setResult(response.data);
      setElapsedMs(Math.round((performance.now() - startedAt) * 10) / 10);
    } catch (runError) {
      setError(getErrorMessage(runError));
    } finally {
      setRunning(false);
    }
  };

  const items: any[] = result?.books?.items || [];

  const renderCell = (item: any, key: string): string => {
    const value = item[key];
    if (value === null || value === undefined) return '—';
    if (typeof value === 'object') {
      if (Array.isArray(value)) {
        return value
          .map((entry) => {
            if (entry && typeof entry === 'object') {
              if ('name' in entry) return String(entry.name);
              if ('title' in entry) return String(entry.title);
              if ('text' in entry) {
                const author = entry.author ? `${entry.author}: ` : '';
                return `${author}${String(entry.text).slice(0, 40)} (${entry.rating}★)`;
              }
              if ('rating' in entry) return `${entry.rating}★`;
              return JSON.stringify(entry);
            }
            return String(entry);
          })
          .join('; ');
      }
      if ('name' in value) return String(value.name);
      return JSON.stringify(value);
    }
    if (key === 'description' && typeof value === 'string') {
      return value.length > 90 ? `${value.slice(0, 90)}…` : value;
    }
    if (key === 'coverUrl' && typeof value === 'string') {
      return value.length > 45 ? `${value.slice(0, 45)}…` : value;
    }
    if (key === 'rating' && typeof value === 'number') return value.toFixed(2);
    return String(value);
  };

  const nestedColumns = NESTED_BLOCKS.filter(
    (block) => (selectedNested[block.name] || []).length > 0,
  ).map((block) => block.name);

  const columns = [...selectedBasic, ...nestedColumns];

  return (
    <div className="builder-layout">
      <div className="builder-config">
        <div className="panel-card">
          <h2>Конструктор GraphQL-запроса</h2>
          <p className="muted">
            Отметьте поля и вложенные связи — текст запроса собирается динамически и отправляется
            на backend без фиксированного документа.
          </p>

          <div className="builder-section">
            <h3>Поля книги</h3>
            <div className="checkbox-grid">
              {BASIC_FIELDS.map((field) => (
                <label className="checkbox-field" key={field.name}>
                  <input
                    type="checkbox"
                    checked={selectedBasic.includes(field.name)}
                    onChange={() =>
                      setSelectedBasic((current) => toggleItem(current, field.name))
                    }
                  />
                  <span>{field.label}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="builder-section">
            <h3>Вложенные уровни</h3>
            {NESTED_BLOCKS.map((block) => {
              const isActive = (selectedNested[block.name] || []).length > 0;
              return (
                <div className={`nested-block ${isActive ? 'active' : ''}`} key={block.name}>
                  <div className="nested-block-head">
                    <code>
                      {block.name}
                      {block.args}
                    </code>
                    <span className="muted tiny">{block.label}</span>
                  </div>
                  <div className="checkbox-row">
                    {block.fields.map((field) => (
                      <label className="checkbox-field" key={field.name}>
                        <input
                          type="checkbox"
                          checked={(selectedNested[block.name] || []).includes(field.name)}
                          onChange={() => toggleNestedField(block.name, field.name)}
                        />
                        <span>
                          {field.name} <em className="muted">— {field.label}</em>
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="builder-section builder-params">
            <h3>Параметры выполнения</h3>
            <label className="field">
              <span>Поиск (переменная filter.search)</span>
              <input
                type="search"
                value={search}
                placeholder="Например: war"
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>
            <div className="field-row">
              <label className="field">
                <span>Источник</span>
                <select value={source} onChange={(event) => setSource(event.target.value)}>
                  <option value="">Любой</option>
                  <option value="GUTENBERG">{sourceLabel('GUTENBERG')}</option>
                  <option value="OPENLIBRARY">{sourceLabel('OPENLIBRARY')}</option>
                  <option value="CROSSREF">{sourceLabel('CROSSREF')}</option>
                </select>
              </label>
              <label className="field">
                <span>Лимит записей</span>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={limit}
                  onChange={(event) => setLimit(Number(event.target.value))}
                />
              </label>
            </div>
          </div>
        </div>
      </div>

      <div className="builder-result">
        <div className="panel-card">
          <div className="section-title-row">
            <h2>Сформированный запрос</h2>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!queryText || running}
              onClick={() => void handleRun()}
            >
              {running ? 'Выполняется…' : 'Выполнить GraphQL-запрос'}
            </button>
          </div>
          <pre className="code-preview">{queryText || '// Выберите хотя бы одно поле'}</pre>
        </div>

        {error && (
          <div className="state-box error-box">
            <p>{error}</p>
          </div>
        )}

        {result && (
          <div className="panel-card">
            <div className="section-title-row">
              <h2>Результат</h2>
              <span className="muted">
                Найдено: {formatNumber(result.books?.total ?? 0)}
                {elapsedMs !== null ? ` · ${elapsedMs} мс` : ''}
              </span>
            </div>
            {items.length === 0 ? (
              <p className="muted">Нет записей.</p>
            ) : (
              <div className="table-wrap">
                <table className="result-table">
                  <thead>
                    <tr>
                      {columns.map((column) => (
                        <th key={column}>{column}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((item, rowIndex) => (
                      <tr key={item.title ? `${item.title}-${rowIndex}` : rowIndex}>
                        {columns.map((column) => (
                          <td key={column}>{renderCell(item, column)}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <details className="json-details">
              <summary>Показать JSON-ответ</summary>
              <pre className="code-preview">{JSON.stringify(result, null, 2)}</pre>
            </details>
          </div>
        )}
      </div>
    </div>
  );
}
