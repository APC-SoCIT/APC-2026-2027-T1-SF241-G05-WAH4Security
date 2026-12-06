/**
 * Reads the live schema (tables, columns, keys, enums) into JSON for erd.py. Read-only.
 * Uses DATABASE_URL_UNPOOLED from .env (the dev branch); prints counts only, never the URL.
 *   node --env-file=.env scripts/diagrams/introspect-schema.cjs /tmp/schema.json
 */
const { Client } = require(process.cwd() + '/node_modules/pg');
(async () => {
  const c = new Client({ connectionString: process.env.DATABASE_URL_UNPOOLED }); await c.connect();
  const cols = await c.query(`
    select c.table_name, c.column_name, c.ordinal_position, c.is_nullable,
      case when c.data_type='USER-DEFINED' then c.udt_name else c.data_type end as type
    from information_schema.columns c join information_schema.tables t using (table_schema, table_name)
    where c.table_schema='public' and t.table_type='BASE TABLE' and c.table_name<>'pgmigrations'
    order by c.table_name, c.ordinal_position`);
  const pks = await c.query(`
    select tc.table_name, kcu.column_name from information_schema.table_constraints tc
    join information_schema.key_column_usage kcu using (constraint_schema, constraint_name)
    where tc.constraint_type='PRIMARY KEY' and tc.table_schema='public'`);
  const fks = await c.query(`
    select cl.relname as table_name, a.attname as column_name, rcl.relname as ref_table
    from pg_constraint co join pg_class cl on cl.oid=co.conrelid join pg_class rcl on rcl.oid=co.confrelid
    join pg_namespace n on n.oid=cl.relnamespace
    cross join lateral unnest(co.conkey) k(attnum) join pg_attribute a on a.attrelid=co.conrelid and a.attnum=k.attnum
    where co.contype='f' and n.nspname='public'`);
  const enums = await c.query(`select t.typname, string_agg(e.enumlabel, ' | ' order by e.enumsortorder) labels from pg_type t join pg_enum e on e.enumtypid=t.oid group by 1 order by 1`);
  require('fs').writeFileSync(process.argv[2], JSON.stringify({ cols: cols.rows, pks: pks.rows, fks: fks.rows, enums: enums.rows }, null, 1));
  console.log(cols.rows.length, 'columns', fks.rows.length, 'fk columns', enums.rows.length, 'enums');
  await c.end();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
