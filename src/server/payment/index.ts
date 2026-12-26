import { PaymentProvider } from '../../types';
import { IPaymentProvider } from './types';
import { PayFastProvider } from './payfast';
import { PayflexProvider } from './payflex';
import { OzowProvider } from './ozow';
import { PaystackProvider } from './paystack';
import { CryptoPaymentProvider } from './crypto';

const providerFactories: Record<PaymentProvider, () => IPaymentProvider> = {
  payfast: () => new PayFastProvider(),
  payflex: () => new PayflexProvider(),
  ozow: () => new OzowProvider(),
  paystack: () => new PaystackProvider(),
  crypto: () => new CryptoPaymentProvider(),
};

export function getPaymentProvider(id: PaymentProvider): IPaymentProvider {
  const factory = providerFactories[id];
  if (!factory) {
    throw new Error(`Unsupported payment provider: ${id}`);
  }
  return factory();
}

export function getAllPaymentProviders(): IPaymentProvider[] {
  return Object.values(providerFactories).map((factory) => factory());
}

export * from './types';
