import { Injectable, Logger } from '@nestjs/common';

export interface OtpMessage {
  channel: 'Email' | 'Mobile';
  destination: string;
  /** The plain code exists only in memory, on its way to the user. Never log or store it. */
  code: string;
  purpose: 'AccountRecovery' | 'AdditionalAuth';
  expiresAt: Date;
}

/** Sends one-time passcodes by email or SMS (SRS 2.x: external SMTP / SMS gateways). */
export interface OtpDelivery {
  send(message: OtpMessage): Promise<void>;
}
export const OTP_DELIVERY = Symbol('OTP_DELIVERY');

export function maskDestination(channel: 'Email' | 'Mobile', destination: string): string {
  if (channel === 'Email') {
    const [local = '', domain = ''] = destination.split('@');
    return `${local.slice(0, 1)}***@${domain}`;
  }
  return `***${destination.slice(-3)}`;
}

/**
 * INTERIM stub: no email or SMS is sent. Logs that a code was issued (masked destination, never
 * the code). TODO(otp-delivery): replace with the SMTP / SMS gateway integration.
 */
@Injectable()
export class LoggingOtpDelivery implements OtpDelivery {
  private readonly logger = new Logger('OtpDelivery');

  async send(m: OtpMessage): Promise<void> {
    this.logger.warn(`[stub] ${m.purpose} code issued via ${m.channel} to ${maskDestination(m.channel, m.destination)}; not actually sent`);
  }
}
