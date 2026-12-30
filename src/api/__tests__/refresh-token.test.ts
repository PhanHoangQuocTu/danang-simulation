// @vitest-environment jsdom
import { AxiosError, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';

import { useSessionStore } from '@/stores';
import { requestAuth, requestInternal } from '../axios';
import { setRefreshTokenHandler } from '../interceptors';

const respond = (config: InternalAxiosRequestConfig, status: number, data: unknown = {}): AxiosResponse => {
  const response = { data, status, statusText: '', headers: {}, config };
  if (status >= 400) throw new AxiosError('Request failed', String(status), config, undefined, response);
  return response;
};

/** Fake BFF: `/me` accepts only the `new` access token, `/auth/refresh` accepts only the `valid` refresh token. */
const bff = vi.fn(async (config: InternalAxiosRequestConfig) => {
  if (config.url === '/me') return respond(config, config.headers.get('Authorization') === 'Bearer new' ? 200 : 401);
  if (JSON.parse(config.data).refreshToken !== 'valid') return respond(config, 401);
  return respond(config, 200, { accessToken: 'new', refreshToken: 'next' });
});

const callsTo = (url: string) => bff.mock.calls.filter(([config]) => config.url === url);

describe('token refresh through the browser clients', () => {
  beforeEach(() => {
    bff.mockClear();
    requestInternal.defaults.adapter = bff;
    requestAuth.defaults.adapter = bff;
    setRefreshTokenHandler(async (refreshToken) => (await requestAuth.post('/auth/refresh', { refreshToken })).data);
  });

  it('rejects every waiting request and clears the session when the refresh itself returns 401', async () => {
    useSessionStore.setState({ accessToken: 'old', refreshToken: 'expired' });

    const results = await Promise.allSettled([requestInternal.get('/me'), requestInternal.get('/me')]);

    for (const result of results) expect(result).toMatchObject({ status: 'rejected', reason: { status: 401 } });
    expect(callsTo('/auth/refresh')).toHaveLength(1);
    expect(useSessionStore.getState()).toMatchObject({ accessToken: '', refreshToken: '' });
  });

  it('renews the session once and retries every waiting request', async () => {
    useSessionStore.setState({ accessToken: 'old', refreshToken: 'valid' });

    const results = await Promise.all([requestInternal.get('/me'), requestInternal.get('/me')]);

    expect(results.map(({ status }) => status)).toEqual([200, 200]);
    expect(callsTo('/auth/refresh')).toHaveLength(1);
    expect(callsTo('/auth/refresh')[0][0].headers.get('Authorization')).toBeUndefined();
    expect(useSessionStore.getState()).toMatchObject({ accessToken: 'new', refreshToken: 'next' });
  });

  it('reports a rejected login without refreshing or clearing the session', async () => {
    useSessionStore.setState({ accessToken: 'old', refreshToken: 'valid' });

    await expect(requestAuth.post('/auth/login', { refreshToken: '' })).rejects.toMatchObject({ status: 401 });
    expect(callsTo('/auth/refresh')).toHaveLength(0);
    expect(useSessionStore.getState().refreshToken).toBe('valid');
  });
});
