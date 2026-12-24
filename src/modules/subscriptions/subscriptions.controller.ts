import { Controller, Get, NotFoundException, Param, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { PrismaService } from 'src/prisma/prisma.service';
import { Permission } from '../rbac/permissions';
import { RequirePermissions } from '../rbac/rbac.decorators';
import { WorkspaceAccessGuard } from '../rbac/workspace-access.guard';

@ApiTags('Subscriptions')
@ApiBearerAuth()
@Controller('workspaces/:workspaceId/subscription')
@UseGuards(WorkspaceAccessGuard)
export class SubscriptionsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @RequirePermissions(Permission.BILLING_READ)
  @ApiOperation({ summary: 'Get active subscription for a workspace (OWNER/ADMIN)' })
  async getSubscription(@Param('workspaceId') workspaceId: string) {
    const subscription = await this.prisma.subscription.findUnique({
      where: { workspaceId },
      include: {
        plan: {
          select: {
            code: true,
            name: true,
            priceIdr: true,
            billingInterval: true,
            maxMembers: true,
            features: true,
          },
        },
      },
    });

    if (!subscription) {
      throw new NotFoundException('Subscription not found for this workspace');
    }

    const memberCount = await this.prisma.workspaceMember.count({
      where: { workspaceId },
    });

    return {
      ...subscription,
      usage: {
        members: memberCount,
        maxMembers: subscription.plan.maxMembers,
      },
    };
  }
}
