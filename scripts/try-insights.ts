// Manual check against a COPY of the database (THREADS_DATA_DIR): reads Meta, prints the report.
import { initDB, getDb } from '../lib/db';
import { recordFollowers, refreshPostMetrics } from '../lib/insights';
import { buildReport } from '../lib/insights-report';

async function main() {
  initDB();
  await recordFollowers();
  await refreshPostMetrics();
  const db = getDb();
  console.log(db.prepare('SELECT id, platform, username, stats_error FROM threads_accounts').all());
  console.log(db.prepare('SELECT * FROM account_followers').all());
  console.log(db.prepare('SELECT * FROM post_metrics').all());
  const owner = (db.prepare('SELECT owner_id FROM threads_accounts LIMIT 1').get() as { owner_id: string }).owner_id;
  const r = buildReport(owner, 'month');
  console.log(JSON.stringify({ totals: r.totals, previous: r.previous, platforms: r.platforms }, null, 1));
}
void main();
