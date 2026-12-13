import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Header,
  NotFoundException,
  Param,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import {
  PublishSupportNewsDto,
  SupplementGuideDto,
} from './dto/publish-support-reply.dto.js';

@Controller('support-news')
export class PublicSupportNewsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async list() {
    const news = await this.prisma.supportNews.findMany({
      orderBy: [{ publishedAt: 'desc' }, { id: 'desc' }],
      select: {
        id: true,
        title: true,
        content: true,
        publishedAt: true,
        guideArticle: { select: { id: true, section: true, published: true } },
      },
    });
    return news.map(({ guideArticle, ...post }) => ({
      ...post,
      guide: guideArticle?.published
        ? { id: guideArticle.id, section: guideArticle.section }
        : null,
    }));
  }
}

@Controller('admin/support-tickets/:ticketId')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
export class AdminSupportPublicationsController {
  constructor(private readonly prisma: PrismaService) {}

  @Post('guide-supplement')
  supplementGuide(
    @Param('ticketId') ticketId: string,
    @Body() dto: SupplementGuideDto,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await this.requireReply(tx, ticketId);
      const guide = await tx.userGuideArticle.findUnique({
        where: { id: dto.articleId },
        select: { problem: true, updatedAt: true },
      });
      if (!guide)
        throw new NotFoundException('Bài hướng dẫn không còn tồn tại.');
      if (
        guide.updatedAt.getTime() !== new Date(dto.guideUpdatedAt).getTime()
      ) {
        throw new ConflictException(
          'Bài hướng dẫn vừa thay đổi. Hãy tải lại trước khi bổ sung.',
        );
      }
      const problem = [guide.problem?.trim(), dto.content]
        .filter(Boolean)
        .join('\n\n');
      if (Array.from(problem).length > 3000) {
        throw new BadRequestException(
          'Phần Khi gặp vướng mắc tối đa 3.000 ký tự. Hãy rút gọn nội dung bổ sung.',
        );
      }
      const { count } = await tx.userGuideArticle.updateMany({
        where: { id: dto.articleId, updatedAt: guide.updatedAt },
        data: { problem },
      });
      if (!count)
        throw new ConflictException(
          'Bài hướng dẫn vừa thay đổi. Hãy tải lại trước khi bổ sung.',
        );
      return { id: dto.articleId };
    });
  }

  @Get('news')
  @Header('Cache-Control', 'no-store')
  async getNews(@Param('ticketId') ticketId: string) {
    return {
      news: await this.prisma.supportNews.findUnique({
        where: { sourceTicketId: ticketId },
      }),
    };
  }

  @Put('news')
  async publishNews(
    @Param('ticketId') ticketId: string,
    @Body() dto: PublishSupportNewsDto,
  ) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        await this.requireReply(tx, ticketId);
        const guideArticleId = dto.guideArticleId ?? null;
        if (
          guideArticleId &&
          !(await tx.userGuideArticle.findFirst({
            where: { id: guideArticleId, published: true },
            select: { id: true },
          }))
        ) {
          throw new BadRequestException(
            'Hãy chọn bài hướng dẫn đang hiển thị.',
          );
        }
        const content = {
          title: dto.title,
          content: dto.content,
          guideArticleId,
        };
        return tx.supportNews.upsert({
          where: { sourceTicketId: ticketId },
          create: { ...content, sourceTicketId: ticketId },
          update: content,
        });
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2003'
      ) {
        throw new ConflictException(
          'Yêu cầu hoặc bài liên kết vừa thay đổi. Hãy tải lại và thử lại.',
        );
      }
      throw error;
    }
  }

  private async requireReply(tx: Prisma.TransactionClient, id: string) {
    const ticket = await tx.supportTicket.findUnique({
      where: { id },
      select: { resolution: true },
    });
    if (!ticket) throw new NotFoundException('Không tìm thấy yêu cầu hỗ trợ.');
    if (!ticket.resolution?.trim()) {
      throw new BadRequestException(
        'Hãy gửi phản hồi cho người yêu cầu trước.',
      );
    }
  }
}
