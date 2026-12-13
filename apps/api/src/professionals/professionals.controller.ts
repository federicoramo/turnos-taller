import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Body,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { PrismaService } from '../prisma/prisma.service';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { SessionGuard } from '../auth/session.guard';
import { Role } from '@turnos/contracts';

@ApiTags('professionals')
@ApiBearerAuth()
@Controller('professionals')
@UseGuards(SessionGuard, RolesGuard)
export class ProfessionalsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @Roles('administrador', 'recepcionista', 'profesional')
  @ApiOperation({ summary: 'Listar profesionales' })
  async findAll(@Query('active') active?: string) {
    return this.prisma.professional.findMany({
      where: active !== undefined ? { active: active === 'true' } : undefined,
      orderBy: { sortOrder: 'asc' },
      include: { services: { include: { service: true } } },
    });
  }

  @Post()
  @Roles('administrador')
  @ApiOperation({ summary: 'Crear profesional' })
  async create(@Body() data: {
    fullName: string;
    email?: string;
    phone?: string;
    active?: boolean;
    sortOrder?: number;
    notes?: string;
    serviceIds?: string[];
  }) {
    const { serviceIds, ...rest } = data;
    return this.prisma.professional.create({
      data: {
        ...rest,
        active: data.active ?? true,
        sortOrder: data.sortOrder ?? 0,
        services: serviceIds?.length
          ? { create: serviceIds.map((serviceId) => ({ serviceId })) }
          : undefined,
      },
      include: { services: { include: { service: true } } },
    });
  }

  @Patch(':id')
  @Roles('administrador')
  @ApiOperation({ summary: 'Actualizar profesional' })
  async update(
    @Param('id') id: string,
    @Body() data: {
      fullName?: string;
      email?: string;
      phone?: string;
      active?: boolean;
      sortOrder?: number;
      notes?: string;
      serviceIds?: string[];
    },
  ) {
    const { serviceIds, ...rest } = data;
    const professional = await this.prisma.professional.update({
      where: { id },
      data: rest,
    });

    if (serviceIds !== undefined) {
      await this.prisma.professionalService.deleteMany({
        where: { professionalId: id },
      });
      if (serviceIds.length) {
        await this.prisma.professionalService.createMany({
          data: serviceIds.map((serviceId) => ({
            professionalId: id,
            serviceId,
          })),
        });
      }
    }

    return this.prisma.professional.findUnique({
      where: { id },
      include: { services: { include: { service: true } } },
    });
  }

  @Delete(':id')
  @Roles('administrador')
  @ApiOperation({ summary: 'Eliminar profesional' })
  async delete(@Param('id') id: string) {
    return this.prisma.professional.delete({ where: { id } });
  }

  @Get('availability')
  @Roles('administrador', 'recepcionista', 'profesional')
  @ApiOperation({ summary: 'Disponibilidad semanal de un profesional' })
  async getAvailability(@Query('professionalId') professionalId: string) {
    return this.prisma.weeklyAvailability.findMany({
      where: { professionalId },
      orderBy: [{ weekday: 'asc' }, { startMinute: 'asc' }],
    });
  }

  @Post('availability')
  @Roles('administrador', 'recepcionista')
  @ApiOperation({ summary: 'Configurar disponibilidad semanal' })
  async setAvailability(
    @Body()
    data: {
      professionalId: string;
      weekday: 'MON' | 'TUE' | 'WED' | 'THU' | 'FRI' | 'SAT' | 'SUN';
      startMinute: number;
      endMinute: number;
    },
  ) {
    return this.prisma.weeklyAvailability.upsert({
      where: {
        professionalId_weekday_startMinute: {
          professionalId: data.professionalId,
          weekday: data.weekday,
          startMinute: data.startMinute,
        },
      },
      create: data,
      update: { endMinute: data.endMinute },
    });
  }
}