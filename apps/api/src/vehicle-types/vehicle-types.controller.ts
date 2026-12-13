import { Controller, Get } from '@nestjs/common';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import { PrismaService } from '../prisma/prisma.service';

@ApiTags('vehicle-types')
@Controller('vehicle-types')
export class VehicleTypesController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @ApiOperation({ summary: 'Listar tipos de vehículo con multiplicador de precio' })
  async findAll() {
    return this.prisma.vehicleType.findMany({
      where: { active: true },
      orderBy: { sortOrder: 'asc' },
      select: {
        id: true,
        name: true,
        multiplier: true,
        sortOrder: true,
      },
    });
  }
}