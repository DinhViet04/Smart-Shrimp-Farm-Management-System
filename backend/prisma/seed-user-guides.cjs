const fs = require('fs');
const path = require('path');

const MIGRATION_PATH = path.join(
  __dirname,
  'migrations',
  '20261213103000_add_managed_user_guides',
  'migration.sql',
);

const START_MARKER = '$guide_articles$[';
const END_MARKER = ']$guide_articles$::jsonb';

/**
 * Đọc danh sách bài Hướng dẫn sử dụng mặc định từ file migration PR #79.
 * Dùng chung một nguồn duy nhất để không nhân đôi ~75KB JSON.
 */
function loadDefaultUserGuideArticles() {
  if (!fs.existsSync(MIGRATION_PATH)) {
    throw new Error(`Không tìm thấy file migration hướng dẫn: ${MIGRATION_PATH}`);
  }
  const sql = fs.readFileSync(MIGRATION_PATH, 'utf8');
  const startIdx = sql.indexOf(START_MARKER);
  const endIdx = sql.indexOf(END_MARKER);
  if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) {
    throw new Error('Không tìm thấy khối dữ liệu $guide_articles$ trong migration.sql');
  }
  const jsonText = sql.slice(startIdx + START_MARKER.length - 1, endIdx + 1);
  const parsed = JSON.parse(jsonText);
  if (!Array.isArray(parsed)) {
    throw new Error('Dữ liệu $guide_articles$ không phải mảng JSON hợp lệ');
  }
  return parsed.map((item) => ({
    id: String(item.id),
    section: item.section,
    title: String(item.title),
    purpose: String(item.purpose),
    screen: item.screen ?? null,
    preparation: String(item.preparation),
    steps: Array.isArray(item.steps) ? item.steps.map(String) : [],
    result: String(item.result),
    problem: item.problem ?? null,
    example: item.example ?? null,
    destination: item.destination ?? null,
    sources: Array.isArray(item.sources) ? item.sources : [],
    position: Number.isFinite(Number(item.position)) ? Number(item.position) : 1,
    published: Boolean(item.published),
  }));
}

/**
 * Nạp bài Hướng dẫn sử dụng mặc định theo cơ chế idempotent (skipDuplicates: true):
 * chỉ thêm những bài chưa tồn tại, KHÔNG ghi đè bài mà Quản trị viên đã chỉnh sửa.
 */
async function seedUserGuides(prisma) {
  const articles = loadDefaultUserGuideArticles();
  if (articles.length === 0) return { total: 0, inserted: 0 };

  const result = await prisma.userGuideArticle.createMany({
    data: articles,
    skipDuplicates: true,
  });

  return { total: articles.length, inserted: result.count };
}

module.exports = { loadDefaultUserGuideArticles, seedUserGuides };

if (require.main === module) {
  require('dotenv/config');
  const { PrismaClient } = require('@prisma/client');
  const { PrismaPg } = require('@prisma/adapter-pg');

  const connectionString = process.env.DIRECT_URL ?? process.env.DATABASE_URL;
  if (!connectionString) {
    console.error('Thiếu biến môi trường DIRECT_URL hoặc DATABASE_URL');
    process.exit(1);
  }

  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString }),
  });

  seedUserGuides(prisma)
    .then(({ total, inserted }) => {
      console.log(`Seeded user_guide_articles: ${inserted} bài mới (tổng mặc định ${total} bài).`);
    })
    .catch((error) => {
      console.error('Lỗi seed user_guide_articles:', error);
      process.exitCode = 1;
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}

