import { isLocalDriver } from '../config';
import { createLocalStore } from './local';
import { createSupabaseStore } from './supabase';
import type { Store } from './types';

let store: Store | null = null;

export function getStore(): Store {
  return (store ??= isLocalDriver() ? createLocalStore() : createSupabaseStore());
}

export * from './types';
