import axios, { type AxiosInstance, type AxiosRequestConfig } from 'axios';

import { INTERNAL_API_PREFIX } from '@/constants/const';
import { env, isServer } from '@/constants/env';
import { attachErrorInterceptor, attachInterceptors } from './interceptors';

const defaultConfig: AxiosRequestConfig = {
  responseType: 'json',
  timeout: 60_000,
  headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
};

/** Direct backend client. Use it on the server only (Route Handlers, Server Components). */
export const request: AxiosInstance = axios.create({ ...defaultConfig, baseURL: env.API_URL });

/** The BFF stays on the page origin in the browser; on the server it needs an absolute URL. */
const internalConfig: AxiosRequestConfig = {
  ...defaultConfig,
  baseURL: `${isServer ? env.APP_URL : ''}${INTERNAL_API_PREFIX}`,
  withCredentials: !isServer,
};

/** BFF client: talks to this app's own Route Handlers (`src/app/api/**`). */
export const requestInternal: AxiosInstance = axios.create(internalConfig);

/**
 * BFF client for auth endpoints (login, refresh). It sends no bearer token and never refreshes on a 401:
 * a refresh sent through `requestInternal` would wait for itself forever once the refresh token is rejected.
 */
export const requestAuth: AxiosInstance = axios.create(internalConfig);

/** Server code calls the backend directly; browser code always goes through the BFF. */
export const getApiRequestClient = (): AxiosInstance => (isServer ? request : requestInternal);

// Direct backend requests fail before network when NEXT_PUBLIC_API_URL is intentionally empty.
request.interceptors.request.use((config) => {
  if (!env.API_URL) throw new axios.AxiosError('Backend origin is not configured', 'BACKEND_NOT_CONFIGURED', config);
  return config;
});
// Server direct client stays stateless (never reads shared client session store).
attachErrorInterceptor(request);
// Auth client never attaches the bearer token or the 401 refresh, in the browser too.
attachErrorInterceptor(requestAuth);
// BFF client only attaches client session auth and refresh in the browser.
if (isServer) {
  attachErrorInterceptor(requestInternal);
} else {
  attachInterceptors(requestInternal);
}
