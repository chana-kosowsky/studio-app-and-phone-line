// A local, empty, in-memory D1 for the tests and the call simulator, with the schema in it.
// Wrangler's getPlatformProxy() makes a round trip for every prepare() and bind(), about 25 ms for
// each statement, also inside a batch: the tests took minutes. Here a statement, or a whole batch,
// is one request to a small Worker (local-db-worker.js) that holds the real D1.
import fs from 'node:fs';
import path from 'node:path';
import { createTestHarness } from 'wrangler';

const ROOT = path.join(import.meta.dirname, '..');

function schemaStatements() {
  const dir = path.join(ROOT, 'schema');
  return fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()
    .flatMap((f) => fs.readFileSync(path.join(dir, f), 'utf8').replace(/--[^\n]*/g, '').split(';'))
    .map((s) => s.trim()).filter(Boolean);
}

// Returns { db, close }. db has the parts of the D1 API that the line uses.
export async function openLocalDb() {
  const server = createTestHarness({
    root: ROOT,
    workers: [{
      config: {
        name: 'local-db',
        main: 'scripts/local-db-worker.js',
        compatibility_date: '2026-11-01',
        d1_databases: [{ binding: 'DB', database_name: 'local-db', database_id: 'local-db' }],
      },
    }],
  });
  await server.listen();

  async function send(list, batch) {
    // D1 refuses undefined; JSON would quietly turn it into null.
    if (list.some((s) => s.params.includes(undefined))) throw new Error('D1_TYPE_ERROR: undefined value in ' + JSON.stringify(list));
    const res = await server.fetch('/', { method: 'POST', body: JSON.stringify({ list, batch }) });
    const out = await res.json();
    if (out.error) throw new Error(out.error);
    return out.results;
  }
  const statement = (sql, params = []) => ({
    sql,
    params,
    bind: (...p) => statement(sql, p),
    run: async () => (await send([{ sql, params }], false))[0],
    all: async () => (await send([{ sql, params }], false))[0],
    first: async () => (await send([{ sql, params }], false))[0].results[0] ?? null,
  });
  const db = {
    prepare: (sql) => statement(sql),
    batch: (list) => send(list.map(({ sql, params }) => ({ sql, params })), true),
  };

  await db.batch(schemaStatements().map((sql) => db.prepare(sql)));
  return { db, close: () => server.close() };
}
