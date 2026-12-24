import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  PaymentProviderType,
  PaymentStatus,
  Prisma,
  SubscriptionStatus,
} from '@prisma/client';
import { createHash, randomUUID } from 'crypto';
import { AuthUser } from 'src/common/types/auth-user.type';
import { PrismaService } from 'src/prisma/prisma.service';
import { canTransitionPaymentStatus } from './payment-state-machine';
import { CheckoutDto, SimulateMockWebhookDto } from './dto/payment.dto';
import { MidtransProvider } from './providers/midtrans.provider';
import { MockPaymentProvider } from './providers/mock-payment.provider';
import {
  NormalizedWebhookEvent,
  PAYMENT_PROVIDER,
  PaymentProvider,
} from './providers/payment-provider.interface';

const CHECKOUT_EXPIRY_HOURS = 24;
const IDEMPOTENCY_TTL_HOURS = 24;
const SUBSCRIPTION_PERIOD_DAYS = 30;

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    @Inject(PAYMENT_PROVIDER) private readonly activeProvider: PaymentProvider,
    private readonly mockProvider: MockPaymentProvider,
    private readonly midtransProvider: MidtransProvider,
  ) {}

  async createCheckout(
    workspaceId: string,
    actor: AuthUser,
    dto: CheckoutDto,
    idempotencyKey: string | undefined,
  ) {
    if (!idempotencyKey || idempotencyKey.trim().length < 8) {
      throw new BadRequestException(
        'Idempotency-Key header is required (minimum 8 characters)',
      );
    }

    const scope = `checkout:${workspaceId}`;
    const trimmedKey = idempotencyKey.trim();
    const payloadHash = createHash('sha256')
      .update(JSON.stringify({ planCode: dto.planCode }))
      .digest('hex');

    const existingIdem = await this.prisma.idempotencyRecord.findUnique({
      where: { scope_key: { scope, key: trimmedKey } },
    });

    if (existingIdem) {
      if (existingIdem.payloadHash !== payloadHash) {
        throw new ConflictException(
          'Idempotency-Key was already used with a different request payload',
        );
      }
      if (existingIdem.responseBody) {
        return {
          ...(existingIdem.responseBody as Record<string, unknown>),
          idempotentReplay: true,
        };
      }
      throw new ConflictException('A request with this Idempotency-Key is currently processing');
    }

    const plan = await this.prisma.plan.findUnique({ where: { code: dto.planCode } });
    if (!plan || !plan.isActive || plan.priceIdr <= 0) {
      throw new BadRequestException('Selected plan is not available for checkout');
    }

    const subscription = await this.prisma.subscription.findUnique({
      where: { workspaceId },
      select: { id: true },
    });

    const orderId = `ORD-${Date.now()}-${randomUUID().slice(0, 8).toUpperCase()}`;
    const expiresAt = new Date(Date.now() + CHECKOUT_EXPIRY_HOURS * 60 * 60 * 1000);
    const idempotencyExpiresAt = new Date(Date.now() + IDEMPOTENCY_TTL_HOURS * 60 * 60 * 1000);

    // 1. Reserve idempotency record and persist PENDING transaction first (no external call inside TX)
    const txRecord = await this.prisma.$transaction(async (tx) => {
      await tx.idempotencyRecord.create({
        data: {
          scope,
          key: trimmedKey,
          payloadHash,
          expiresAt: idempotencyExpiresAt,
        },
      });

      const created = await tx.paymentTransaction.create({
        data: {
          orderId,
          workspaceId,
          subscriptionId: subscription?.id,
          planId: plan.id,
          initiatedByUserId: actor.id,
          provider: this.activeProvider.type,
          amountIdr: plan.priceIdr,
          currency: 'IDR',
          status: PaymentStatus.PENDING,
          expiresAt,
        },
      });

      await tx.paymentAuditLog.create({
        data: {
          transactionId: created.id,
          actorType: 'user',
          actorId: actor.id,
          previousStatus: null,
          newStatus: PaymentStatus.PENDING,
          note: `Checkout initiated for plan ${plan.code}`,
        },
      });

      return created;
    });

    // 2. Call external payment provider outside any DB transaction
    let checkout;
    try {
      checkout = await this.activeProvider.createCheckout({
        orderId: txRecord.orderId,
        amountIdr: plan.priceIdr,
        itemName: `Subscription ${plan.name}`,
        customerName: actor.name,
        customerEmail: actor.email,
        expiresAt,
      });
    } catch (error) {
      await this.prisma.$transaction(async (tx) => {
        await tx.paymentTransaction.updateMany({
          where: { id: txRecord.id, status: PaymentStatus.PENDING },
          data: {
            status: PaymentStatus.FAILED,
            failureReason: 'Payment provider checkout creation failed',
          },
        });
        await tx.paymentAuditLog.create({
          data: {
            transactionId: txRecord.id,
            actorType: 'system',
            previousStatus: PaymentStatus.PENDING,
            newStatus: PaymentStatus.FAILED,
            note: 'Checkout creation failed at payment provider',
          },
        });
        await tx.idempotencyRecord.deleteMany({
          where: { scope, key: trimmedKey, responseBody: { equals: Prisma.DbNull } },
        });
      });
      throw error;
    }

    // 3. Persist provider reference and idempotency response
    const responsePayload = {
      transactionId: txRecord.id,
      orderId: txRecord.orderId,
      provider: txRecord.provider,
      providerRef: checkout.providerRef,
      checkoutUrl: checkout.checkoutUrl,
      amountIdr: txRecord.amountIdr,
      currency: txRecord.currency,
      status: txRecord.status,
      planCode: plan.code,
      expiresAt: expiresAt.toISOString(),
    };

    await this.prisma.$transaction(async (tx) => {
      await tx.paymentTransaction.update({
        where: { id: txRecord.id },
        data: {
          providerRef: checkout.providerRef,
          checkoutUrl: checkout.checkoutUrl,
        },
      });

      await tx.idempotencyRecord.update({
        where: { scope_key: { scope, key: trimmedKey } },
        data: {
          responseCode: 201,
          responseBody: responsePayload as Prisma.InputJsonValue,
        },
      });
    });

    return responsePayload;
  }

  async listWorkspacePayments(workspaceId: string) {
    return this.prisma.paymentTransaction.findMany({
      where: { workspaceId },
      select: {
        id: true,
        orderId: true,
        provider: true,
        amountIdr: true,
        currency: true,
        status: true,
        checkoutUrl: true,
        paidAt: true,
        expiresAt: true,
        createdAt: true,
        plan: { select: { code: true, name: true } },
        auditLogs: {
          select: {
            actorType: true,
            previousStatus: true,
            newStatus: true,
            note: true,
            createdAt: true,
          },
          orderBy: { createdAt: 'asc' },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  async handleWebhook(
    providerParam: string,
    payload: Record<string, unknown>,
    headers: Record<string, string | string[] | undefined>,
    rawBody?: Buffer,
  ) {
    const provider = this.resolveProvider(providerParam);
    const event = provider.verifyAndParseWebhook(payload, headers, rawBody);
    return this.processVerifiedEvent(event);
  }

  async simulateMockWebhook(orderId: string, dto: SimulateMockWebhookDto) {
    const nodeEnv = this.configService.get<string>('NODE_ENV', 'development');
    const configuredProvider = this.configService.get<string>('PAYMENT_PROVIDER', 'mock');
    if (nodeEnv === 'production' || configuredProvider !== 'mock') {
      throw new NotFoundException('Endpoint is only available in non-production mock mode');
    }

    const payload = {
      order_id: orderId,
      event_id: dto.eventId ?? `sim_${orderId}_${dto.status}_${randomUUID().slice(0, 6)}`,
      event_type: `payment.${dto.status.toLowerCase()}`,
      status: dto.status,
    };

    const rawBody = Buffer.from(JSON.stringify(payload));
    const signature = this.mockProvider.signPayload(rawBody);

    return this.handleWebhook('mock', payload, { 'x-mock-signature': signature }, rawBody);
  }

  async processVerifiedEvent(event: NormalizedWebhookEvent) {
    // 1. Deduplicate webhook event by unique (provider, externalEventId)
    let webhookRecord;
    try {
      webhookRecord = await this.prisma.paymentWebhookEvent.create({
        data: {
          provider: event.provider,
          externalEventId: event.externalEventId,
          orderId: event.orderId,
          eventType: event.eventType,
          payload: event.rawPayload as Prisma.InputJsonValue,
        },
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        this.logger.log(
          `Duplicate webhook ignored: provider=${event.provider} eventId=${event.externalEventId}`,
        );
        return { received: true, duplicated: true };
      }
      throw error;
    }

    if (!event.targetStatus) {
      await this.prisma.paymentWebhookEvent.update({
        where: { id: webhookRecord.id },
        data: { processedAt: new Date() },
      });
      return { received: true, ignored: true, reason: 'Non-terminal provider status' };
    }

    const targetStatus = event.targetStatus;

    // 2. Apply state transition atomically
    return this.prisma.$transaction(async (tx) => {
      const payment = await tx.paymentTransaction.findUnique({
        where: { orderId: event.orderId },
      });

      if (!payment) {
        await tx.paymentWebhookEvent.update({
          where: { id: webhookRecord.id },
          data: { processedAt: new Date() },
        });
        return { received: true, ignored: true, reason: 'Transaction not found' };
      }

      if (payment.provider !== event.provider) {
        this.logger.warn(
          `Webhook provider mismatch ignored: orderId=${event.orderId} expected=${payment.provider} got=${event.provider}`,
        );
        await tx.paymentWebhookEvent.update({
          where: { id: webhookRecord.id },
          data: { processedAt: new Date() },
        });
        return { received: true, ignored: true, reason: 'Provider mismatch' };
      }

      if (!canTransitionPaymentStatus(payment.status, targetStatus)) {
        await tx.paymentWebhookEvent.update({
          where: { id: webhookRecord.id },
          data: { processedAt: new Date() },
        });
        return {
          received: true,
          ignored: true,
          reason: `Invalid transition from ${payment.status} to ${targetStatus}`,
        };
      }

      const now = new Date();
      const updated = await tx.paymentTransaction.updateMany({
        where: { id: payment.id, status: payment.status },
        data: {
          status: targetStatus,
          ...(targetStatus === PaymentStatus.PAID ? { paidAt: now } : {}),
          ...(targetStatus === PaymentStatus.REFUNDED ? { refundedAt: now } : {}),
        },
      });

      if (updated.count === 0) {
        await tx.paymentWebhookEvent.update({
          where: { id: webhookRecord.id },
          data: { processedAt: new Date() },
        });
        return { received: true, ignored: true, reason: 'Concurrent state change detected' };
      }

      if (targetStatus === PaymentStatus.PAID) {
        const periodEnd = new Date(now.getTime() + SUBSCRIPTION_PERIOD_DAYS * 24 * 60 * 60 * 1000);
        await tx.subscription.upsert({
          where: { workspaceId: payment.workspaceId },
          update: {
            planId: payment.planId,
            status: SubscriptionStatus.ACTIVE,
            currentPeriodStart: now,
            currentPeriodEnd: periodEnd,
            canceledAt: null,
          },
          create: {
            workspaceId: payment.workspaceId,
            planId: payment.planId,
            status: SubscriptionStatus.ACTIVE,
            currentPeriodStart: now,
            currentPeriodEnd: periodEnd,
          },
        });
      }

      await tx.paymentAuditLog.create({
        data: {
          transactionId: payment.id,
          actorType: 'webhook',
          providerEventId: event.externalEventId,
          previousStatus: payment.status,
          newStatus: targetStatus,
          note: `Webhook ${event.eventType} applied`,
        },
      });

      await tx.paymentWebhookEvent.update({
        where: { id: webhookRecord.id },
        data: { processedAt: now },
      });

      return {
        received: true,
        orderId: payment.orderId,
        previousStatus: payment.status,
        newStatus: targetStatus,
      };
    });
  }

  private resolveProvider(providerParam: string): PaymentProvider {
    const normalized = providerParam.toLowerCase();
    const nodeEnv = this.configService.get<string>('NODE_ENV', 'development');
    const configuredProvider = this.configService.get<string>('PAYMENT_PROVIDER', 'mock');

    switch (normalized) {
      case 'mock':
        if (nodeEnv === 'production' || configuredProvider !== 'mock') {
          throw new NotFoundException('Mock webhook endpoint is disabled');
        }
        return this.mockProvider;
      case 'midtrans':
        return this.midtransProvider;
      default:
        throw new BadRequestException(`Unsupported payment provider: ${providerParam}`);
    }
  }
}
