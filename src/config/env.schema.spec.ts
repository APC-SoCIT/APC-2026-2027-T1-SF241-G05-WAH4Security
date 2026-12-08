import { InvalidEnvironmentError, loadEnv } from './env.schema';

const valid = {
  NODE_ENV: 'development',
  DATABASE_URL: 'postgres://u:p@localhost:5432/db',
  MONGO_URL: 'mongodb://u:p@localhost:27017/audit',
};

describe('loadEnv', () => {
  it('accepts a valid development environment and applies defaults', () => {
    const env = loadEnv(valid);
    expect(env.PORT).toBe(3000);
    expect(env.WAHRDEN_AUTH_STUB).toBe('0');
  });

  it('rejects a missing DATABASE_URL', () => {
    const { DATABASE_URL: _omit, ...rest } = valid;
    expect(() => loadEnv(rest)).toThrow(InvalidEnvironmentError);
  });

  it('accepts a missing MONGO_URL while MongoDB is not connected, but validates one that is set', () => {
    const { MONGO_URL: _omit, ...rest } = valid;
    expect(loadEnv(rest).MONGO_URL).toBeUndefined();
    expect(loadEnv({ ...valid, MONGO_URL: '' }).MONGO_URL).toBeUndefined();
    expect(() => loadEnv({ ...valid, MONGO_URL: 'not a url' })).toThrow(/MONGO_URL/);
  });

  it('rejects an unknown NODE_ENV', () => {
    expect(() => loadEnv({ ...valid, NODE_ENV: 'staging' })).toThrow(/NODE_ENV/);
  });

  it('refuses the auth stub in production', () => {
    expect(() =>
      loadEnv({ ...valid, NODE_ENV: 'production', WAHRDEN_AUTH_STUB: '1' }),
    ).toThrow(/WAHRDEN_AUTH_STUB/);
  });

  it('allows the auth stub in test', () => {
    expect(loadEnv({ ...valid, NODE_ENV: 'test', WAHRDEN_AUTH_STUB: '1' }).WAHRDEN_AUTH_STUB).toBe('1');
  });

  it('defaults CORS to the deployed frontend and accepts https or localhost origins only', () => {
    expect(loadEnv(valid).CORS_ORIGINS).toEqual(['https://apc-2026-2027-t1-sf241-g05-wah4secu.vercel.app']);
    expect(loadEnv({ ...valid, CORS_ORIGINS: 'https://a.example/, http://localhost:5173' }).CORS_ORIGINS).toEqual(['https://a.example', 'http://localhost:5173']);
    expect(() => loadEnv({ ...valid, CORS_ORIGINS: '*' })).toThrow(/CORS_ORIGINS/);
    expect(() => loadEnv({ ...valid, CORS_ORIGINS: 'http://evil.example' })).toThrow(/CORS_ORIGINS/);
  });

  it('refuses to turn rate limits off in production', () => {
    expect(() => loadEnv({ ...valid, NODE_ENV: 'production', RATE_LIMIT_ENABLED: '0' })).toThrow(/RATE_LIMIT_ENABLED/);
    expect(loadEnv({ ...valid, NODE_ENV: 'test', RATE_LIMIT_ENABLED: '0' }).RATE_LIMIT_ENABLED).toBe('0');
  });

  it('never echoes secret values in the error message', () => {
    const secretUrl = 'not-a-url-but-contains-s3cr3t';
    try {
      loadEnv({ ...valid, DATABASE_URL: secretUrl });
      fail('expected throw');
    } catch (e) {
      expect((e as Error).message).not.toContain('s3cr3t');
    }
  });
});
