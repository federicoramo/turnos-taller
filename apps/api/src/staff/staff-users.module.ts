import { Module } from '@nestjs/common';
import { StaffUsersController } from './staff-users.controller';
import { PrismaService } from '../prisma/prisma.service';

@Module({
  controllers: [StaffUsersController],
  providers: [PrismaService],
})
export class StaffUsersModule {}