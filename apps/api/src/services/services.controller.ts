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
import { CurrentUser } from '../auth/current-user.decorator';
import { Role } from '@turnos/contracts';

@ApiTags('services')
@ApiBearerAuth()
@Controller('services')
@UseGuards(SessionGuard, RolesGuard)
export class ServicesController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @Roles('administrador', 'recepcionista', 'profesional')
  @ApiOperation({ summary: 'Listar servicios' })
  async findAll(@Query('active') active?: string) {
    return this.prisma.service.findMany({
      where: active !== undefined ? { active: active === 'true' } : undefined,
      orderBy: { name: 'asc' },
      include: { professionals: { include: { professional: true } } },
    });
  }

  @Post()
  @Roles('administrador')
  @ApiOperation({ summary: 'Crear servicio' })
  async create(@Body() data: {
    name: string;
    description?: string;
    durationMinutes: number;
    priceCents: number;
    currency?: string;
  }) {
    return this.prisma.service.create({
      data: {
        ...data,
        currency: data.currency ?? 'ARS',
      },
    });
  }

  @Patch(':id')
  @Roles('administrador')
  @ApiOperation({ summary: 'Actualizar servicio' })
  async update(
    @Param('id') id: string,
    @Body() data: {
      name?: string;
      description?: string;
      durationMinutes?: number;
      priceCents?: number;
      currency?: string;
      active?: boolean;
    },
  ) {
    return this.prisma.service.update({ where: { id }, data });
  }

  @Delete(':id')
  @Roles('administrador')
  @ApiOperation({ summary: 'Eliminar servicio' })
  async delete(@Param('id') id: string) {
    return this.prisma.service.delete({ where: { id } });
  }
}