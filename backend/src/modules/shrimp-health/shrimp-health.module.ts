import { Module } from '@nestjs/common';
import { ShrimpHealthController } from './shrimp-health.controller.js';
import { ShrimpHealthService } from './shrimp-health.service.js';
import { ShrimpTreatmentController } from './shrimp-treatment.controller.js';
import { ShrimpTreatmentService } from './shrimp-treatment.service.js';
import { PrismaModule } from '../../prisma/prisma.module.js';
import { FarmAccessModule } from '../farm-access/farm-access.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';

/**
 * ShrimpHealthModule
 *
 * Encapsulates the shrimp health recording feature (FE-21).
 */
@Module({
  imports: [PrismaModule, FarmAccessModule, NotificationsModule],
  // ShrimpTreatmentController đăng ký TRƯỚC để /shrimp-health/treatments không bị route GET /shrimp-health/:id bắt nhầm
  controllers: [ShrimpTreatmentController, ShrimpHealthController],
  providers: [ShrimpHealthService, ShrimpTreatmentService],
  exports: [ShrimpHealthService, ShrimpTreatmentService],
})
export class ShrimpHealthModule {}
