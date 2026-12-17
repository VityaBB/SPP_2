import type { Request } from 'express';
import Database from 'better-sqlite3';
import type { Loaders } from './loaders';
import type { SimplePubSub } from './pubsub';

export interface GraphQLContext {
  db: Database.Database;
  loaders: Loaders;
  pubsub: SimplePubSub;
  req?: Request;
  traceId?: string;
}
