import {
  BadRequestException,
  Body,
  Controller,
  FileTypeValidator,
  Get,
  Header,
  Param,
  Patch,
  Post,
  Query,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { CreateSupportTicketDto } from './dto/create-support-ticket.dto.js';
import { UpdateSupportTicketDto } from './dto/update-support-ticket.dto.js';
import { GetSupportTicketsQueryDto } from './dto/get-support-tickets-query.dto.js';
import { SupportService } from './support.service.js';

@Controller('support-tickets')
@UseGuards(JwtAuthGuard, RolesGuard)
export class SupportController {
  constructor(private readonly supportService: SupportService) {}

  @Get()
  @Roles('ADMIN', 'FARM_MANAGER', 'TECHNICIAN', 'FARMER')
  findAll(
    @CurrentUser('userId') userId: string,
    @CurrentUser('role') role: string,
    @Query() query: GetSupportTicketsQueryDto,
  ) {
    return this.supportService.findAll(userId, role, query);
  }

  @Post()
  @Roles('FARM_MANAGER', 'TECHNICIAN', 'FARMER')
  @UseInterceptors(
    FileInterceptor('image', {
      limits: { fileSize: 5 * 1024 * 1024, fields: 5, fieldSize: 32 * 1024 },
    }),
  )
  async create(
    @CurrentUser('userId') userId: string,
    @Body() dto: CreateSupportTicketDto,
    @UploadedFile() image?: { mimetype: string; buffer: Buffer; size: number },
  ) {
    if (image) {
      const allowed = ['image/jpeg', 'image/png', 'image/webp'];
      if (
        !allowed.includes(image.mimetype) ||
        !(await new FileTypeValidator({ fileType: image.mimetype }).isValid(
          image,
        ))
      ) {
        throw new BadRequestException(
          'Ảnh đính kèm phải ở định dạng JPG, PNG hoặc WebP.',
        );
      }
    }
    return this.supportService.create(
      dto,
      userId,
      image && {
        contentType: image.mimetype,
        content: new Uint8Array(image.buffer),
      },
    );
  }

  @Get(':id/attachment')
  @Roles('ADMIN', 'FARM_MANAGER', 'TECHNICIAN', 'FARMER')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async getAttachment(
    @Param('id') id: string,
    @CurrentUser('userId') userId: string,
    @CurrentUser('role') role: string,
  ) {
    const attachment = await this.supportService.getAttachment(
      id,
      userId,
      role,
    );
    return new StreamableFile(attachment.content, {
      type: attachment.contentType,
    });
  }

  @Patch(':id')
  @Roles('ADMIN')
  update(
    @Param('id') id: string,
    @CurrentUser('userId') adminId: string,
    @Body() dto: UpdateSupportTicketDto,
  ) {
    return this.supportService.update(id, dto, adminId);
  }
}
