import { BadRequestException } from '@nestjs/common';

/**
 * Các nhóm hướng dẫn cố định: Tổng quan + một nhóm cho mỗi vai trò làm việc tại trại.
 * Không có nhóm Quản trị viên. Admin chỉ sửa nội dung, không thêm/xoá nhóm.
 */
export const GUIDE_SECTION_IDS = [
  'overview',
  'FARM_MANAGER',
  'TECHNICIAN',
  'FARMER',
] as const;
export type GuideSectionId = (typeof GUIDE_SECTION_IDS)[number];

export interface GuideSectionInfo {
  id: GuideSectionId;
  title: string;
  description: string;
}

export interface GuideStartItem {
  label: string;
  articleId: string;
}

export interface GuideArticle {
  id: string;
  title: string;
  purpose: string;
  screen?: string;
  preparation: string;
  steps: string[];
  result: string;
  problem?: string;
  example?: string;
  destination?: string;
}

export interface GuideContent {
  sections: GuideSectionInfo[];
  start: Record<GuideSectionId, GuideStartItem[]>;
  articles: Record<GuideSectionId, GuideArticle[]>;
}

const ARTICLE_ID = /^[a-z0-9][a-z0-9-]{0,59}$/;
const MAX_ARTICLES_PER_SECTION = 60;
const MAX_START_ITEMS = 10;
const MAX_STEPS = 25;
const SHORT = 200;
const LONG = 2000;

function fail(path: string, message: string): never {
  throw new BadRequestException(`Hướng dẫn không hợp lệ tại "${path}": ${message}`);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requiredText(value: unknown, path: string, max: number): string {
  if (typeof value !== 'string') fail(path, 'phải là chuỗi');
  const text = value.trim();
  if (!text) fail(path, 'không được để trống');
  if (text.length > max) fail(path, `tối đa ${max} ký tự`);
  return text;
}

function optionalText(value: unknown, path: string, max: number): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') fail(path, 'phải là chuỗi');
  const text = value.trim();
  if (!text) return undefined;
  if (text.length > max) fail(path, `tối đa ${max} ký tự`);
  return text;
}

function parseArticle(value: unknown, path: string): GuideArticle {
  if (!isRecord(value)) fail(path, 'phải là đối tượng');
  if (typeof value.id !== 'string' || !ARTICLE_ID.test(value.id)) {
    fail(`${path}.id`, 'chỉ gồm chữ thường không dấu, số và dấu gạch ngang');
  }
  if (!Array.isArray(value.steps) || value.steps.length === 0) {
    fail(`${path}.steps`, 'cần ít nhất một bước');
  }
  if (value.steps.length > MAX_STEPS) fail(`${path}.steps`, `tối đa ${MAX_STEPS} bước`);

  const article: GuideArticle = {
    id: value.id,
    title: requiredText(value.title, `${path}.title`, SHORT),
    purpose: requiredText(value.purpose, `${path}.purpose`, LONG),
    preparation: requiredText(value.preparation, `${path}.preparation`, LONG),
    steps: value.steps.map((step, i) => requiredText(step, `${path}.steps[${i}]`, LONG)),
    result: requiredText(value.result, `${path}.result`, LONG),
  };
  const screen = optionalText(value.screen, `${path}.screen`, SHORT);
  const problem = optionalText(value.problem, `${path}.problem`, LONG);
  const example = optionalText(value.example, `${path}.example`, LONG);
  const destination = optionalText(value.destination, `${path}.destination`, 100);
  if (screen) article.screen = screen;
  if (problem) article.problem = problem;
  if (example) article.example = example;
  if (destination) article.destination = destination;
  return article;
}

/**
 * Kiểm tra và chuẩn hoá nội dung hướng dẫn do Admin gửi lên.
 * Dựng lại đối tượng mới từ các trường đã biết nên mọi trường lạ đều bị loại bỏ.
 */
export function parseGuideContent(input: unknown): GuideContent {
  if (!isRecord(input)) fail('content', 'phải là đối tượng');
  if (!Array.isArray(input.sections)) fail('sections', 'phải là danh sách');
  if (!isRecord(input.start)) fail('start', 'phải là đối tượng');
  if (!isRecord(input.articles)) fail('articles', 'phải là đối tượng');

  const sectionById = new Map<string, Record<string, unknown>>();
  input.sections.forEach((section, i) => {
    if (!isRecord(section) || typeof section.id !== 'string') fail(`sections[${i}]`, 'thiếu id');
    if (!(GUIDE_SECTION_IDS as readonly string[]).includes(section.id)) {
      fail(`sections[${i}].id`, 'nhóm không tồn tại');
    }
    if (sectionById.has(section.id)) fail(`sections[${i}].id`, 'bị trùng');
    sectionById.set(section.id, section);
  });

  const sections: GuideSectionInfo[] = [];
  const start = {} as GuideContent['start'];
  const articles = {} as GuideContent['articles'];

  for (const id of GUIDE_SECTION_IDS) {
    const section = sectionById.get(id);
    if (!section) fail('sections', `thiếu nhóm ${id}`);
    sections.push({
      id,
      title: requiredText(section.title, `sections.${id}.title`, 80),
      description: optionalText(section.description, `sections.${id}.description`, 500) ?? '',
    });

    const rawArticles = input.articles[id];
    if (!Array.isArray(rawArticles) || rawArticles.length === 0) {
      fail(`articles.${id}`, 'cần ít nhất một bài hướng dẫn');
    }
    if (rawArticles.length > MAX_ARTICLES_PER_SECTION) {
      fail(`articles.${id}`, `tối đa ${MAX_ARTICLES_PER_SECTION} bài`);
    }
    const parsed = rawArticles.map((a, i) => parseArticle(a, `articles.${id}[${i}]`));
    const ids = new Set<string>();
    parsed.forEach((a, i) => {
      if (ids.has(a.id)) fail(`articles.${id}[${i}].id`, 'bị trùng trong cùng nhóm');
      ids.add(a.id);
    });
    articles[id] = parsed;

    const rawStart = input.start[id] ?? [];
    if (!Array.isArray(rawStart)) fail(`start.${id}`, 'phải là danh sách');
    if (rawStart.length > MAX_START_ITEMS) fail(`start.${id}`, `tối đa ${MAX_START_ITEMS} mục`);
    start[id] = rawStart.map((item, i) => {
      const path = `start.${id}[${i}]`;
      if (!isRecord(item)) fail(path, 'phải là đối tượng');
      const articleId = requiredText(item.articleId, `${path}.articleId`, 60);
      if (!ids.has(articleId)) fail(`${path}.articleId`, 'không trỏ tới bài nào trong nhóm');
      return { label: requiredText(item.label, `${path}.label`, 100), articleId };
    });
  }

  return { sections, start, articles };
}
