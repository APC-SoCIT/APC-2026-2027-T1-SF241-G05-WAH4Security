import { Logger } from '@nestjs/common';
import { LoggingOtpDelivery, maskDestination } from './otp-delivery';

describe('OTP delivery stub', () => {
  it('masks destinations', () => {
    expect(maskDestination('Email', 'juan.delacruz@example.org')).toBe('j***@example.org');
    expect(maskDestination('Mobile', '+639171234567')).toBe('***567');
  });

  it('never logs the code or the full destination', async () => {
    const spy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    await new LoggingOtpDelivery().send({ channel: 'Email', destination: 'juan.delacruz@example.org', code: '482913', purpose: 'AccountRecovery', expiresAt: new Date() });
    const logged = JSON.stringify(spy.mock.calls);
    expect(logged).not.toContain('482913');
    expect(logged).not.toContain('juan.delacruz');
    spy.mockRestore();
  });
});
