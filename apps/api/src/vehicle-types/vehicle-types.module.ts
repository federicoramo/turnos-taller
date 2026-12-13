import { Module } from '@nestjs/common';
import { VehicleTypesController } from './vehicle-types.controller';
import { PrismaService } from '../prisma/prisma.service';

@Module({
  controllers: [VehicleTypesController],
  providers: [PrismaService],
})
export class VehicleTypesModule {}