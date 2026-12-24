import {
  BadRequestException,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PlatformRole, WorkspaceRole } from '@prisma/client';
import { Request } from 'express';
import { AuthUser, WorkspaceContext } from 'src/common/types/auth-user.type';
import { PrismaService } from 'src/prisma/prisma.service';
import { Permission, roleHasPermissions } from './permissions';
import { REQUIRED_PERMISSIONS_KEY } from './rbac.decorators';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

@Injectable()
export class WorkspaceAccessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const requiredPermissions =
      this.reflector.getAllAndOverride<Permission[]>(REQUIRED_PERMISSIONS_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) ?? [];

    const request = context
      .switchToHttp()
      .getRequest<Request & { user?: AuthUser; workspaceContext?: WorkspaceContext }>();

    const user = request.user;
    if (!user) {
      throw new ForbiddenException('Authentication required');
    }

    const rawWorkspaceId = request.params?.workspaceId;
    const workspaceId = Array.isArray(rawWorkspaceId) ? rawWorkspaceId[0] : rawWorkspaceId;
    if (!workspaceId || !UUID_REGEX.test(workspaceId)) {
      throw new BadRequestException('Invalid workspaceId parameter');
    }

    if (user.platformRole === PlatformRole.SUPER_ADMIN) {
      request.workspaceContext = { workspaceId, role: WorkspaceRole.OWNER };
      return true;
    }

    const membership = await this.prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId,
          userId: user.id,
        },
      },
      select: { role: true },
    });

    if (!membership) {
      throw new ForbiddenException('You do not have access to this workspace');
    }

    if (
      requiredPermissions.length > 0 &&
      !roleHasPermissions(membership.role, requiredPermissions)
    ) {
      throw new ForbiddenException('Insufficient workspace permissions');
    }

    request.workspaceContext = {
      workspaceId,
      role: membership.role,
    };

    return true;
  }
}
