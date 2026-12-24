import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';
import { MidtransProvider } from './providers/midtrans.provider';
import { MockPaymentProvider } from './providers/mock-payment.provider';
import { PAYMENT_PROVIDER } from './providers/payment-provider.interface';

@Module({
  controllers: [PaymentsController],
  providers: [
    PaymentsService,
    MockPaymentProvider,
    MidtransProvider,
    {
      provide: PAYMENT_PROVIDER,
      inject: [ConfigService, MockPaymentProvider, MidtransProvider],
      useFactory: (
        configService: ConfigService,
        mockProvider: MockPaymentProvider,
        midtransProvider: MidtransProvider,
      ) => {
        const provider = configService.get<string>('PAYMENT_PROVIDER', 'mock');
        return provider === 'midtrans' ? midtransProvider : mockProvider;
      },
    },
  ],
  exports: [PaymentsService],
})
export class PaymentsModule {}
