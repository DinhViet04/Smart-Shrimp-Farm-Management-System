import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { UsersModule } from './modules/users/users.module.js';
import { FarmsModule } from './modules/farms/farms.module.js';
import { PondsModule } from './modules/ponds/ponds.module.js';
import { CropsModule } from './modules/crops/crops.module.js';
import { EnvironmentModule } from './modules/environment/environment.module.js';
import { IncidentsModule } from './modules/incidents/incidents.module.js';
import { ReportsModule } from './modules/reports/reports.module.js';
import { ChatbotModule } from './modules/chatbot/chatbot.module.js';
import { AdminModule } from './modules/admin/admin.module.js';
import { WaterQualityModule } from './modules/water-quality/water-quality.module.js';
import { UserGuideModule } from './modules/user-guide/user-guide.module.js';
import { InventoryModule } from './modules/inventory/inventory.module.js';
import { SuppliersModule } from './modules/suppliers/suppliers.module.js';
import { FarmAccessModule } from './modules/farm-access/farm-access.module.js';
import { FarmStaffsModule } from './modules/farm-staffs/farm-staffs.module.js';
import { ShrimpHealthModule } from './modules/shrimp-health/shrimp-health.module.js';
import { FeedingLogsModule } from './modules/feeding-logs/feeding-logs.module.js';
import { WeatherModule } from './modules/weather/weather.module.js';
import { ShrimpSizeModule } from './modules/shrimp-size/shrimp-size.module.js';
import { SurvivalRateModule } from './modules/survival-rate/survival-rate.module.js';
import { EmailModule } from './modules/email/email.module.js';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { AccountDeletionModule } from './modules/account-deletion/account-deletion.module.js';
import { MarketPricesModule } from './modules/market-prices/market-prices.module.js';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { APP_GUARD } from '@nestjs/core';
import { WorkspacesModule } from './modules/workspaces/workspaces.module.js';
import { SupportModule } from './modules/support/support.module.js';
import { ChatGroupsModule } from './modules/chat-groups/chat-groups.module.js';
import { RealtimeModule } from './modules/realtime/realtime.module.js';
import { validateEnvironment } from './config/environment.js';

@Module({
  imports: [
    // Global config — loads .env automatically
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnvironment }),

    ThrottlerModule.forRoot([
      {
        name: 'default',
        ttl: 60_000,
        limit: 120,
      },
    ]),

    // Global email module
    EmailModule,

    // Database
    PrismaModule,

    // Core modules
    AuthModule,
    UsersModule,

    // Domain modules
    FarmsModule,
    PondsModule,
    CropsModule,
    EnvironmentModule,
    IncidentsModule,
    ReportsModule,
    ChatbotModule,
    AdminModule,
    WaterQualityModule,
    UserGuideModule,
    FarmAccessModule,
    FarmStaffsModule,
    InventoryModule,
    SuppliersModule,
    ShrimpHealthModule,
    FeedingLogsModule,
    WeatherModule,
    ShrimpSizeModule,
    SurvivalRateModule,
    NotificationsModule,
    AccountDeletionModule,
    MarketPricesModule,
    WorkspacesModule,
    SupportModule,
    ChatGroupsModule,

    // Realtime data sync (global interceptor)
    RealtimeModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
})
export class AppModule {}
