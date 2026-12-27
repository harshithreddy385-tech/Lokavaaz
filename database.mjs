import { DatabaseSync } from 'node:sqlite';
import { AsyncLocalStorage } from 'node:async_hooks';

// The application uses the same query helpers with PostgreSQL and local SQLite.
export async function openDatabase(target) {
  if (!/^postgres(?:ql)?:\/\//i.test(target)) {
    const db = new DatabaseSync(target);
    let queue = Promise.resolve();
    return {
      postgres: false,
      exec: sql => db.exec(sql),
      one: (sql, ...args) => db.prepare(sql).get(...args),
      many: (sql, ...args) => db.prepare(sql).all(...args),
      run: (sql, ...args) => db.prepare(sql).run(...args),
      transact(fn) {
        const result = queue.then(async () => {
          db.exec('BEGIN IMMEDIATE');
          try { const value = await fn(); db.exec('COMMIT'); return value; }
          catch (error) { db.exec('ROLLBACK'); throw error; }
        });
        queue = result.catch(() => {});
        return result;
      },
      close: () => db.close()
    };
  }

  const { Pool, types } = await import('pg');
  // Counts, budgets and millisecond timestamps fit within JavaScript's safe range.
  types.setTypeParser(20, Number);
  const pool = new Pool({ connectionString: target, connectionTimeoutMillis: 5000 });
  const context = new AsyncLocalStorage();
  function sqlForPostgres(sql) {
    let index = 0;
    const ignore = /^\s*INSERT OR IGNORE INTO\s/i.test(sql);
    let converted = sql.replace(/INSERT OR IGNORE INTO/i, 'INSERT INTO')
      .replace(/\binstr\(/gi, 'strpos(')
      .replace(/\?/g, () => '$' + (++index));
    if (ignore) converted += ' ON CONFLICT DO NOTHING';
    return converted;
  }
  async function query(sql, args) {
    return (context.getStore() ?? pool).query(sqlForPostgres(sql), args);
  }
  function row(value) {
    if (!value) return undefined;
    if (Object.hasOwn(value, 'publicid')) {
      value.publicId = value.publicid;
      delete value.publicid;
    }
    return value;
  }
  return {
    postgres: true,
    exec: sql => (context.getStore() ?? pool).query(sql),
    async lockInit() { await (context.getStore() ?? pool).query('SELECT pg_advisory_xact_lock(734821615)'); },
    async resetIds() {
      for (const table of ['societies','users','posts','comments','history']) {
        await (context.getStore() ?? pool).query(
          `SELECT setval(pg_get_serial_sequence('${table}','id'), coalesce(max(id),1), max(id) IS NOT NULL) FROM ${table}`);
      }
    },
    async one(sql, ...args) { return row((await query(sql, args)).rows[0]); },
    async many(sql, ...args) { return (await query(sql, args)).rows.map(row); },
    async run(sql, ...args) {
      // Only these inserts need their generated identifier in application code.
      if (/^\s*INSERT INTO (?:societies|users|posts|history|fundraisers|city_profiles)\s*\(/i.test(sql)) sql += ' RETURNING id';
      const result = await query(sql, args);
      return { lastInsertRowid: result.rows[0]?.id, changes: result.rowCount };
    },
    async transact(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const value = await context.run(client, fn);
        await client.query('COMMIT');
        return value;
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally { client.release(); }
    },
    close: () => pool.end()
  };
}
