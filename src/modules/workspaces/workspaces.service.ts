import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { SubscriptionStatus, WorkspaceRole } from '@prisma/client';
import { PrismaService } from 'src/prisma/prisma.service';
import {
  AddMemberDto,
  CreateWorkspaceDto,
  UpdateMemberRoleDto,
  UpdateWorkspaceDto,
} from './dto/workspace.dto';

@Injectable()
export class WorkspacesService {
  constructor(private readonly prisma: PrismaService) {}

  async create(userId: string, dto: CreateWorkspaceDto) {
    const slug = dto.slug.trim().toLowerCase();
    const existing = await this.prisma.workspace.findUnique({ where: { slug }, select: { id: true } });
    if (existing) {
      throw new ConflictException('Workspace slug is already taken');
    }

    const freePlan = await this.prisma.plan.findUnique({ where: { code: 'FREE' } });
    if (!freePlan) {
      throw new BadRequestException('Default FREE plan is not configured. Run database seed first.');
    }

    return this.prisma.$transaction(async (tx) => {
      const workspace = await tx.workspace.create({
        data: {
          name: dto.name.trim(),
          slug,
        },
      });

      await tx.workspaceMember.create({
        data: {
          workspaceId: workspace.id,
          userId,
          role: WorkspaceRole.OWNER,
        },
      });

      await tx.subscription.create({
        data: {
          workspaceId: workspace.id,
          planId: freePlan.id,
          status: SubscriptionStatus.ACTIVE,
          currentPeriodStart: new Date(),
        },
      });

      return workspace;
    });
  }

  async findAllForUser(userId: string) {
    const memberships = await this.prisma.workspaceMember.findMany({
      where: { userId },
      select: {
        role: true,
        workspace: {
          select: {
            id: true,
            name: true,
            slug: true,
            createdAt: true,
            subscription: {
              select: {
                status: true,
                plan: { select: { code: true, name: true, maxMembers: true } },
              },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return memberships.map((m) => ({
      ...m.workspace,
      role: m.role,
    }));
  }

  async findOne(workspaceId: string) {
    const workspace = await this.prisma.workspace.findUnique({
      where: { id: workspaceId },
      include: {
        subscription: {
          select: {
            status: true,
            currentPeriodStart: true,
            currentPeriodEnd: true,
            plan: {
              select: { code: true, name: true, maxMembers: true, features: true },
            },
          },
        },
        _count: { select: { members: true } },
      },
    });

    if (!workspace) {
      throw new NotFoundException('Workspace not found');
    }

    return workspace;
  }

  async update(workspaceId: string, dto: UpdateWorkspaceDto) {
    return this.prisma.workspace.update({
      where: { id: workspaceId },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
      },
    });
  }

  async listMembers(workspaceId: string) {
    return this.prisma.workspaceMember.findMany({
      where: { workspaceId },
      select: {
        id: true,
        role: true,
        createdAt: true,
        user: {
          select: { id: true, name: true, email: true },
        },
      },
      orderBy: { createdAt: 'asc' },
    });
  }

  async addMember(workspaceId: string, dto: AddMemberDto) {
    if (dto.role === WorkspaceRole.OWNER) {
      throw new BadRequestException('Cannot directly assign OWNER role via member invite');
    }

    const email = dto.email.trim().toLowerCase();
    const targetUser = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true, name: true, email: true },
    });
    if (!targetUser) {
      throw new NotFoundException('User with that email does not exist');
    }

    return this.prisma.$transaction(async (tx) => {
      // Lock subscription row so concurrent invites cannot exceed maxMembers
      await tx.$queryRaw`
        SELECT id FROM subscriptions WHERE workspace_id = ${workspaceId}::uuid FOR UPDATE
      `;

      const existing = await tx.workspaceMember.findUnique({
        where: { workspaceId_userId: { workspaceId, userId: targetUser.id } },
        select: { id: true },
      });
      if (existing) {
        throw new ConflictException('User is already a member of this workspace');
      }

      const subscription = await tx.subscription.findUnique({
        where: { workspaceId },
        include: { plan: { select: { maxMembers: true, code: true } } },
      });
      if (!subscription) {
        throw new BadRequestException('Workspace has no active subscription');
      }

      const currentCount = await tx.workspaceMember.count({ where: { workspaceId } });
      if (currentCount >= subscription.plan.maxMembers) {
        throw new ForbiddenException(
          `Member limit reached for plan ${subscription.plan.code} (${subscription.plan.maxMembers}). Upgrade to add more members.`,
        );
      }

      return tx.workspaceMember.create({
        data: {
          workspaceId,
          userId: targetUser.id,
          role: dto.role,
        },
        select: {
          id: true,
          role: true,
          createdAt: true,
          user: { select: { id: true, name: true, email: true } },
        },
      });
    });
  }

  async updateMemberRole(workspaceId: string, memberId: string, dto: UpdateMemberRoleDto) {
    if (dto.role === WorkspaceRole.OWNER) {
      throw new BadRequestException('Cannot promote member to OWNER via this endpoint');
    }

    const member = await this.prisma.workspaceMember.findFirst({
      where: { id: memberId, workspaceId },
    });
    if (!member) {
      throw new NotFoundException('Workspace member not found');
    }
    if (member.role === WorkspaceRole.OWNER) {
      throw new ForbiddenException('Cannot change the role of the workspace OWNER');
    }

    return this.prisma.workspaceMember.update({
      where: { id: member.id },
      data: { role: dto.role },
      select: {
        id: true,
        role: true,
        user: { select: { id: true, name: true, email: true } },
      },
    });
  }

  async removeMember(workspaceId: string, memberId: string) {
    const member = await this.prisma.workspaceMember.findFirst({
      where: { id: memberId, workspaceId },
    });
    if (!member) {
      throw new NotFoundException('Workspace member not found');
    }
    if (member.role === WorkspaceRole.OWNER) {
      throw new ForbiddenException('Cannot remove the workspace OWNER');
    }

    await this.prisma.workspaceMember.delete({ where: { id: member.id } });
    return { removed: true, memberId: member.id };
  }
}
