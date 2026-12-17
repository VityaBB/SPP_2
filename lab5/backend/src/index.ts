import http from 'node:http';
import crypto from 'node:crypto';
import express from 'express';
import cors from 'cors';
import { ApolloServer } from '@apollo/server';
import { expressMiddleware } from '@apollo/server/express4';
import { ApolloServerPluginDrainHttpServer } from '@apollo/server/plugin/drainHttpServer';
import { makeExecutableSchema } from '@graphql-tools/schema';
import { WebSocketServer } from 'ws';
import { useServer } from 'graphql-ws/lib/use/ws';
import { config } from './config';
import { typeDefs } from './typeDefs';
import { resolvers } from './resolvers';
import { getDb } from './db';
import { createLoaders } from './loaders';
import { SimplePubSub } from './pubsub';
import { registry } from './metrics';
import { createObservabilityPlugin, defaultGuardOptions } from './observability';
import { runtime } from './runtime';
import type { GraphQLContext } from './context';

async function main(): Promise<void> {
  const db = getDb();
  const pubsub = new SimplePubSub();
  const schema = makeExecutableSchema({ typeDefs, resolvers });

  const app = express();
  app.disable('x-powered-by');
  app.use(
    cors({
      origin: true,
      credentials: true,
      exposedHeaders: ['x-trace-id'],
    }),
  );

  app.use((req, res, next) => {
    const traceId =
      (typeof req.headers['x-trace-id'] === 'string' && req.headers['x-trace-id']) ||
      crypto.randomUUID();
    (req as express.Request & { traceId: string }).traceId = traceId;
    res.setHeader('x-trace-id', traceId);
    next();
  });

  app.get('/health', (_req, res) => {
    try {
      const row = db.prepare('SELECT COUNT(*) AS books FROM books').get() as { books: number };
      res.json({
        status: 'ok',
        uptimeSeconds: Math.round((Date.now() - runtime.startedAt) / 100) / 10,
        books: row.books,
      });
    } catch (error) {
      res.status(500).json({
        status: 'error',
        message: error instanceof Error ? error.message : String(error),
      });
    }
  });

  app.get('/metrics', async (_req, res) => {
    res.setHeader('Content-Type', registry.contentType);
    res.end(await registry.metrics());
  });

  app.use(express.json({ limit: '1mb' }));

  const httpServer = http.createServer(app);
  const wsServer = new WebSocketServer({ server: httpServer, path: '/graphql' });

  const wsCleanup = useServer(
    {
      schema,
      context: () =>
        ({
          db,
          loaders: createLoaders(db),
          pubsub,
        }) as GraphQLContext,
      onConnect: () => {
        console.log(JSON.stringify({ level: 'info', type: 'ws_connect' }));
      },
      onDisconnect: () => {
        console.log(JSON.stringify({ level: 'info', type: 'ws_disconnect' }));
      },
    },
    wsServer,
  );

  const server = new ApolloServer<GraphQLContext>({
    schema,
    includeStacktraceInErrorResponses: false,
    plugins: [
      ApolloServerPluginDrainHttpServer({ httpServer }),
      {
        async serverWillStart() {
          return {
            async drainServer() {
              await wsCleanup.dispose();
            },
          };
        },
      },
      createObservabilityPlugin(defaultGuardOptions),
    ],
  });

  await server.start();

  app.use(
    '/graphql',
    expressMiddleware(server, {
      context: async ({ req }) => {
        const reqWithTrace = req as express.Request & { traceId?: string };
        return {
          db,
          req,
          loaders: createLoaders(db),
          pubsub,
          traceId: reqWithTrace.traceId,
        };
      },
    }),
  );

  httpServer.listen(config.port, () => {
    console.log(`[server] GraphQL HTTP: http://localhost:${config.port}/graphql`);
    console.log(`[server] GraphQL WS:   ws://localhost:${config.port}/graphql`);
    console.log(`[server] Prometheus:   http://localhost:${config.port}/metrics`);
    console.log(`[server] Health:       http://localhost:${config.port}/health`);
  });

  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, async () => {
      console.log(`[server] ${signal} received, shutting down...`);
      try {
        await server.stop();
        await wsCleanup.dispose();
        db.close();
      } finally {
        process.exit(0);
      }
    });
  }
}

main().catch((error) => {
  console.error('[server] fatal:', error);
  process.exit(1);
});
