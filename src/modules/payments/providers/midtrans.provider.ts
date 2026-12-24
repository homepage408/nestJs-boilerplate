import {
  BadGatewayException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PaymentProviderType, PaymentStatus } from '@prisma/client';
import { createHash, timingSafeEqual } from 'crypto';
import {
  CreateCheckoutInput,
  CreateCheckoutResult,
  NormalizedWebhookEvent,
  PaymentProvider,
} from './payment-provider.interface';

interface MidtransSnapResponse {
  token?: string;
  redirect_url?: string;
  error_messages?: string[];
}

@Injectable()
export class MidtransProvider implements PaymentProvider {
  readonly type = PaymentProviderType.MIDTRANS;
  private readonly logger = new Logger(MidtransProvider.name);
  private readonly serverKey: string;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;

  constructor(configService: ConfigService) {
    this.serverKey = configService.get<string>('MIDTRANS_SERVER_KEY', '');
    this.baseUrl = configService
      .get<string>('MIDTRANS_SNAP_BASE_URL', 'https://app.sandbox.midtrans.com')
      .replace(/\/+$/, '');
    this.timeoutMs = configService.get<number>('MIDTRANS_API_TIMEOUT_MS', 10000);
  }

  async createCheckout(input: CreateCheckoutInput): Promise<CreateCheckoutResult> {
    if (!this.serverKey) {
      throw new BadGatewayException('Midtrans server key is not configured');
    }

    const authHeader = `Basic ${Buffer.from(`${this.serverKey}:`).toString('base64')}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await fetch(`${this.baseUrl}/snap/v1/transactions`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          Authorization: authHeader,
        },
        body: JSON.stringify({
          transaction_details: {
            order_id: input.orderId,
            gross_amount: input.amountIdr,
          },
          item_details: [
            {
              id: input.orderId,
              price: input.amountIdr,
              quantity: 1,
              name: input.itemName.slice(0, 50),
            },
          ],
          customer_details: {
            first_name: input.customerName,
            email: input.customerEmail,
          },
        }),
        signal: controller.signal,
      });

      const body = (await response.json()) as MidtransSnapResponse;

      if (!response.ok || !body.token || !body.redirect_url) {
        this.logger.warn(`Midtrans Snap API error (status=${response.status})`);
        throw new BadGatewayException('Failed to create Midtrans checkout session');
      }

      return {
        providerRef: body.token,
        checkoutUrl: body.redirect_url,
      };
    } catch (error) {
      if (error instanceof BadGatewayException) throw error;
      this.logger.error(`Midtrans Snap API request failed: ${(error as Error).message}`);
      throw new BadGatewayException('Payment provider is temporarily unavailable');
    } finally {
      clearTimeout(timer);
    }
  }

  verifyAndParseWebhook(payload: Record<string, unknown>): NormalizedWebhookEvent {
    const orderId = String(payload.order_id ?? '');
    const statusCode = String(payload.status_code ?? '');
    const grossAmount = String(payload.gross_amount ?? '');
    const signatureKey = String(payload.signature_key ?? '');
    const transactionStatus = String(payload.transaction_status ?? '').toLowerCase();
    const fraudStatus = String(payload.fraud_status ?? '').toLowerCase();
    const transactionId = String(payload.transaction_id ?? '');

    if (!orderId || !statusCode || !grossAmount || !signatureKey || !this.serverKey) {
      throw new UnauthorizedException('Invalid Midtrans webhook payload or missing signature');
    }

    const expectedSignature = createHash('sha512')
      .update(`${orderId}${statusCode}${grossAmount}${this.serverKey}`)
      .digest('hex');

    if (!this.safeCompare(signatureKey, expectedSignature)) {
      throw new UnauthorizedException('Invalid Midtrans webhook signature');
    }

    const externalEventId = `${transactionId || orderId}:${transactionStatus}:${statusCode}`;
    return {
      provider: PaymentProviderType.MIDTRANS,
      externalEventId,
      orderId,
      eventType: `midtrans.${transactionStatus || 'unknown'}`,
      targetStatus: this.mapStatus(transactionStatus, fraudStatus),
      rawPayload: payload,
    };
  }

  private mapStatus(transactionStatus: string, fraudStatus: string): PaymentStatus | null {
    switch (transactionStatus) {
      case 'capture':
        return fraudStatus === 'challenge' ? null : PaymentStatus.PAID;
      case 'settlement':
        return PaymentStatus.PAID;
      case 'deny':
      case 'cancel':
      case 'failure':
        return PaymentStatus.FAILED;
      case 'expire':
        return PaymentStatus.EXPIRED;
      case 'refund':
      case 'partial_refund':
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
