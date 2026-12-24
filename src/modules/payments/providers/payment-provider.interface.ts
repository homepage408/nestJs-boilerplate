import { PaymentProviderType, PaymentStatus } from '@prisma/client';

export const PAYMENT_PROVIDER = Symbol('PAYMENT_PROVIDER');

export interface CreateCheckoutInput {
  orderId: string;
  amountIdr: number;
  itemName: string;
  customerName: string;
  customerEmail: string;
  expiresAt: Date;
}

export interface CreateCheckoutResult {
  providerRef: string;
  checkoutUrl: string;
}

export interface NormalizedWebhookEvent {
  provider: PaymentProviderType;
  externalEventId: string;
  orderId: string;
  eventType: string;
  targetStatus: PaymentStatus | null;
  rawPayload: Record<string, unknown>;
}

export interface PaymentProvider {
  readonly type: PaymentProviderType;
  createCheckout(input: CreateCheckoutInput): Promise<CreateCheckoutResult>;
  verifyAndParseWebhook(
    payload: Record<string, unknown>,
    headers: Record<string, string | string[] | undefined>,
    rawBody?: Buffer,
  ): NormalizedWebhookEvent;
}
