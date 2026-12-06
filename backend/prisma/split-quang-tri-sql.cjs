const { createHash } = require('node:crypto');
const { mkdirSync, readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');

const [source, destination] = process.argv.slice(2);
const sql = readFileSync(source, 'utf8');
const payload = sql.match(/^DO \$ssfm_import\$\n[\s\S]+?^\$ssfm_import\$;/m)?.[0];
const farmId = payload?.match(/WHERE id = '([\da-f-]{36})'/i)?.[1];
if (!payload || !farmId || payload.includes('$ssfm_chunk$')) throw new Error('File SQL nguồn không đúng cấu trúc SSFM.');

const chunks = [''];
for (const line of payload.match(/[^\n]*\n|[^\n]+$/g)) {
  if (Buffer.byteLength(line) > 90_000) throw new Error('Một dòng SQL vượt kích thước cho phép.');
  if (Buffer.byteLength(chunks.at(-1)) + Buffer.byteLength(line) > 90_000) chunks.push('');
  chunks[chunks.length - 1] += line;
}
if (chunks.join('') !== payload) throw new Error('Không khôi phục được SQL gốc.');
const checksum = createHash('md5').update(payload, 'utf8').digest('hex');
const schema = `ssfm_stage_${checksum.slice(0, 12)}`;
const table = `${schema}.chunks`;
mkdirSync(destination, { recursive: true });
const save = (name, code) => writeFileSync(join(destination, name), code, { encoding: 'utf8', flag: 'wx' });

chunks.forEach((part, index) => {
  const number = index + 1;
  const setup = index === 0 ? `CREATE SCHEMA IF NOT EXISTS ${schema};
REVOKE ALL ON SCHEMA ${schema} FROM PUBLIC;
CREATE TABLE IF NOT EXISTS ${table} (part integer PRIMARY KEY, body text NOT NULL);
REVOKE ALL ON TABLE ${table} FROM PUBLIC;
` : '';
  save(`${String(number).padStart(2, '0')}-nap-phan.sql`, `-- Phần ${number}/${chunks.length}. Chỉ lưu dữ liệu chờ.
BEGIN;
${setup}INSERT INTO ${table} (part, body) VALUES (${number}, $ssfm_chunk$${part}$ssfm_chunk$)
ON CONFLICT (part) DO UPDATE SET body = EXCLUDED.body;
COMMIT;
SELECT count(*) AS so_phan_da_nhan, ${chunks.length} AS tong_so_phan FROM ${table};
`);
});

save('99-import-that.sql', `-- Chạy riêng sau khi đã chạy đủ ${chunks.length} phần.
BEGIN ISOLATION LEVEL SERIALIZABLE;
SET LOCAL standard_conforming_strings = on;
DO $ssfm_apply$
DECLARE
  payload text;
  part_count integer;
BEGIN
  SELECT count(*), string_agg(body, '' ORDER BY part) INTO part_count, payload FROM ${table};
  IF part_count <> ${chunks.length} OR md5(payload) IS DISTINCT FROM '${checksum}' THEN
    RAISE EXCEPTION 'Các phần SQL chưa đầy đủ hoặc đã bị thay đổi. Chạy lại đúng các file đánh số.';
  END IF;
  EXECUTE payload;
END;
$ssfm_apply$;
DROP TABLE ${table};
DROP SCHEMA ${schema};
COMMIT;

WITH target_ponds AS (
  SELECT id FROM public.ponds
  WHERE "farmId" = '${farmId}' AND name IN ('Ao A1', 'Ao A2', 'Ao A3', 'Ao A4', 'Ao A5', 'Ao A6')
), target_crops AS (
  SELECT id FROM public.crops WHERE "pondId" IN (SELECT id FROM target_ponds)
)
SELECT * FROM (VALUES
  ('Ao', 6, (SELECT count(*) FROM target_ponds)),
  ('Hồ sơ vụ nuôi', 6, (SELECT count(*) FROM target_crops)),
  ('Cữ ăn', 2261, (SELECT count(*) FROM public.feeding_logs WHERE pond_id IN (SELECT id FROM target_ponds))),
  ('Lần đo nước', 646, (SELECT count(*) FROM public.water_quality_records WHERE "pondId" IN (SELECT id FROM target_ponds))),
  ('Bản ghi hao hụt', 323, (SELECT count(*) FROM public.mortality_logs WHERE crop_id IN (SELECT id FROM target_crops))),
  ('Đợt lấy mẫu', 64, (SELECT count(*) FROM public.shrimp_size_samples WHERE pond_id IN (SELECT id FROM target_ponds)))
) AS ket_qua(hang_muc, du_kien, da_nap);
`);
console.log(`${chunks.length} phần dữ liệu + file 99-import-that.sql. MD5 của SQL gốc: ${checksum}`);
