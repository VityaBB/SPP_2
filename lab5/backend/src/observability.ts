import type { ApolloServerPlugin } from '@apollo/server';
import {
  GraphQLError,
  Kind,
  type DocumentNode,
  type FragmentDefinitionNode,
  type SelectionSetNode,
} from 'graphql';
import { getComplexity, simpleEstimator } from 'graphql-query-complexity';
import { config } from './config';
import { metrics } from './metrics';
import { runtime } from './runtime';

interface GuardOptions {
  rateLimitPerMinute: number;
  maxConcurrentOperations: number;
  maxQueryDepth: number;
  maxQueryComplexity: number;
}

const bucketMap = new Map<string, { tokens: number; updatedAt: number }>();

function consumeToken(ip: string, limitPerMinute: number): boolean {
  const now = Date.now();
  const refillPerMs = limitPerMinute / 60_000;
  let bucket = bucketMap.get(ip);
  if (!bucket) {
    bucket = { tokens: limitPerMinute, updatedAt: now };
  } else {
    bucket.tokens = Math.min(
      limitPerMinute,
      bucket.tokens + Math.max(0, now - bucket.updatedAt) * refillPerMs,
    );
    bucket.updatedAt = now;
  }
  if (bucketMap.size > 10_000) {
    bucketMap.clear();
  }
  if (bucket.tokens < 1) {
    bucketMap.set(ip, bucket);
    return false;
  }
  bucket.tokens -= 1;
  bucketMap.set(ip, bucket);
  return true;
}

function calculateDepth(document: DocumentNode): number {
  const fragments = new Map<string, FragmentDefinitionNode>();
  for (const definition of document.definitions) {
    if (definition.kind === Kind.FRAGMENT_DEFINITION) {
      fragments.set(definition.name.value, definition);
    }
  }

  let maxDepth = 0;
  const walk = (selectionSet: SelectionSetNode, depth: number, stack: Set<string>): void => {
    for (const selection of selectionSet.selections) {
      if (selection.kind === Kind.FIELD) {
        const nextDepth = depth + 1;
        if (nextDepth > maxDepth) maxDepth = nextDepth;
        if (selection.selectionSet) {
          walk(selection.selectionSet, nextDepth, stack);
        }
      } else if (selection.kind === Kind.INLINE_FRAGMENT) {
        walk(selection.selectionSet, depth, stack);
      } else if (selection.kind === Kind.FRAGMENT_SPREAD) {
        const name = selection.name.value;
        const fragment = fragments.get(name);
        if (fragment && !stack.has(name)) {
          stack.add(name);
          walk(fragment.selectionSet, depth, stack);
          stack.delete(name);
        }
      }
    }
  };

  for (const definition of document.definitions) {
    if (definition.kind === Kind.OPERATION_DEFINITION) {
      walk(definition.selectionSet, 0, new Set());
    }
  }
  return maxDepth;
}

function calculateComplexity(
  schema: Parameters<typeof getComplexity>[0]['schema'],
  document: DocumentNode,
  variables: Record<string, unknown>,
): number {
  try {
    return getComplexity({
      schema,
      query: document,
      variables,
      estimators: [simpleEstimator({ defaultComplexity: 1 })],
    });
  } catch {
    return 0;
  }
}

/**
 * Плагин контроля нагрузки, мониторинга и трассировки:
 * - rate limit по IP (token bucket);
 * - ограничение одновременных операций;
 * - ограничение глубины и сложности запроса;
 * - метрики Prometheus;
 * - структурные логи с traceId.
 */
export function createObservabilityPlugin(options: GuardOptions): ApolloServerPlugin {
  return {
    async requestDidStart(requestContext) {
      const startedAt = Date.now();
      const traceId = (requestContext.contextValue as { traceId?: string } | undefined)?.traceId || 'no-trace';
      let operationName = requestContext.request.operationName || 'anonymous';
      let operationType = 'query';
      let tracked = false;

      return {
        async didResolveOperation(ctx) {
          operationName = ctx.operationName || 'anonymous';
          operationType = ctx.operation?.operation || 'query';
          runtime.totalRequests += 1;

          const req = (ctx.contextValue as { req?: any } | undefined)?.req;
          const forwarded = req?.headers?.['x-forwarded-for'];
          const ip =
            (typeof forwarded === 'string' ? forwarded.split(',')[0].trim() : '') ||
            req?.ip ||
            req?.socket?.remoteAddress ||
            'unknown';

          if (!consumeToken(ip, options.rateLimitPerMinute)) {
            metrics.rateLimitedTotal.inc();
            throw new GraphQLError('Превышен лимит запросов. Повторите попытку позже.', {
              extensions: { code: 'RATE_LIMITED', http: { status: 429 } },
            });
          }

          if (runtime.activeOperations >= options.maxConcurrentOperations) {
            metrics.overloadedTotal.inc();
            throw new GraphQLError('Сервер перегружен, повторите запрос позже.', {
              extensions: { code: 'OVERLOADED', http: { status: 503 } },
            });
          }

          const depth = calculateDepth(ctx.document);
          const complexity = calculateComplexity(
            ctx.schema,
            ctx.document,
            (ctx.request.variables || {}) as Record<string, unknown>,
          );
          metrics.queryComplexity.observe(complexity);

          if (depth > options.maxQueryDepth) {
            throw new GraphQLError(
              `Глубина запроса ${depth} превышает допустимый лимит ${options.maxQueryDepth}`,
              { extensions: { code: 'QUERY_TOO_DEEP', http: { status: 400 } } },
            );
          }
          if (complexity > options.maxQueryComplexity) {
            throw new GraphQLError(
              `Сложность запроса ${complexity} превышает допустимый лимит ${options.maxQueryComplexity}`,
              { extensions: { code: 'QUERY_TOO_COMPLEX', http: { status: 400 } } },
            );
          }

          runtime.activeOperations += 1;
          metrics.activeOperations.set(runtime.activeOperations);
          tracked = true;
        },

        async willSendResponse(ctx) {
          if (tracked) {
            runtime.activeOperations = Math.max(0, runtime.activeOperations - 1);
            metrics.activeOperations.set(runtime.activeOperations);
          }
          const durationMs = Date.now() - startedAt;
          const durationSeconds = durationMs / 1000;

          let errors: ReadonlyArray<{ message: string; extensions?: Record<string, unknown> }> | undefined;
          if (ctx.response.body.kind === 'single') {
            errors = ctx.response.body.singleResult.errors as typeof errors;
          }
          runtime.totalErrors += errors?.length ?? 0;

          const status = errors && errors.length > 0 ? 'error' : 'success';
          const safeOperationName = operationName.slice(0, 80);
          metrics.operationsTotal.inc({
            operationType,
            operationName: safeOperationName,
            status,
          });
          metrics.operationDuration.observe(
            { operationType, operationName: safeOperationName },
            durationSeconds,
          );
          if (errors) {
            for (const error of errors) {
              const code = String(error.extensions?.code || 'INTERNAL_SERVER_ERROR');
              metrics.errorsTotal.inc({ code });
            }
          }
          ctx.response.http?.headers.set('x-trace-id', traceId);

          const logEntry = {
            level: status === 'error' ? 'error' : 'info',
            type: 'graphql_request',
            traceId,
            operationType,
            operationName: safeOperationName,
            durationMs,
            status,
            errors: errors?.map((error) => ({
              message: error.message,
              code: error.extensions?.code,
            })),
          };
          if (status === 'error') {
            console.error(JSON.stringify(logEntry));
          } else {
            console.log(JSON.stringify(logEntry));
          }
        },
      };
    },
  };
}

export const defaultGuardOptions: GuardOptions = {
  rateLimitPerMinute: config.rateLimitPerMinute,
  maxConcurrentOperations: config.maxConcurrentOperations,
  maxQueryDepth: config.maxQueryDepth,
  maxQueryComplexity: config.maxQueryComplexity,
};
