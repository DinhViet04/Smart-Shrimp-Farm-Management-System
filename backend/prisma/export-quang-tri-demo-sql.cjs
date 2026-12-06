const { writeFileSync } = require('node:fs');
const { randomUUID } = require('node:crypto');
const { Prisma } = require('@prisma/client');
const { parseWorkbook, planImport, startDate } = require('./import-quang-tri-demo.cjs');

const [file, output, farmId, vu1Start, vu2Start, depthMetres] = process.argv.slice(2);
const starts = [startDate(vu1Start), startDate(vu2Start)];
const depth = Number(depthMetres);
if (!file || !output || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(farmId ?? '') ||
    !(depth > 0 && Number.isFinite(depth)) || +starts[0] >= +starts[1] ||
    +starts[1] + 89 * 86_400_000 > Date.now()) {
  throw new Error('Dùng: node export-quang-tri-demo-sql.cjs FILE.xlsx OUTPUT.sql FARM_ID VU1_START VU2_START DEPTH_METRES');
}

const owner = Symbol('farm owner');
const plan = planImport(parseWorkbook(file), starts, depth, { id: farmId, ownerId: owner });
const order = ['Pond', 'Crop', 'Inventory', 'FeedingLog', 'WaterQualityRecord', 'MortalityLog', 'ShrimpSizeSample'];
const quote = (value) => "'" + value.replaceAll("'", "''") + "'";
const identifier = (value) => '"' + value.replaceAll('"', '""') + '"';
const farmFilter = `id = ${quote(farmId)} AND name = 'Trại Quảng Trị' AND "deletedAt" IS NULL`;

function valueSql(value, field) {
  if (value === undefined || value === null) return 'NULL';
  if (value === owner) return 'import_owner_id';
  if (value instanceof Date) return quote(value.toISOString());
  if (field.type === 'Json') return quote(JSON.stringify(value)) + '::jsonb';
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'string') return quote(value);
  throw new Error(`Không hỗ trợ giá trị ${field.name}`);
}

const imports = order.map((name) => {
  const model = Prisma.dmmf.datamodel.models.find((entry) => entry.name === name);
  const key = name[0].toLowerCase() + name.slice(1);
  const timestamp = new Date();
  const rows = plan[key].map((row) => ({
    id: randomUUID(),
    ...row,
    ...(model.fields.some((field) => field.name === 'updatedAt') ? { updatedAt: timestamp } : {}),
  }));
  const names = [...new Set(rows.flatMap(Object.keys))];
  const fields = names.map((name) => {
    const field = model.fields.find((entry) => entry.name === name);
    if (!field) throw new Error(`Không có cột ${model.name}.${name}`);
    return field;
  });
  const table = `public.${identifier(model.dbName ?? model.name)}`;
  const columns = fields.map((field) => identifier(field.dbName ?? field.name));
  const tuples = rows.map((row) => '  (' + fields.map((field) => valueSql(row[field.name], field)).join(', ') + ')');
  return { name, rows, table, insert: `INSERT INTO ${table} (${columns.join(', ')}) VALUES\n${tuples.join(',\n')};` };
});

const sql = [
  '-- SSFM: dữ liệu mẫu của Trại Quảng Trị. Cả hai vụ nhập đầy đủ đến thu hoạch.',
  `-- Ngày thả: ${vu1Start}, ${vu2Start}. Độ sâu: ${depth} m.`,
  'BEGIN ISOLATION LEVEL SERIALIZABLE;',
  'SET LOCAL standard_conforming_strings = on;',
  `DO $ssfm_import$
DECLARE
  import_owner_id text;
BEGIN
  SELECT "ownerId" INTO import_owner_id FROM public.farms WHERE ${farmFilter};
  IF import_owner_id IS NULL THEN
    RAISE EXCEPTION 'Không tìm thấy đúng Trại Quảng Trị đang hoạt động. Kiểm tra Supabase project và ID.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.ponds WHERE "farmId" = ${quote(farmId)}
      AND name IN (${plan.pond.map((row) => quote(row.name)).join(', ')})
  ) OR EXISTS (
    SELECT 1 FROM public.inventories WHERE farm_id = ${quote(farmId)}
      AND item_name IN (${plan.inventory.map((row) => quote(row.itemName)).join(', ')})
  ) THEN
    RAISE EXCEPTION 'Farm đã có ao hoặc mặt hàng trùng. Dừng để giữ dữ liệu hiện có.';
  END IF;`,
  ...imports.map((entry) => entry.insert),
  'END;\n$ssfm_import$;',
  'COMMIT;',
  'SELECT * FROM (VALUES\n' + imports.map(({ table, rows }) =>
    `  (${quote(table.replaceAll('"', ''))}, ${rows.length}, (SELECT count(*) FROM ${table} WHERE id IN (${rows.map((row) => quote(row.id)).join(', ')})))`).join(',\n') +
    '\n) AS result(bang, du_kien, da_nap);',
].join('\n\n') + '\n';

writeFileSync(output, sql, { encoding: 'utf8', flag: 'wx' });
console.log(imports.map(({ name, rows }) => `${name}: ${rows.length}`).join('\n'));
