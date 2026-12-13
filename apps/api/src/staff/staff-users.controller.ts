import {
  Controller,
  Get,
  Post,
  Patch,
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
import { hashPassword } from '../auth/token-crypto';

@ApiTags('staff/users')
@ApiBearerAuth()
@Controller('staff/users')
@UseGuards(SessionGuard, RolesGuard)
export class StaffUsersController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @Roles('administrador')
  @ApiOperation({ summary: 'Listar usuarios staff' })
  async findAll() {
    return this.prisma.user.findMany({
      where: { role: { in: ['administrador', 'recepcionista', 'profesional'] } },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        email: true,
        role: true,
        isActive: true,
        lastLoginAt: true,
        professional: { select: { id: true, fullName: true } },
        client: { select: { id: true, fullName: true } },
        createdAt: true,
      },
    });
  }

  @Post()
  @Roles('administrador')
  @ApiOperation({ summary: 'Crear usuario staff' })
  async create(@Body() data: {
    email: string;
    password: string;
    role: 'administrador' | 'recepcionista' | 'profesional';
    professionalId?: string;
  }) {
    const passwordHash = await hashPassword(data.password);
    const { password, ...rest } = data;
    return this.prisma.user.create({
      data: { ...rest, passwordHash },
      select: {
        id: true,
        email: true,
        role: true,
        isActive: true,
        professional: { select: { id: true, fullName: true } },
        createdAt: true,
      },
    });
  }

  @Patch(':id')
  @Roles('administrador')
  @ApiOperation({ summary: 'Actualizar usuario staff' })
  async update(
    @Param('id') id: string,
    @Body() data: {
      email?: string;
      password?: string;
      role?: 'administrador' | 'recepcionista' | 'profesional';
      professionalId?: string | null;
      isActive?: boolean;
    },
  ) {
    const updateData: Record<string, unknown> = { ...data };
    if (data.password) {
      updateData.passwordHash = await hashPassword(data.password);
      delete updateData.password;
    }
    return this.prisma.user.update({
      where: { id },
      data: updateData,
      select: {
        id: true,
        email: true,
        role: true,
        isActive: true,
        professional: { select: { id: true, fullName: true } },
        updatedAt: true,
      },
    });
  }

  @Delete(':id')
  @Roles('administrador')
  @ApiOperation({ summary: 'Eliminar usuario staff' })
  async delete(@Param('id') id: string) {
    return this.prisma.user.delete({ where: { id } });
  }
}