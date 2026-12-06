const { parseArgs } = require('node:util');
const { randomUUID } = require('node:crypto');
const XLSX = require('xlsx');

const farmName = 'Trại Quảng Trị';
const dayMs = 86_400_000;
const ponds = [
  ['A1', 'Uong', 0, 1, 20],
  ['A2', 'Nuoi', 0, 21, 90, 'A1'],
  ['A3', 'Nuoi', 0, 21, 90, 'A1'],
  ['A4', 'Uong', 1, 1, 17],
  ['A5', 'Nuoi', 1, 18, 90, 'A4'],
  ['A6', 'Nuoi', 1, 18, 90, 'A4'],
];
const sessions = ['06:00', '08:30', '11:00', '13:30', '16:00', '18:30', '21:00'];

function check(ok, message) {
  if (!ok) throw new Error(message);
}

function number(value, label) {
  check(typeof value === 'number' && Number.isFinite(value) && value >= 0, `Giá trị không hợp lệ: ${label}`);
  return value;
}

function startDate(value) {
  check(/^\d{4}-\d{2}-\d{2}$/.test(value ?? ''), 'Ngày thả giống phải có dạng YYYY-MM-DD.');
  const result = new Date(`${value}T00:00:00.000Z`);
  check(Number.isFinite(+result) && result.toISOString().slice(0, 10) === value, 'Ngày thả giống không hợp lệ.');
  return result;
}

function parseWorkbook(file) {
  const workbook = XLSX.readFile(file);
  const rows = (name, offset) => {
    check(workbook.Sheets[name], `Thiếu sheet ${name}`);
    return XLSX.utils.sheet_to_json(workbook.Sheets[name], { header: 1, defval: null }).slice(offset);
  };
  const daily = new Map(ponds.map(([code, sheet, , first, last]) => {
    const records = rows(`Ao_${code}_${sheet}`, 3).filter((r) => Number.isInteger(r[0]));
    check(records.length === last - first + 1, `Sai số ngày ở ao ${code}`);
    records.forEach((r, i) => {
      check(r[0] === first + i && r[1] === `Ao ${code}`, `Sai ao hoặc DOC ở ${code}`);
      for (const col of [3, 4, 7, ...Array.from({ length: 9 }, (_, n) => n + 11), ...Array.from({ length: 10 }, (_, n) => n + 24)]) {
        number(r[col], `${code} DOC ${r[0]}, cột ${col + 1}`);
      }
      check(r[3] > r[4] && r[7] > 0 && r[11] > 0 && typeof r[10] === 'string' && r[10].trim(), `Thiếu dữ liệu ở ${code} DOC ${r[0]}`);
    });
    return [code, records];
  }));
  const casts = new Map();
  for (const r of rows('Chi_Tiet_5_Me_Chai_5_Ngay', 4)) {
    const match = /^Mẻ ([1-5])$/.exec(String(r[4]));
    if (!match) continue;
    const code = String(r[1]).replace(/^Ao /, '');
    check(daily.get(code)?.some((row) => row[0] === r[3]), `Mẫu ngoài phạm vi ao/DOC: ${code} ${r[3]}`);
    const key = `${code}/${r[3]}`;
    const group = casts.get(key) ?? new Map();
    check(!group.has(match[1]) && r[6] > 0 && Number.isInteger(r[7]) && r[7] > 0 && r[8] > 0, `Mẻ chài không hợp lệ: ${key}`);
    group.set(match[1], { area: number(r[6], key), count: number(r[7], key), weightGram: number(r[8], key), note: r[5] ?? undefined });
    casts.set(key, group);
  }
  check(casts.size === 64, 'Không tìm thấy đủ 64 đợt lấy mẫu.');
  for (const [key, group] of casts) {
    check(group.size === 5 && new Set([...group.values()].map((cast) => cast.area)).size === 1, `Đợt lấy mẫu không đủ 5 mẻ cùng diện tích: ${key}`);
  }
  return { daily, casts };
}

const round = (value, places = 2) => Number(value.toFixed(places));

function planImport({ daily, casts }, starts, depth, farm) {
  const ids = new Map(ponds.map(([code]) => [code, { pond: randomUUID(), crop: randomUUID() }]));
  const products = new Map();
  const data = { pond: [], crop: [], feedingLog: [], waterQualityRecord: [], mortalityLog: [], shrimpSizeSample: [] };
  for (const [code, , season, first, last, parent] of ponds) {
    const date = (doc) => new Date(+starts[season] + (doc - 1) * dayMs);
    const { pond: pondId, crop: cropId } = ids.get(code);
    const records = daily.get(code);
    const initial = records[0][3];
    const final = records.at(-1);
    const harvested = final[3] - final[4];
    const dailyFeedKg = (record) => record.slice(13, 20).reduce((sum, amount) => sum + amount, 0);
    const harvestFeedKg = round(records.reduce((sum, record) => sum + dailyFeedKg(record), 0));
    const harvestFeedCost = Math.round(records.reduce((sum, record) => sum + dailyFeedKg(record) * record[12], 0));
    const transferCount = parent ? null : ponds.filter((p) => p[5] === code).reduce((sum, [child]) => sum + daily.get(child)[0][3], 0);
    check(parent || transferCount <= initial, `Số tôm tách ao lớn hơn số thả ban đầu: ${code}`);
    data.pond.push({ id: pondId, name: `Ao ${code}`, areaSize: 2000, depth, farmId: farm.id });
    data.crop.push({
      id: cropId, pondId, status: 'HARVESTED', stage: parent ? 'COMMERCIAL' : 'NURSERY',
      startDate: date(parent ? first - 1 : first), initialShrimpCount: initial, harvestFeedKg, harvestFeedCost,
      ...(parent ? {
        parentCropId: ids.get(parent).crop, actualHarvestDate: date(last), actualHarvestCount: harvested,
        actualHarvestKg: round(harvested * final[7] / 1000), actualHarvestSize: Math.round(1000 / final[7]),
        actualHarvestSurvivalRate: round(harvested / initial * 100), harvestNote: final[35] ?? undefined,
      } : {
        transferDate: date(last), actualNurseryHarvest: transferCount, nurserySurvivalRate: round(transferCount / initial * 100),
        transferSize: Math.round(1000 / final[7]), splitNote: final[35] ?? undefined,
      }),
    });
    for (const r of records) {
      const recordDate = date(r[0]);
      const itemName = r[10].trim();
      const pricePerPackage = round(r[11] * r[12]);
      if (!products.has(itemName)) products.set(itemName, {
        id: randomUUID(), itemName, farmId: farm.id, category: 'FEED', unit: 'kg', quantity: 0,
        packageType: 'bao', weightPerPkg: r[11], pricePerPackage,
        description: 'Danh mục thức ăn từ dữ liệu demo. Không có số dư tồn kho được xác nhận.',
      });
      const product = products.get(itemName);
      check(product.weightPerPkg === r[11] && product.pricePerPackage === pricePerPackage, `Khác quy cách hoặc đơn giá: ${itemName}`);
      for (const [index, feedingTime] of sessions.entries()) {
        if (r[13 + index] <= 0) continue;
        data.feedingLog.push({ farmId: farm.id, pondId, cropId, feedProductId: product.id, feedingDate: recordDate,
          feedingSession: `SESSION_${index + 1}`, feedingTime, feedAmount: r[13 + index], feedingMethod: 'MANUAL',
          feedingStatus: 'COMPLETED', createdBy: farm.ownerId });
      }
      if (r[4] > 0) data.mortalityLog.push({ cropId, recordedDate: recordDate, deadQuantityPcs: r[4], createdBy: farm.ownerId });
      for (const [i, hour] of [7, 14].entries()) {
        data.waterQualityRecord.push({ pondId, recordTime: new Date(+recordDate + (hour - 7) * 3_600_000),
          ph: r[24 + i], dissolvedOxygen: r[26 + i], temperature: r[28 + i], alkalinity: r[30],
          salinity: r[31], nh3: r[32], no2: r[33], createdBy: farm.ownerId,
          note: i === 0 ? [r[34], r[35], r[36]].filter(Boolean).join(' · ') || undefined : undefined });
      }
      const group = casts.get(`${code}/${r[0]}`);
      if (!group) continue;
      const entries = [...group.values()];
      const sampleCount = entries.reduce((sum, cast) => sum + cast.count, 0);
      const sampleWeightGram = entries.reduce((sum, cast) => sum + cast.weightGram, 0);
      const abw = sampleWeightGram / sampleCount;
      const estimatedTotalShrimp = Math.round(sampleCount / (5 * entries[0].area) * 2000);
      data.shrimpSizeSample.push({ pondId, samplingDate: recordDate, doc: parent ? r[0] - first + 1 : r[0],
        sampleCount, sampleWeightGram: round(sampleWeightGram), abwGram: round(abw), sizePerKg: round(1000 / abw),
        netAreaSqM: entries[0].area, castDetails: JSON.stringify(entries.map(({ area, ...cast }) => cast)),
        estimatedTotalShrimp, estimatedBiomassKg: round(estimatedTotalShrimp * abw / 1000), createdBy: farm.ownerId });
    }
  }
  return { ...data, inventory: [...products.values()] };
}

async function main() {
  const { values } = parseArgs({ options: {
    file: { type: 'string' }, 'vu1-start': { type: 'string' }, 'vu2-start': { type: 'string' },
    depth: { type: 'string' }, 'farm-id': { type: 'string' }, apply: { type: 'boolean' },
  } });
  check(values.file, 'Cần --file <đường dẫn .xlsx>.');
  const starts = [startDate(values['vu1-start']), startDate(values['vu2-start'])];
  check(+starts[0] < +starts[1], 'Vụ 2 phải bắt đầu sau vụ 1.');
  check(starts.every((date) => +date + 89 * dayMs <= Date.now()), 'File chứa dữ liệu thu hoạch ngày 90. Chọn ngày thả để ngày 90 không nằm trong tương lai.');
  const depth = Number(values.depth);
  check(Number.isFinite(depth) && depth > 0, 'Cần --depth <độ sâu ao, mét>.');
  const workbook = parseWorkbook(values.file);
  const data = planImport(workbook, starts, depth, { id: 'preview', ownerId: 'preview' });
  const counts = Object.fromEntries(Object.entries(data).map(([name, rows]) => [name, rows.length]));
  console.log({ farmName, mode: values.apply ? 'apply' : 'dry-run', counts });
  if (!values.apply) return;

  check(values['farm-id'] && process.env.DATABASE_URL, 'Cần --farm-id và DATABASE_URL khi ghi thật.');
  const { PrismaClient } = require('@prisma/client');
  const { PrismaPg } = require('@prisma/adapter-pg');
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
  try {
    await prisma.$transaction(async (tx) => {
      const farm = await tx.farm.findUnique({
        where: { id: values['farm-id'] }, select: { id: true, name: true, ownerId: true, deletedAt: true },
      });
      check(farm?.name === farmName && !farm.deletedAt, `ID phải thuộc farm đang hoạt động tên "${farmName}".`);
      const plan = planImport(workbook, starts, depth, farm);
      const [existingPonds, existingItems] = await Promise.all([
        tx.pond.count({ where: { farmId: farm.id, name: { in: plan.pond.map((item) => item.name) } } }),
        tx.inventory.count({ where: { farmId: farm.id, itemName: { in: plan.inventory.map((item) => item.itemName) } } }),
      ]);
      check(!existingPonds && !existingItems, 'Farm đã có ao hoặc mặt hàng trùng. Dừng import để giữ dữ liệu hiện có.');
      for (const model of ['pond', 'crop', 'inventory', 'feedingLog', 'waterQualityRecord', 'mortalityLog', 'shrimpSizeSample']) {
        const result = await tx[model].createMany({ data: plan[model] });
        check(result.count === counts[model], `Ghi thiếu bản ghi ${model}.`);
      }
    }, { timeout: 120_000, isolationLevel: 'Serializable' });
    console.log('Import thành công.', counts);
  } finally {
    await prisma.$disconnect();
  }
}

module.exports = { parseWorkbook, planImport, startDate };

if (require.main === module) {
  main().catch((error) => {
    console.error(error.code ? `Import thất bại: ${error.code}` : error.message);
    process.exitCode = 1;
  });
}
