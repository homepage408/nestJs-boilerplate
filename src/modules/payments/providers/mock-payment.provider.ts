import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PaymentProviderType, PaymentStatus } from '@prisma/client';
import { createHmac, randomUUID, timingSafeEqual } from 'crypto';
import {
  CreateCheckoutInput,
  CreateCheckoutResult,
  NormalizedWebhookEvent,
  PaymentProvider,
} from './payment-provider.interface';

@Injectable()
export class MockPaymentProvider implements PaymentProvider {
  readonly type = PaymentProviderType.MOCK;
  private readonly webhookSecret: string;

  constructor(configService: ConfigService) {
    this.webhookSecret = configService.get<string>('MOCK_WEBHOOK_SECRET', '');
  }

  async createCheckout(input: CreateCheckoutInput): Promise<CreateCheckoutResult> {
    const providerRef = `mock_${randomUUID()}`;
    return {
      providerRef,
      checkoutUrl: `http://localhost:3000/mock-checkout/${input.orderId}?ref=${providerRef}`,
    };
  }

  signPayload(rawBody: string | Buffer): string {
    return createHmac('sha256', this.webhookSecret).update(rawBody).digest('hex');
  }

  verifyAndParseWebhook(
    payload: Record<string, unknown>,
    headers: Record<string, string | string[] | undefined>,
    rawBody?: Buffer,
  ): NormalizedWebhookEvent {
    const signatureHeader = headers['x-mock-signature'];
    const signature = Array.isArray(signatureHeader) ? signatureHeader[0] : signatureHeader;
    if (!signature || !this.webhookSecret) {
      throw new UnauthorizedException('Missing mock webhook signature');
    }

    const bodyToVerify = rawBody ?? Buffer.from(JSON.stringify(payload));
    const expected = this.signPayload(bodyToVerify);

    if (!this.safeCompare(signature, expected)) {
      throw new UnauthorizedException('Invalid mock webhook signature');
    }

    const orderId = String(payload.order_id ?? '');
    const eventType = String(payload.event_type ?? 'payment.updated');
    const externalEventId = String(payload.event_id ?? `${orderId}:${eventType}`);
    const statusRaw = String(payload.status ?? '').toUpperCase();

    if (!orderId) {
      throw new UnauthorizedException('Webhook payload missing order_id');
    }

    return {
      provider: PaymentProviderType.MOCK,
      externalEventId,
      orderId,
      eventType,
      targetStatus: this.mapStatus(statusRaw),
      rawPayload: payload,
    };
  }

  private mapStatus(status: string): PaymentStatus | null {
    switch (status) {
      case 'PAID':
      case 'SETTLEMENT':
        return PaymentStatus.PAID;
      case 'FAILED':
      case 'DENY':
      case 'CANCEL':
        return PaymentStatus.FAILED;
      case 'EXPIRED':
      case 'EXPIRE':
        return PaymentStatus.EXPIRED;
      case 'REFUNDED':
      case 'REFUND':
        return PaymentStatus.REFUNDED;
      default:
        return null;
    }
  }

  private safeCompare(a: string, b: string): boolean {
    const bufA = Buffer.from(a, 'utf8');
    const bufB = Buffer.from(b, 'utf8');
    if (bufA.length !== bufB.length) return false;
    return timingSafeEqual(bufA, bufB);
  }
}
