import Cookies from 'js-cookie';
import type { StateStorage } from 'zustand/middleware';

import { env } from '@/constants/env';

interface CookieStorageOptions {
  expires?: number | Date;
  path?: string;
  domain?: string;
  secure?: boolean;
  sameSite?: 'strict' | 'lax' | 'none';
}

/** Use `Secure` cookies whenever the origin is HTTPS (avoids silently dropping cookies over local HTTP builds). */
export const isSecureCookieContext = (): boolean =>
  typeof window !== 'undefined' ? window.location.protocol === 'https:' : env.APP_URL.startsWith('https://');

/**
 * Cookie storage adapter for Zustand persist middleware
 */
export const createCookieStorage = (options?: CookieStorageOptions): StateStorage => {
  const defaultOptions: CookieStorageOptions = {
    expires: 7,
    path: '/',
    secure: isSecureCookieContext(),
    sameSite: 'lax',
    ...options,
  };

  return {
    getItem: (name: string): string | null => {
      const value = Cookies.get(name);
      return value ?? null;
    },
    setItem: (name: string, value: string): void => {
      Cookies.set(name, value, defaultOptions);
    },
    removeItem: (name: string): void => {
      Cookies.remove(name, {
        path: defaultOptions.path,
        ...(defaultOptions.domain ? { domain: defaultOptions.domain } : {}),
      });
    },
  };
};
