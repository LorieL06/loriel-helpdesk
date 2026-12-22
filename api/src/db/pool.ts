import pg from 'pg';

/**
 * Minimal database interface used by the app. Production code passes a
 * real `pg.Pool`; tests can pass an in-memory pool with the same shape.
 */
export interface Database {
  query<R extends pg.QueryResultRow = pg.QueryResultRow>(
    text: string,
    params?: unknown[],
  ): Promise<pg.QueryResult<R>>;
  connect(): Promise<pg.PoolClient>;
  end(): Promise<void>;
}

export type Queryable = Pick<Database, 'query'>;

export function createPool(connectionString: string): Database {
  return new pg.Pool({ connectionString, max: 10, idleTimeoutMillis: 30_000 });
}

/**
 * Runs `fn` inside a transaction. Everything is rolled back if it throws,
 * so a ticket change and its audit_log row are always written together.
 */
export async function withTransaction<T>(db: Database, fn: (client: Queryable) => Promise<T>): Promise<T> {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
