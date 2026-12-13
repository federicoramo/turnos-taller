import {
  Controller,
  Get,
  Patch,
  Body,
  UseGuards,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { PrismaService } from '../prisma/prisma.service';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { SessionGuard } from '../auth/session.guard';

@ApiTags('business-settings')
@ApiBearerAuth()
@Controller('business-settings')
@UseGuards(SessionGuard, RolesGuard)
export class BusinessSettingsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @Roles('administrador', 'recepcionista', 'profesional')
  @ApiOperation({ summary: 'Obtener configuración del negocio' })
  async find() {
    return this.prisma.businessSettings.findUnique({ where: { id: 1 } });
  }

  @Patch()
  @Roles('administrador')
  @ApiOperation({ summary: 'Actualizar configuración del negocio' })
  async update(@Body() data: {
    name?: string;
    timezone?: string;
    bufferMinutes?: number;
    cancellationLeadMinutes?: number;
    reminderLeadMinutes?: number[];
  }) {
    return this.prisma.businessSettings.update({
      where: { id: 1 },
      data,
    });
  }
}