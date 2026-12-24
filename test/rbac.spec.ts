import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PlatformRole, WorkspaceRole } from '@prisma/client';
import { Permission, roleHasPermissions } from 'src/modules/rbac/permissions';
import { WorkspaceAccessGuard } from 'src/modules/rbac/workspace-access.guard';
import { PrismaService } from 'src/prisma/prisma.service';

describe('RBAC permissions & WorkspaceAccessGuard', () => {
  const validWorkspaceId = '11111111-1111-4111-8111-111111111111';

  it('grants billing checkout only to OWNER, not ADMIN or MEMBER', () => {
    expect(roleHasPermissions(WorkspaceRole.OWNER, [Permission.BILLING_CHECKOUT])).toBe(true);
    expect(roleHasPermissions(WorkspaceRole.ADMIN, [Permission.BILLING_CHECKOUT])).toBe(false);
    expect(roleHasPermissions(WorkspaceRole.MEMBER, [Permission.BILLING_CHECKOUT])).toBe(false);
  });

  it('allows ADMIN to invite members but not update roles', () => {
    expect(roleHasPermissions(WorkspaceRole.ADMIN, [Permission.MEMBER_INVITE])).toBe(true);
    expect(roleHasPermissions(WorkspaceRole.ADMIN, [Permission.MEMBER_UPDATE_ROLE])).toBe(false);
  });

  const buildContext = (user: Record<string, unknown>, workspaceId = validWorkspaceId) => {
    const req: Record<string, unknown> = { user, params: { workspaceId } };
    return {
      req,
      context: {
        getHandler: () => ({}),
        getClass: () => ({}),
        switchToHttp: () => ({ getRequest: () => req }),
      } as unknown as ExecutionContext,
    };
  };

  it('blocks non-member (cross-tenant IDOR protection)', async () => {
    const reflector = {
      getAllAndOverride: jest.fn().mockReturnValue([Permission.WORKSPACE_READ]),
    } as unknown as Reflector;
    const prisma = {
      workspaceMember: { findUnique: jest.fn().mockResolvedValue(null) },
    } as unknown as PrismaService;

    const guard = new WorkspaceAccessGuard(reflector, prisma);
    const { context } = buildContext({
      id: 'user-a',
      platformRole: PlatformRole.USER,
    });

    await expect(guard.canActivate(context)).rejects.toThrow(ForbiddenException);
  });

  it('allows SUPER_ADMIN across workspaces without membership row', async () => {
    const reflector = {
      getAllAndOverride: jest.fn().mockReturnValue([Permission.BILLING_CHECKOUT]),
    } as unknown as Reflector;
    const prisma = {
      workspaceMember: { findUnique: jest.fn() },
    } as unknown as PrismaService;

    const guard = new WorkspaceAccessGuard(reflector, prisma);
    const { context, req } = buildContext({
      id: 'super-admin',
      platformRole: PlatformRole.SUPER_ADMIN,
    });

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(prisma.workspaceMember.findUnique).not.toHaveBeenCalled();
    expect(req.workspaceContext).toEqual({
      workspaceId: validWorkspaceId,
      role: WorkspaceRole.OWNER,
    });
  });

  it('denies MEMBER when endpoint requires BILLING_CHECKOUT', async () => {
    const reflector = {
      getAllAndOverride: jest.fn().mockReturnValue([Permission.BILLING_CHECKOUT]),
    } as unknown as Reflector;
    const prisma = {
      workspaceMember: {
        findUnique: jest.fn().mockResolvedValue({ role: WorkspaceRole.MEMBER }),
      },
    } as unknown as PrismaService;

    const guard = new WorkspaceAccessGuard(reflector, prisma);
    const { context } = buildContext({
      id: 'member-1',
      platformRole: PlatformRole.USER,
    });

    await expect(guard.canActivate(context)).rejects.toThrow(ForbiddenException);
  });
});
