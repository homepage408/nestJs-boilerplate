import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { WorkspaceRole } from '@prisma/client';
import { IsEmail, IsEnum, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class CreateWorkspaceDto {
  @ApiProperty({ example: 'Acme Indonesia' })
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  name!: string;

  @ApiProperty({ example: 'acme-indonesia' })
  @IsString()
  @MinLength(2)
  @MaxLength(60)
  @Matches(/^[a-z0-9-]+$/, {
    message: 'slug may only contain lowercase letters, numbers, and hyphens',
  })
  slug!: string;
}

export class UpdateWorkspaceDto {
  @ApiPropertyOptional({ example: 'Acme Tech Indonesia' })
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  name?: string;
}

export class AddMemberDto {
  @ApiProperty({ example: 'member@example.com' })
  @IsEmail()
  email!: string;

  @ApiProperty({ enum: [WorkspaceRole.ADMIN, WorkspaceRole.MEMBER], default: WorkspaceRole.MEMBER })
  @IsEnum(WorkspaceRole)
  role!: WorkspaceRole;
}

export class UpdateMemberRoleDto {
  @ApiProperty({ enum: [WorkspaceRole.ADMIN, WorkspaceRole.MEMBER] })
  @IsEnum(WorkspaceRole)
  role!: WorkspaceRole;
}
