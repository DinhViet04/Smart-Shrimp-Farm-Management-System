import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { AccountDeletionService } from './account-deletion.service.js';
import { RequestAccountDeletionDto } from './request-account-deletion.dto.js';

@Controller('account/deletion')
@UseGuards(JwtAuthGuard)
export class AccountDeletionController {
  constructor(private readonly accountDeletion: AccountDeletionService) {}

  /** Kiểm tra trước: có bị chặn không (đang sở hữu trang trại, workspace, admin cuối…). */
  @Get()
  getStatus(@CurrentUser('userId') userId: string) {
    return this.accountDeletion.getDeletionStatus(userId);
  }

  /** Gửi yêu cầu xoá: đăng xuất mọi thiết bị, xoá vĩnh viễn sau thời gian chờ. */
  @Post()
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 15 * 60_000 } })
  request(
    @CurrentUser('userId') userId: string,
    @Body() dto: RequestAccountDeletionDto,
  ) {
    return this.accountDeletion.requestDeletion(userId, dto);
  }
}
