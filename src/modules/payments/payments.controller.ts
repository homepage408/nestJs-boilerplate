import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { Public } from 'src/common/decorators/public.decorator';
import { AuthUser } from 'src/common/types/auth-user.type';
import { Permission } from '../rbac/permissions';
import { RequirePermissions } from '../rbac/rbac.decorators';
import { WorkspaceAccessGuard } from '../rbac/workspace-access.guard';
import { CheckoutDto, SimulateMockWebhookDto } from './dto/payment.dto';
import { PaymentsService } from './payments.service';

@ApiTags('Payments')
@Controller()
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Post('workspaces/:workspaceId/payments/checkout')
  @ApiBearerAuth()
  @UseGuards(WorkspaceAccessGuard)
  @RequirePermissions(Permission.BILLING_CHECKOUT)
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'Unique client-generated key (min 8 chars) to prevent duplicate checkouts',
  })
  @ApiOperation({ summary: 'Create a subscription checkout session (OWNER only)' })
  createCheckout(
    @Param('workspaceId') workspaceId: string,
    @CurrentUser() user: AuthUser,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() dto: CheckoutDto,
  ) {
    return this.paymentsService.createCheckout(workspaceId, user, dto, idempotencyKey);
  }

  @Get('workspaces/:workspaceId/payments')
  @ApiBearerAuth()
  @UseGuards(WorkspaceAccessGuard)
  @RequirePermissions(Permission.PAYMENT_READ)
  @ApiOperation({ summary: 'List workspace payment transactions and audit logs (OWNER/ADMIN)' })
  listPayments(@Param('workspaceId') workspaceId: string) {
    return this.paymentsService.listWorkspacePayments(workspaceId);
  }

  @Public()
  @Post('payments/webhooks/:provider')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Receive verified payment gateway webhook (mock | midtrans)' })
  handleWebhook(
    @Param('provider') provider: string,
    @Body() payload: Record<string, unknown>,
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Req() req: Request & { rawBody?: Buffer },
  ) {
    return this.paymentsService.handleWebhook(provider, payload, headers, req.rawBody);
  }

  @Public()
  @Post('payments/mock/:orderId/simulate')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Simulate a signed webhook in local mock mode only' })
  simulateMock(@Param('orderId') orderId: string, @Body() dto: SimulateMockWebhookDto) {
    return this.paymentsService.simulateMockWebhook(orderId, dto);
  }
}
