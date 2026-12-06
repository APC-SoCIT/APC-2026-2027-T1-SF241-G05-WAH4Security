import { uuidv7 } from './uuid-v7';

describe('uuidv7', () => {
  it('is a well-formed RFC 9562 version-7 UUID carrying the timestamp', () => {
    const now = Date.UTC(2026, 11, 6);
    const id = uuidv7(now);
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(parseInt(id.replace(/-/g, '').slice(0, 12), 16)).toBe(now);
  });

  it('is random beyond the timestamp', () => {
    expect(uuidv7(1)).not.toBe(uuidv7(1));
  });
});
