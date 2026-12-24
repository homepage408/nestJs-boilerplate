import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString } from 'class-validator';

export class CheckoutDto {
  @ApiProperty({ example: 'PRO', description: 'Subscription plan code (paid plans only)' })
  @IsString()
  @IsIn(['PRO', 'ENTERPRISE'])
  planCode!: string;
}

export class SimulateMockWebhookDto {
  @ApiProperty({ enum: ['PAID', 'FAILED', 'EXPIRED', 'REFUNDED'], example: 'PAID' })
  @IsString()
  @IsIn(['PAID', 'FAILED', 'EXPIRED', 'REFUNDED'])
  status!: 'PAID' | 'FAILED' | 'EXPIRED' | 'REFUNDED';

  @ApiPropertyOptional({ example: 'evt-sim-001' })
  @IsOptional()
  @IsString()
  eventId?: string;
}
