import { Counter, Gauge, Histogram, Registry, collectDefaultMetrics } from 'prom-client';

export const registry = new Registry();
collectDefaultMetrics({ register: registry });

export const metrics = {
  operationsTotal: new Counter({
    name: 'graphql_operations_total',
    help: 'Количество GraphQL-операций',
    labelNames: ['operationType', 'operationName', 'status'] as const,
    registers: [registry],
  }),
  operationDuration: new Histogram({
    name: 'graphql_operation_duration_seconds',
    help: 'Длительность выполнения GraphQL-операций',
    labelNames: ['operationType', 'operationName'] as const,
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
    registers: [registry],
  }),
  errorsTotal: new Counter({
    name: 'graphql_errors_total',
    help: 'Количество ошибок GraphQL по кодам',
    labelNames: ['code'] as const,
    registers: [registry],
  }),
  activeOperations: new Gauge({
    name: 'graphql_active_operations',
    help: 'Количество выполняющихся GraphQL-операций',
    registers: [registry],
  }),
  queryComplexity: new Histogram({
    name: 'graphql_query_complexity',
    help: 'Оценка сложности GraphQL-запросов',
    buckets: [1, 5, 10, 25, 50, 100, 150, 200, 250, 500],
    registers: [registry],
  }),
  rateLimitedTotal: new Counter({
    name: 'graphql_rate_limited_total',
    help: 'Количество отклонённых запросов из-за rate limit',
    registers: [registry],
  }),
  overloadedTotal: new Counter({
    name: 'graphql_overloaded_total',
    help: 'Количество отклонённых запросов из-за перегрузки',
    registers: [registry],
  }),
};
