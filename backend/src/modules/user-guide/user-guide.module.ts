import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module.js';
import { UserGuideController } from './user-guide.controller.js';
import { UserGuideService } from './user-guide.service.js';

@Module({
  imports: [PrismaModule],
  controllers: [UserGuideController],
  providers: [UserGuideService],
})
export class UserGuideModule {}
