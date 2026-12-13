import {
  Controller,
  Get,
  Post,
  Delete,
  Param,
  Body,
  UseGuards,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { PrismaService } from '../prisma/prisma.service';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { SessionGuard } from '../auth/session.guard';

@ApiTags('holidays')
@ApiBearerAuth()
@Controller('holidays')
@UseGuards(SessionGuard, RolesGuard)
export class HolidaysController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @Roles('administrador', 'recepcionista', 'profesional')
  @ApiOperation({ summary: 'Listar feriados' })
  async findAll() {
    return this.prisma.holiday.findMany({ orderBy: { date: 'asc' } });
  }

  @Post()
  @Roles('administrador')
  @ApiOperation({ summary: 'Crear feriado' })
  async create(@Body() data: { date: string; name: string }) {
    return this.prisma.holiday.create({ data });
  }

  @Delete(':id')
  @Roles('administrador')
  @ApiOperation({ summary: 'Eliminar feriado' })
  async delete(@Param('id') id: string) {
    return this.prisma.holiday.delete({ where: { id } });
  }
}