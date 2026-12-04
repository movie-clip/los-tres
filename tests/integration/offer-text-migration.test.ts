import { readFileSync } from 'node:fs';
import path from 'node:path';

import { sql } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { closeDb, getDb } from '@/db/client';
import { offers } from '@/db/schema';

import { insertFeed, insertProduct, insertShop } from '../support/catalogue';
import { resetDatabase } from '../support/db';
import { pgErrorOf } from '../support/pg-error';

beforeEach(resetDatabase);
afterAll(closeDb);

// S7.7 (US-7.7 AC 27, T7.7.1), test target 4: migration 0012_offer_text. The test database already
// applied it on an empty schema, so, as search-migration.test.ts does for 0005, its statements run
// here again against stored rows: inside a transaction that first removes what 0012 added, so the
// "before" state is real, and that is rolled back at the end so no other test sees it. Creation
// times are set by the test, never read from the clock.

const statements = readFileSync(path.resolve(process.cwd(), 'src/db/migrations/0012_offer_text.sql'), 'utf8')
  .split('--> statement-breakpoint')
  .map((statement) => statement.trim())
  .filter((statement) => statement.length > 0);

class Rollback extends Error {}

type Run = (text: string) => Promise<{ rows: Record<string, unknown>[] }>;

async function withinRolledBackTransaction(body: (run: Run) => Promise<void>) {
  await expect(
    getDb().transaction(async (tx) => {
      const run: Run = (text) => tx.execute(sql.raw(text)) as Promise<{ rows: Record<string, unknown>[] }>;
      await body(run);
      throw new Rollback();
    }),
  ).rejects.toBeInstanceOf(Rollback);
}

/** The schema as it was before 0012: no offer text columns, no rule between them. */
async function revertToBefore0012(run: Run) {
  await run('alter table offers drop constraint offers_description_needs_title');
  await run('alter table offers drop column title');
  await run('alter table offers drop column description');
}

const T0 = '2026-10-01T10:00:00.123456Z';
const T1 = '2026-10-02T11:00:00.654321Z';

describe('migration 0012_offer_text (S7.7, AC 27)', () => {
  it('the migrated test database has both nullable columns, with no default, and the rule', async () => {
    const columns = await getDb().execute<{ column_name: string; is_nullable: string; column_default: string | null; data_type: string }>(
      sql`select column_name, is_nullable, column_default, data_type from information_schema.columns
          where table_name = 'offers' and column_name in ('title', 'description') order by column_name`,
    );
    expect(columns.rows).toEqual([
      { column_name: 'description', is_nullable: 'YES', column_default: null, data_type: 'text' },
      { column_name: 'title', is_nullable: 'YES', column_default: null, data_type: 'text' },
    ]);
    const indexes = await getDb().execute<{ indexdef: string }>(
      sql`select indexdef from pg_indexes where tablename = 'offers'`,
    );
    expect(indexes.rows.filter((row) => /title|description/.test(row.indexdef))).toEqual([]);
  });

  it('a description is never stored without its title', async () => {
    const shop = await insertShop();
    const feedId = await insertFeed(shop.id);
    const product = await insertProduct({ slug: 'regla-de-texto' });

    const refused = await pgErrorOf(
      getDb().insert(offers).values({
        productId: product.id,
        feedId,
        externalId: 'sin-titulo',
        priceCents: 1000,
        url: 'https://affiliate.example/never-public',
        priceUpdatedAt: new Date(T0),
        title: null,
        description: 'Descripcion huerfana',
      }),
    );
    expect(refused).toEqual({ code: '23514', constraint: 'offers_description_needs_title' });
  });

  it('backfills each confirmed creating offer from its product, leaves every other offer empty, and writes no product row', async () => {
    await withinRolledBackTransaction(async (run) => {
      await revertToBefore0012(run);
      const shop = (await run(`insert into shops (slug, name, is_approved) values ('tienda-mig', 'Tienda Mig', true) returning id`)).rows[0].id;
      const feed = (
        await run(`insert into feeds (shop_id, source_type, url, is_approved) values (${shop}, 'shop_upload', 'mig.csv', true) returning id`)
      ).rows[0].id;
      const product = async (slug: string, title: string, description: string | null) =>
        (
          await run(
            `insert into products (slug, title, description, created_at) values ('${slug}', '${title}', ${
              description === null ? 'null' : `'${description}'`
            }, '${T0}') returning id`,
          )
        ).rows[0].id;
      const offer = async (productId: unknown, externalId: string, createdAt: string) =>
        (
          await run(
            `insert into offers (product_id, feed_id, external_id, price_cents, url, price_updated_at, created_at)
             values (${productId}, ${feed}, '${externalId}', 1000, 'https://affiliate.example/never-public', '${T0}', '${createdAt}')
             returning id`,
          )
        ).rows[0].id;

      // Confirmed: the lowest-id offer carries the product's creation time; a joiner came later.
      const confirmed = await product('confirmado', 'Titulo confirmado', 'Descripcion confirmada');
      await offer(confirmed, 'creadora', T0);
      await offer(confirmed, 'se-unio', T1);
      // Confirmed, with no description: the title comes, the description stays absent.
      const noDescription = await product('sin-descripcion', 'Titulo sin descripcion', null);
      await offer(noDescription, 'creadora-sin-descripcion', T0);
      // Undecidable: the lowest-id offer's time differs (its creator was deleted, or the product
      // was made outside an import); a later offer with the product's time is not the lowest id.
      const undecidable = await product('indecidible', 'Titulo indecidible', 'Descripcion indecidible');
      await offer(undecidable, 'hora-distinta', T1);
      await offer(undecidable, 'misma-hora-no-primera', T0);
      // A product with no offer at all.
      await product('sin-ofertas', 'Titulo sin ofertas', 'Descripcion sin ofertas');

      const productsBefore = (await run(`select row_to_json(p)::text as row from products p order by id`)).rows;

      for (const statement of statements) await run(statement);

      const text = (
        await run(`select external_id, title, description from offers order by id`)
      ).rows.map((row) => [row.external_id, row.title, row.description]);
      expect(text).toEqual([
        ['creadora', 'Titulo confirmado', 'Descripcion confirmada'],
        ['se-unio', null, null],
        ['creadora-sin-descripcion', 'Titulo sin descripcion', null],
        ['hora-distinta', null, null],
        ['misma-hora-no-primera', null, null],
      ]);
      const productsAfter = (await run(`select row_to_json(p)::text as row from products p order by id`)).rows;
      expect(productsAfter).toEqual(productsBefore);
      expect(productsAfter).toHaveLength(4);
    });
  });

  it('the rolled-back transaction above left the migrated schema in place', async () => {
    const found = await getDb().execute<{ n: number }>(
      sql`select count(*)::int as n from information_schema.columns where table_name = 'offers' and column_name = 'title'`,
    );
    expect(found.rows[0].n).toBe(1);
  });
});
