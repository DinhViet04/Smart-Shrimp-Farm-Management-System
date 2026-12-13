import {
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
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
  SaveUserGuideDto,
  UpdateUserGuideDto,
} from './dto/save-user-guide.dto.js';

const orderBy = [
  { position: 'asc' },
  { title: 'asc' },
  { id: 'asc' },
] satisfies Prisma.UserGuideArticleOrderByWithRelationInput[];

function articleData(dto: SaveUserGuideDto) {
  return {
    ...dto,
    screen: dto.screen || null,
    problem: dto.problem || null,
    example: dto.example || null,
    destination: dto.destination || null,
    sources: dto.sources.map(({ label, url }) => ({ label, url })),
  };
}

@Controller('user-guides')
export class UserGuideController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  listPublished() {
    return this.prisma.userGuideArticle.findMany({
      where: { published: true },
      orderBy,
    });
  }
}

@Controller('admin/user-guides')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
export class AdminUserGuideController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  list() {
    return this.prisma.userGuideArticle.findMany({ orderBy });
  }

  @Post()
  create(@Body() dto: SaveUserGuideDto) {
    return this.prisma.userGuideArticle.create({ data: articleData(dto) });
  }

  @Put(':id')
  async update(@Param('id') id: string, @Body() dto: UpdateUserGuideDto) {
    const { expectedUpdatedAt, ...article } = dto;
    try {
      return await this.prisma.userGuideArticle.update({
        where: {
          id,
          ...(expectedUpdatedAt && { updatedAt: new Date(expectedUpdatedAt) }),
        },
        data: articleData(article),
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2025'
      ) {
        if (expectedUpdatedAt) {
          throw new ConflictException(
            'Bài hướng dẫn vừa thay đổi. Hãy mở lại bài để xem nội dung mới.',
          );
        }
        throw new NotFoundException('Bài hướng dẫn không còn tồn tại.');
      }
      throw error;
    }
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@Param('id') id: string) {
    const { count } = await this.prisma.userGuideArticle.deleteMany({
      where: { id },
    });
    if (!count) throw new NotFoundException('Bài hướng dẫn không còn tồn tại.');
  }
}
