import { Client } from 'pg';

// What an integration test file finds on its worker's database (#761). The planner reads statistics that
// an earlier file, or an autovacuum visit, leaves behind: rows that were deleted, pages that stayed, a
// sample of a 5,000-product fixture. A plan built on them can run a hundred times longer, so autovacuum is
// off on every table of a worker's database and each file starts from the template's own planner state.
//
// This module imports no application code: the setup file loads it before the test file does, and a module
// loaded there is one a test can no longer mock.

/**
 * The schema holding a copy of the migrated reference rows and of the template's planner state. Global
 * setup makes it in the template (so every worker clone has it), outside `public`, so the reset and the
 * tests that read `public` never see it.
 */
export const FIXTURE_SCHEMA = 'test_fixture';

// `session_replication_role = replica` switches the foreign keys off for the transaction (the role is a
// superuser, as the Compose `db` user is), so the tables are emptied in any order. DELETE is used, not
// TRUNCATE: TRUNCATE gives every table a new file that the next checkpoint must fsync, which cost the next
// run's first DROP DATABASE about 87 s (S2, #336).
export const DELETE_ROWS_SQL = `
set local session_replication_role = replica;
do $$
declare r record;
begin
  for r in select tablename from pg_tables where schemaname = 'public' and tablename not like '%drizzle%' loop
    execute format('delete from public.%I', r.tablename);
  end loop;
  for r in select sequencename from pg_sequences where schemaname = 'public' loop
    execute format('select setval(%L, 1, false)', 'public.' || r.sequencename);
  end loop;
end $$;`;

// The identities restart at 1 except the two restored tables, which continue after their last migrated
// row, as the migration left them.
export const RESTORE_REFERENCE_ROWS_SQL = `
insert into public.categories select * from ${FIXTURE_SCHEMA}.categories;
insert into public.vehicles select * from ${FIXTURE_SCHEMA}.vehicles;
select setval(pg_get_serial_sequence('public.categories', 'id'), (select max(id) from public.categories));
select setval(pg_get_serial_sequence('public.vehicles', 'id'), (select max(id) from public.vehicles));`;

/**
 * Run once on the migrated template, so every clone inherits it: autovacuum, and autoanalyze with it,
 * never samples a table at a moment no test controls, and a pass that still runs (anti-wraparound) is
 * written to the database log.
 */
export const AUTOVACUUM_OFF_SQL = `
do $$
declare r record;
begin
  for r in select schemaname, tablename from pg_tables where schemaname not in ('pg_catalog', 'information_schema') loop
    execute format('alter table %I.%I set (autovacuum_enabled = false, log_autovacuum_min_duration = 0)', r.schemaname, r.tablename);
  end loop;
end $$;`;

/** Run once on the migrated template, after every other change to it: what each file's start restores. */
export const PLANNER_SNAPSHOT_SQL = `
create table ${FIXTURE_SCHEMA}.planner_state as
select format('%I.%I', n.nspname, c.relname) as relation, c.reltuples, c.relpages, c.relallvisible
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relkind in ('r', 'i');`;

/**
 * The index size a file may start with. A btree never shrinks, so only a rewrite takes it back to the
 * template's one page, and a rewrite makes new files the next checkpoint must fsync: an index this small
 * adds at most a few page reads to the price of a scan, so only a larger one is rewritten.
 */
export const TOLERATED_INDEX_PAGES = 8;

// The tables with anything to clear away: pages in the heap (the reset leaves dead rows there, and the
// planner sizes a never-analysed table by its pages), or an index past the tolerated size.
const DIRTY_TABLES_SQL = `
select name, bloated
  from (select format('%I.%I', n.nspname, c.relname) as name,
               pg_relation_size(c.oid) > 0 as used,
               exists (select 1 from pg_index i
                        where i.indrelid = c.oid
                          and pg_relation_size(i.indexrelid) > ${TOLERATED_INDEX_PAGES} * current_setting('block_size')::int) as bloated
          from pg_class c join pg_namespace n on n.oid = c.relnamespace
         where n.nspname = 'public' and c.relkind = 'r') as t
 where used or bloated`;

const RESTORE_STATISTICS_SQL = `
update pg_class c set reltuples = s.reltuples, relpages = s.relpages, relallvisible = s.relallvisible
  from ${FIXTURE_SCHEMA}.planner_state s
 where c.oid = to_regclass(s.relation)
   and (c.reltuples, c.relpages, c.relallvisible) is distinct from (s.reltuples, s.relpages, s.relallvisible);
delete from pg_statistic where starelid in (
  select c.oid from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public');`;

/**
 * Brings the worker's database to the rows and the planner state of the migrated template: the reset of
 * `resetDatabase`, the dead pages vacuumed away and the statistics put back. `database` is the worker's
 * own database name; any other connection is refused before anything is written.
 */
export async function startFromTemplateState(connectionString: string, database: string): Promise<void> {
  const client = new Client({ connectionString, connectionTimeoutMillis: 3000 });
  try {
    await client.connect();
  } catch {
    // A driver message can carry the URL: say only what to do.
    throw new Error('Cannot reach this worker\'s test database. Run: npm run db:up');
  }
  try {
    const current = await client.query<{ name: string }>('select current_database() as name');
    if (current.rows[0]?.name !== database) {
      throw new Error('Refusing to run: the connected database is not this worker\'s own test database');
    }
    await client.query(DELETE_ROWS_SQL);
    const dirty = await client.query<{ name: string; bloated: boolean }>(DIRTY_TABLES_SQL);
    // VACUUM runs outside a transaction, so each is a query of its own, and the plain one comes first: it
    // counts only this database's snapshots, while VACUUM FULL counts its own, which reaches back to a write
    // open in any database, and would copy the rows just deleted. `skip_database_stats` leaves out the
    // database-wide bookkeeping, which costs more than these small tables do.
    const all = dirty.rows.map((row) => row.name);
    const bloated = dirty.rows.filter((row) => row.bloated).map((row) => row.name);
    if (all.length > 0) await client.query(`vacuum (skip_database_stats) ${all.join(', ')}`);
    if (bloated.length > 0) await client.query(`vacuum (full, skip_database_stats) ${bloated.join(', ')}`);
    await client.query(`set session_replication_role = replica; ${RESTORE_REFERENCE_ROWS_SQL}`);
    await client.query(RESTORE_STATISTICS_SQL);
  } finally {
    await client.end();
  }
}
