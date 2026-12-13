import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AuthModule } from './auth/auth.module';
import { PrismaModule } from './prisma/prisma.module';
import { AppointmentsController } from './appointments/appointments.controller';
import { AppointmentsService } from './appointments/appointments.service';
import { PublicRateLimiter } from './appointments/public-rate-limiter.service';
import { ServicesModule } from './services/services.module';
import { ProfessionalsModule } from './professionals/professionals.module';
import { BusinessSettingsModule } from './business-settings/business-settings.module';
import { HolidaysModule } from './holidays/holidays.module';
import { TimeBlocksModule } from './time-blocks/time-blocks.module';
import { StaffUsersModule } from './staff/staff-users.module';
import { VehicleTypesModule } from './vehicle-types/vehicle-types.module';

@Module({
  imports: [
    AuthModule,
    PrismaModule,
    ServicesModule,
    ProfessionalsModule,
    BusinessSettingsModule,
    HolidaysModule,
    TimeBlocksModule,
    StaffUsersModule,
    VehicleTypesModule,
  ],
  controllers: [AppController, AppointmentsController],
  providers: [
    AppointmentsService,
    PublicRateLimiter,
  ],
})
export class AppModule {}
