import { Injectable, Logger } from '@nestjs/common';

export interface ActivationMessage {
  /** The person's personal email. */
  to: string;
  /**
   * The one-time link token. It exists only in memory on its way to the person; the delivery adds
   * it to the activation URL. Never log or store it (only its SHA-256 is stored, rule 3).
   */
  token: string;
  expiresAt: Date;
  /** 0 for the first link, n for the n-th resend. */
  resendCount: number;
}

/**
 * Sends the one-time activation link to a new account's personal email (UCDFD v10.7 as shown by
 * the frontend). A failed send must throw: the link is then recorded as `Failed` and the account
 * stays Pending Activation until it is resent.
 */
export interface ActivationDelivery {
  send(message: ActivationMessage): Promise<void>;
}
export const ACTIVATION_DELIVERY = Symbol('ACTIVATION_DELIVERY');

export function maskEmail(email: string): string {
  const [local = '', domain = ''] = email.split('@');
  return `${local.slice(0, 1)}***@${domain}`;
}

/**
 * INTERIM stub: no email is sent. Logs that a link was issued (masked address, never the token).
 * Like the frontend prototype, an address ending in `.invalid` fails, so the delivery-failure
 * path can be tried in development. TODO(activation-delivery): replace with the SMTP integration.
 */
@Injectable()
export class LoggingActivationDelivery implements ActivationDelivery {
  private readonly logger = new Logger('ActivationDelivery');

  async send(m: ActivationMessage): Promise<void> {
    if (m.to.toLowerCase().endsWith('.invalid')) throw new Error('stub: undeliverable address');
    this.logger.warn(`[stub] activation link issued to ${maskEmail(m.to)} (resend ${m.resendCount}); not actually sent`);
  }
}
