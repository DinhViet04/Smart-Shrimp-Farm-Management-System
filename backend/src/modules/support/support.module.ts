import { Module } from '@nestjs/common';
import { SupportController } from './support.controller.js';
import { SupportService } from './support.service.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import {
  AdminUserGuideController,
  UserGuideController,
} from './user-guide.controller.js';
import {
  AdminSupportPublicationsController,
  PublicSupportNewsController,
} from './support-publications.controller.js';

@Module({
  imports: [NotificationsModule],
  controllers: [
    SupportController,
    UserGuideController,
    AdminUserGuideController,
    AdminSupportPublicationsController,
    PublicSupportNewsController,
  ],
  providers: [SupportService],
})
export class SupportModule {}
