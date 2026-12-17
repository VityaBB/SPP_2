import { useQuery } from '@apollo/client';
import { GRAPHQL_HTTP_URL } from '../apollo';
import { SYSTEM_STATUS_QUERY } from '../graphql';
import { formatNumber, getErrorMessage } from '../format';
import type { SystemStatusData } from '../types';

export function SystemTab() {
  const { data, loading, error, refetch } = useQuery<SystemStatusData>(SYSTEM_STATUS_QUERY, {
    pollInterval: 3000,
    notifyOnNetworkStatusChange: true,
  });
  const status = data?.systemStatus;

  const metricsUrl = GRAPHQL_HTTP_URL.replace(/\/graphql$/, '/metrics');
  const healthUrl = GRAPHQL_HTTP_URL.replace(/\/graphql$/, '/health');

  return (
    <div className="system-layout">
      <section className="panel-card">
        <div className="section-title-row">
          <h2>Мониторинг и контроль нагрузки</h2>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => void refetch()}
            disabled={loading}
          >
            {loading ? 'Обновление…' : 'Обновить'}
          </button>
        </div>
        <p className="muted">
          Данные о работе backend, доступные через GraphQL-запрос <code>systemStatus</code>.
          Обновляется автоматически каждые 3 секунды.
        </p>

        {error && !status && (
          <div className="state-box error-box">
            <p>Не удалось получить статус: {getErrorMessage(error)}</p>
          </div>
        )}

        {status && (
          <div className="metric-grid">
            <div className="metric-card">
              <span className="metric-label">Книг в БД</span>
              <strong className="metric-value">{formatNumber(status.databaseBooks)}</strong>
            </div>
            <div className="metric-card">
              <span className="metric-label">Uptime</span>
              <strong className="metric-value">{formatNumber(Math.round(status.uptimeSeconds))} с</strong>
            </div>
            <div className="metric-card">
              <span className="metric-label">Активных операций</span>
              <strong className="metric-value">{status.activeOperations}</strong>
            </div>
            <div className="metric-card">
              <span className="metric-label">Всего GraphQL-операций</span>
              <strong className="metric-value">{formatNumber(status.totalRequests)}</strong>
            </div>
            <div className="metric-card">
              <span className="metric-label">Ошибок GraphQL</span>
              <strong className="metric-value">{formatNumber(status.totalErrors)}</strong>
            </div>
            <div className="metric-card">
              <span className="metric-label">Память (RSS)</span>
              <strong className="metric-value">{status.memoryMb} МБ</strong>
            </div>
            <div className="metric-card">
              <span className="metric-label">Cache hit rate</span>
              <strong className="metric-value">
                {Math.round(status.cacheHitRate * 100)}%
              </strong>
            </div>
            <div className="metric-card">
              <span className="metric-label">Записей в кэше</span>
              <strong className="metric-value">{status.cacheEntries}</strong>
            </div>
            <div className="metric-card">
              <span className="metric-label">Node.js</span>
              <strong className="metric-value">{status.nodeVersion}</strong>
            </div>
          </div>
        )}
      </section>

      <section className="panel-card">
        <h2>Точки мониторинга и трассировки</h2>
        <ul className="info-list">
          <li>
            <strong>GraphQL HTTP:</strong> <code>{GRAPHQL_HTTP_URL}</code>
          </li>
          <li>
            <strong>GraphQL WebSocket (subscriptions):</strong>{' '}
            <code>{GRAPHQL_HTTP_URL.replace(/^http/, 'ws')}</code>
          </li>
          <li>
            <strong>Prometheus-метрики:</strong>{' '}
            <a href={metricsUrl} target="_blank" rel="noreferrer">
              {metricsUrl}
            </a>
          </li>
          <li>
            <strong>Health-check:</strong>{' '}
            <a href={healthUrl} target="_blank" rel="noreferrer">
              {healthUrl}
            </a>
          </li>
          <li>
            <strong>Трассировка:</strong> каждый запрос получает заголовок{' '}
            <code>x-trace-id</code> и структурированную запись в логе backend с длительностью,
            типом операции и ошибками.
          </li>
        </ul>
      </section>

      <section className="panel-card">
        <h2>Контроль нагрузки</h2>
        <ul className="info-list">
          <li>
            <strong>Rate limit:</strong> token bucket по IP — 120 запросов/мин (настраивается
            переменной <code>RATE_LIMIT_PER_MINUTE</code>).
          </li>
          <li>
            <strong>Одновременные операции:</strong> не более 25 (переменная{' '}
            <code>MAX_CONCURRENT_OPERATIONS</code>).
          </li>
          <li>
            <strong>Глубина запроса:</strong> не более 8 уровней вложенности (<code>MAX_QUERY_DEPTH</code>).
          </li>
          <li>
            <strong>Сложность запроса:</strong> не более 250 единиц (<code>MAX_QUERY_COMPLEXITY</code>).
          </li>
          <li>
            <strong>Кэширование:</strong> TTL-кэш результатов тяжёлых запросов (30 с,{' '}
            <code>CACHE_TTL_MS</code>) + DataLoader для батчинга вложенных связей.
          </li>
        </ul>
      </section>
    </div>
  );
}
