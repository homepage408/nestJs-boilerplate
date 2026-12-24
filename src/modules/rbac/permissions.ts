import { WorkspaceRole } from '@prisma/client';

export enum Permission {
  WORKSPACE_READ = 'workspace:read',
  WORKSPACE_UPDATE = 'workspace:update',
  MEMBER_READ = 'member:read',
  MEMBER_INVITE = 'member:invite',
  MEMBER_UPDATE_ROLE = 'member:update_role',
  MEMBER_REMOVE = 'member:remove',
  BILLING_READ = 'billing:read',
  BILLING_CHECKOUT = 'billing:checkout',
  PAYMENT_READ = 'payment:read',
}

export const WORKSPACE_ROLE_PERMISSIONS: Record<WorkspaceRole, readonly Permission[]> = {
  [WorkspaceRole.OWNER]: [
    Permission.WORKSPACE_READ,
    Permission.WORKSPACE_UPDATE,
    Permission.MEMBER_READ,
    Permission.MEMBER_INVITE,
    Permission.MEMBER_UPDATE_ROLE,
    Permission.MEMBER_REMOVE,
    Permission.BILLING_READ,
    Permission.BILLING_CHECKOUT,
    Permission.PAYMENT_READ,
  ],
  [WorkspaceRole.ADMIN]: [
    Permission.WORKSPACE_READ,
    Permission.WORKSPACE_UPDATE,
    Permission.MEMBER_READ,
    Permission.MEMBER_INVITE,
    Permission.MEMBER_REMOVE,
    Permission.BILLING_READ,
    Permission.PAYMENT_READ,
  ],
  [WorkspaceRole.MEMBER]: [
    Permission.WORKSPACE_READ,
    Permission.MEMBER_READ,
  ],
};

export function roleHasPermissions(
  role: WorkspaceRole,
  required: readonly Permission[],
): boolean {
  const granted = WORKSPACE_ROLE_PERMISSIONS[role] ?? [];
  return required.every((perm) => granted.includes(perm));
}
