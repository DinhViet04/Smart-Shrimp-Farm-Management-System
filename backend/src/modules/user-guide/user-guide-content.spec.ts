import { BadRequestException } from '@nestjs/common';
import { GUIDE_SECTION_IDS, parseGuideContent } from './user-guide-content.js';

const article = (id: string) => ({
  id,
  title: `Bài ${id}`,
  purpose: 'Mục đích',
  preparation: 'Chuẩn bị',
  steps: ['Bước 1', 'Bước 2'],
  result: 'Kết quả',
});

function validContent(): any {
  return {
    sections: GUIDE_SECTION_IDS.map((id) => ({ id, title: `Nhóm ${id}`, description: 'Mô tả' })),
    start: Object.fromEntries(GUIDE_SECTION_IDS.map((id) => [id, [{ label: 'Bắt đầu', articleId: 'bai-1' }]])),
    articles: Object.fromEntries(GUIDE_SECTION_IDS.map((id) => [id, [article('bai-1'), article('bai-2')]])),
  };
}

describe('parseGuideContent', () => {
  it('accepts valid content and strips unknown fields', () => {
    const input = validContent();
    input.articles.FARM_MANAGER[0].script = '<script>alert(1)</script>';
    input.extra = true;

    const result = parseGuideContent(input);

    expect(result.articles.FARM_MANAGER[0]).not.toHaveProperty('script');
    expect(result).not.toHaveProperty('extra');
    expect(result.sections.map((s) => s.id)).toEqual([...GUIDE_SECTION_IDS]);
  });

  it('trims text and drops empty optional fields', () => {
    const input = validContent();
    input.articles.FARMER[0].title = '  Ghi cữ ăn  ';
    input.articles.FARMER[0].problem = '   ';

    const result = parseGuideContent(input);

    expect(result.articles.FARMER[0].title).toBe('Ghi cữ ăn');
    expect(result.articles.FARMER[0]).not.toHaveProperty('problem');
  });

  it('rejects a missing section', () => {
    const input = validContent();
    input.sections = input.sections.filter((s: any) => s.id !== 'TECHNICIAN');
    expect(() => parseGuideContent(input)).toThrow(BadRequestException);
  });

  it('rejects an unknown section id', () => {
    const input = validContent();
    input.sections.push({ id: 'HACKER', title: 'x', description: '' });
    expect(() => parseGuideContent(input)).toThrow(BadRequestException);
  });

  it('rejects the removed administrator section', () => {
    const input = validContent();
    input.sections.push({ id: 'ADMIN', title: 'Quản trị viên', description: '' });
    input.articles.ADMIN = [article('bai-1')];
    expect(() => parseGuideContent(input)).toThrow(/nhóm không tồn tại/);
  });

  it('rejects duplicate article ids in one section', () => {
    const input = validContent();
    input.articles.FARM_MANAGER[1].id = 'bai-1';
    expect(() => parseGuideContent(input)).toThrow(/bị trùng/);
  });

  it('rejects a start item pointing at a missing article', () => {
    const input = validContent();
    input.start.FARM_MANAGER = [{ label: 'Mở', articleId: 'khong-co' }];
    expect(() => parseGuideContent(input)).toThrow(/không trỏ tới bài nào/);
  });

  it('rejects an article without steps or with a blank required field', () => {
    const noSteps = validContent();
    noSteps.articles.FARM_MANAGER[0].steps = [];
    expect(() => parseGuideContent(noSteps)).toThrow(BadRequestException);

    const blankTitle = validContent();
    blankTitle.articles.FARM_MANAGER[0].title = '   ';
    expect(() => parseGuideContent(blankTitle)).toThrow(/không được để trống/);
  });

  it('rejects article ids that are not safe slugs', () => {
    const input = validContent();
    input.articles.FARM_MANAGER[0].id = 'Bài 1"><img>';
    expect(() => parseGuideContent(input)).toThrow(BadRequestException);
  });
});
