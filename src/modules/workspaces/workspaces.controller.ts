import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { AuthUser } from 'src/common/types/auth-user.type';
import { Permission } from '../rbac/permissions';
import { RequirePermissions } from '../rbac/rbac.decorators';
import { WorkspaceAccessGuard } from '../rbac/workspace-access.guard';
import {
  AddMemberDto,
  CreateWorkspaceDto,
  UpdateMemberRoleDto,
  UpdateWorkspaceDto,
} from './dto/workspace.dto';
import { WorkspacesService } from './workspaces.service';

@ApiTags('Workspaces')
@ApiBearerAuth()
@Controller('workspaces')
export class WorkspacesController {
  constructor(private readonly workspacesService: WorkspacesService) {}

  @Post()
  @ApiOperation({ summary: 'Create a new workspace (creator becomes OWNER on FREE plan)' })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateWorkspaceDto) {
    return this.workspacesService.create(user.id, dto);
  }

  @Get()
  @ApiOperation({ summary: 'List workspaces accessible to the current user' })
  findAll(@CurrentUser() user: AuthUser) {
    return this.workspacesService.findAllForUser(user.id);
  }

  @Get(':workspaceId')
  @UseGuards(WorkspaceAccessGuard)
  @RequirePermissions(Permission.WORKSPACE_READ)
  @ApiOperation({ summary: 'Get workspace details' })
  findOne(@Param('workspaceId') workspaceId: string) {
    return this.workspacesService.findOne(workspaceId);
  }

  @Patch(':workspaceId')
  @UseGuards(WorkspaceAccessGuard)
  @RequirePermissions(Permission.WORKSPACE_UPDATE)
  @ApiOperation({ summary: 'Update workspace details (OWNER/ADMIN)' })
  update(@Param('workspaceId') workspaceId: string, @Body() dto: UpdateWorkspaceDto) {
    return this.workspacesService.update(workspaceId, dto);
  }

  @Get(':workspaceId/members')
  @UseGuards(WorkspaceAccessGuard)
  @RequirePermissions(Permission.MEMBER_READ)
  @ApiOperation({ summary: 'List workspace members' })
  listMembers(@Param('workspaceId') workspaceId: string) {
    return this.workspacesService.listMembers(workspaceId);
  }

  @Post(':workspaceId/members')
  @UseGuards(WorkspaceAccessGuard)
  @RequirePermissions(Permission.MEMBER_INVITE)
  @ApiOperation({ summary: 'Add a member to workspace (enforces subscription maxMembers quota)' })
  addMember(@Param('workspaceId') workspaceId: string, @Body() dto: AddMemberDto) {
    return this.workspacesService.addMember(workspaceId, dto);
  }

  @Patch(':workspaceId/members/:memberId')
  @UseGuards(WorkspaceAccessGuard)
  @RequirePermissions(Permission.MEMBER_UPDATE_ROLE)
  @ApiOperation({ summary: 'Update member role (OWNER only)' })
  updateMemberRole(
    @Param('workspaceId') workspaceId: string,
    @Param('memberId') memberId: string,
    @Body() dto: UpdateMemberRoleDto,
  ) {
    return this.workspacesService.updateMemberRole(workspaceId, memberId, dto);
  }

  @Delete(':workspaceId/members/:memberId')
  @UseGuards(WorkspaceAccessGuard)
  @RequirePermissions(Permission.MEMBER_REMOVE)
  @ApiOperation({ summary: 'Remove a member from workspace (OWNER/ADMIN)' })
  removeMember(
    @Param('workspaceId') workspaceId: string,
    @Param('memberId') memberId: string,
  ) {
    return this.workspacesService.removeMember(workspaceId, memberId);
  }
}
