import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PaymentProviderType, PaymentStatus } from '@prisma/client';
import { createHash } from 'crypto';
import { canTransitionPaymentStatus } from 'src/modules/payments/payment-state-machine';
import { MidtransProvider } from 'src/modules/payments/providers/midtrans.provider';
import { MockPaymentProvider } from 'src/modules/payments/providers/mock-payment.provider';

describe('Payment state machine & webhook signature verification', () => {
  describe('canTransitionPaymentStatus', () => {
    it('allows valid forward transitions', () => {
      expect(canTransitionPaymentStatus(PaymentStatus.PENDING, PaymentStatus.PAID)).toBe(true);
      expect(canTransitionPaymentStatus(PaymentStatus.PENDING, PaymentStatus.FAILED)).toBe(true);
      expect(canTransitionPaymentStatus(PaymentStatus.PENDING, PaymentStatus.EXPIRED)).toBe(true);
      expect(canTransitionPaymentStatus(PaymentStatus.PAID, PaymentStatus.REFUNDED)).toBe(true);
    });

    it('rejects duplicate or backward transitions', () => {
      expect(canTransitionPaymentStatus(PaymentStatus.PAID, PaymentStatus.PAID)).toBe(false);
      expect(canTransitionPaymentStatus(PaymentStatus.PAID, PaymentStatus.PENDING)).toBe(false);
      expect(canTransitionPaymentStatus(PaymentStatus.FAILED, PaymentStatus.PAID)).toBe(false);
      expect(canTransitionPaymentStatus(PaymentStatus.EXPIRED, PaymentStatus.PAID)).toBe(false);
      expect(canTransitionPaymentStatus(PaymentStatus.REFUNDED, PaymentStatus.PAID)).toBe(false);
    });
  });

  describe('MockPaymentProvider', () => {
    const config = new ConfigService({
      MOCK_WEBHOOK_SECRET: 'test-mock-webhook-secret-123456',
    });
    const provider = new MockPaymentProvider(config);

    it('verifies valid HMAC-SHA256 webhook signature', () => {
      const payload = {
        order_id: 'ORD-1001',
        event_id: 'evt-1',
        event_type: 'payment.paid',
        status: 'PAID',
      };
      const rawBody = Buffer.from(JSON.stringify(payload));
      const signature = provider.signPayload(rawBody);

      const result = provider.verifyAndParseWebhook(
        payload,
        { 'x-mock-signature': signature },
        rawBody,
      );

      expect(result.provider).toBe(PaymentProviderType.MOCK);
      expect(result.orderId).toBe('ORD-1001');
      expect(result.targetStatus).toBe(PaymentStatus.PAID);
    });

    it('rejects invalid or missing signature', () => {
      const payload = { order_id: 'ORD-1001', status: 'PAID' };
      const rawBody = Buffer.from(JSON.stringify(payload));

      expect(() => provider.verifyAndParseWebhook(payload, {}, rawBody)).toThrow(
        UnauthorizedException,
      );
      expect(() =>
        provider.verifyAndParseWebhook(payload, { 'x-mock-signature': 'tampered' }, rawBody),
      ).toThrow(UnauthorizedException);
    });
  });

  describe('MidtransProvider', () => {
    const serverKey = 'SB-Mid-server-TEST-KEY-NOT-REAL';
    const config = new ConfigService({
      MIDTRANS_SERVER_KEY: serverKey,
    });
    const provider = new MidtransProvider(config);

    it('verifies valid Midtrans SHA-512 signature_key', () => {
      const orderId = 'ORD-2002';
      const statusCode = '200';
      const grossAmount = '99000.00';
      const signatureKey = createHash('sha512')
        .update(`${orderId}${statusCode}${grossAmount}${serverKey}`)
        .digest('hex');

      const event = provider.verifyAndParseWebhook({
        order_id: orderId,
        status_code: statusCode,
        gross_amount: grossAmount,
        signature_key: signatureKey,
        transaction_status: 'settlement',
        transaction_id: 'mid-tx-123',
      });

      expect(event.provider).toBe(PaymentProviderType.MIDTRANS);
      expect(event.targetStatus).toBe(PaymentStatus.PAID);
      expect(event.orderId).toBe(orderId);
    });

    it('rejects tampered gross_amount or signature_key', () => {
      const orderId = 'ORD-2002';
      const statusCode = '200';
      const signatureKey = createHash('sha512')
        .update(`${orderId}${statusCode}99000.00${serverKey}`)
        .digest('hex');

      expect(() =>
        provider.verifyAndParseWebhook({
          order_id: orderId,
          status_code: statusCode,
          gross_amount: '1000.00',
          signature_key: signatureKey,
          transaction_status: 'settlement',
        }),
      ).toThrow(UnauthorizedException);
    });
  });
});
