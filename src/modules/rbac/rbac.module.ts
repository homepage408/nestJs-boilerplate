import { Global, Module } from '@nestjs/common';
import { PlatformRolesGuard } from './platform-roles.guard';
import { WorkspaceAccessGuard } from './workspace-access.guard';

@Global()
@Module({
  providers: [WorkspaceAccessGuard, PlatformRolesGuard],
  exports: [WorkspaceAccessGuard, PlatformRolesGuard],
})
export class RbacModule {}
