import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from 'src/common/decorators/public.decorator';
import { PrismaService } from 'src/prisma/prisma.service';

@ApiTags('Plans')
@Controller('plans')
export class PlansController {
  constructor(private readonly prisma: PrismaService) {}

  @Public()
  @Get()
  @ApiOperation({ summary: 'List active SaaS subscription plans' })
  findAll() {
    return this.prisma.plan.findMany({
      where: { isActive: true },
      select: {
        id: true,
        code: true,
        name: true,
        description: true,
        priceIdr: true,
        billingInterval: true,
        maxMembers: true,
        features: true,
      },
      orderBy: { priceIdr: 'asc' },
    });
  }
}
