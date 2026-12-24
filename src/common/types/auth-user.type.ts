import { PlatformRole, WorkspaceRole } from '@prisma/client';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  platformRole: PlatformRole;
}

export interface WorkspaceContext {
  workspaceId: string;
  role: WorkspaceRole;
}
