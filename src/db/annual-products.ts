import { isDeepStrictEqual } from 'node:util';
import { and, eq, sql } from 'drizzle-orm';
import type { Database } from './client';
import type { AnnualPlanInput } from './annual-plan';
import { courseProduct as product, productVersion as version } from './schema';
import { readTaxonomy } from './taxonomy-store';
import { annualKind } from './content-config-values';
import { courseName } from '../data/course-names';

// 只公开选课所需的已保存版本，包含尚未上线的课程。草稿、报价及师资留在产品目录。
export async function annualProducts(db: Database) {
  const rows = await db
    .select({
      id: product.id,
      year: product.year,
      revision: product.revision,
      series: sql<string>`${version.snapshot}->>'series'`,
      format: sql<string>`${version.snapshot}->>'format'`,
      classes: sql<
        string[]
      >`coalesce((select jsonb_agg(item->>'name') from jsonb_array_elements(${version.body}->'runs') item),'[]'::jsonb)`,
    })
    .from(product)
    .innerJoin(version, and(eq(version.productId, product.id), eq(version.revision, product.revision)))
    .where(eq(product.archived, false))
    .orderBy(product.code);
  return rows.map(({ series, format, ...row }) => ({
    ...row,
    series: courseName(series),
    format,
    name: courseName(series) + ' ' + format,
  }));
}
export async function validAnnualTargets(
  db: Database,
  input: AnnualPlanInput,
  subjectName: string | null,
  existing?: AnnualPlanInput['productTargets'],
) {
  if (!input.promotionKind) return !input.productTargets?.length;
  const type = (await readTaxonomy(db)).subjectCategories.find(
    (t) => t.subjectId === input.subjectId && t.id === input.categoryId,
  );
  if (!type || annualKind(type) !== input.promotionKind) return false;
  const selected = input.productTargets ?? [];
  if (!selected.length) return true;
  if (input.promotionKind !== 'h' || new Set(selected.map((p) => p.id)).size !== selected.length) return false;
  const options = await annualProducts(db);
  return selected.every((t) => {
    // 已绑定的历史版本可随规划保留。新选产品或更换班别时核对当前目录。
    if (existing?.some((old) => isDeepStrictEqual(old, t))) return true;
    const p = options.find((o) => o.id === t.id);
    return (
      p &&
      p.series === subjectName &&
      p.revision === t.revision &&
      p.year === t.year &&
      p.name === t.name &&
      new Set(t.classes).size === t.classes.length &&
      t.classes.every((name) => p.classes.includes(name))
    );
  });
}
