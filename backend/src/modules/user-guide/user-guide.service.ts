import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service.js';
import { parseGuideContent } from './user-guide-content.js';

const GUIDE_KEY = 'default';

@Injectable()
export class UserGuideService {
  constructor(private readonly prisma: PrismaService) {}

  /** Nội dung đã chỉnh sửa, hoặc content = null nếu đang dùng nội dung mặc định. */
  async get() {
    const row = await this.prisma.userGuide.findUnique({ where: { key: GUIDE_KEY } });
    if (!row) return { content: null, updatedAt: null, updatedBy: null };

    const editor = row.updatedById
      ? await this.prisma.user.findUnique({
          where: { id: row.updatedById },
          select: { fullName: true },
        })
      : null;
    return {
      content: row.content,
      updatedAt: row.updatedAt,
      updatedBy: editor?.fullName ?? null,
    };
  }

  async update(actorId: string, input: unknown) {
    const content = parseGuideContent(input);
    const json = content as unknown as Prisma.InputJsonValue;
    const articleCount = Object.values(content.articles).reduce((sum, list) => sum + list.length, 0);

    await this.prisma.$transaction(async (tx) => {
      await tx.userGuide.upsert({
        where: { key: GUIDE_KEY },
        create: { key: GUIDE_KEY, content: json, updatedById: actorId },
        update: { content: json, updatedById: actorId },
      });
      await tx.adminAuditLog.create({
        data: {
          actorId,
          action: 'USER_GUIDE_UPDATED',
          targetType: 'USER_GUIDE',
          targetId: GUIDE_KEY,
          details: { articleCount },
        },
      });
    });
    return this.get();
  }

  /** Xoá bản đã chỉnh sửa để quay về nội dung mặc định trong mã nguồn. */
  async reset(actorId: string) {
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.userGuide.deleteMany({ where: { key: GUIDE_KEY } });
      if (count === 0) return;
      await tx.adminAuditLog.create({
        data: {
          actorId,
          action: 'USER_GUIDE_RESET',
          targetType: 'USER_GUIDE',
          targetId: GUIDE_KEY,
        },
      });
    });
    return this.get();
  }
}
