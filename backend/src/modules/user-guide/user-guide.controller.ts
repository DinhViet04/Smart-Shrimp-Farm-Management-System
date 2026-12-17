import { Body, Controller, Delete, Get, Put, UseGuards } from '@nestjs/common';
import { IsObject } from 'class-validator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { UserGuideService } from './user-guide.service.js';

export class UpdateUserGuideDto {
  /** Cấu trúc chi tiết được kiểm tra trong parseGuideContent. */
  @IsObject()
  content!: Record<string, unknown>;
}

@Controller('user-guide')
export class UserGuideController {
  constructor(private readonly userGuideService: UserGuideService) {}

  /** Công khai: trang /huong-dan cho khách chưa đăng nhập cũng đọc được. */
  @Get()
  get() {
    return this.userGuideService.get();
  }

  @Put()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  update(@CurrentUser('userId') userId: string, @Body() dto: UpdateUserGuideDto) {
    return this.userGuideService.update(userId, dto.content);
  }

  @Delete()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  reset(@CurrentUser('userId') userId: string) {
    return this.userGuideService.reset(userId);
  }
}
