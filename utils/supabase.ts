// src/utils/supabase.ts
import 'react-native-url-polyfill/auto'; // CRITICAL: Must be at the very top
import { AppState, Platform } from 'react-native';
import { createClient, type Session } from '@supabase/supabase-js';
import AsyncStorage from '@react-native-async-storage/async-storage';

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL!;
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY!;

if (!supabaseUrl || !supabaseAnonKey) {
  console.error("⚠️ Supabase environment variables are missing! Check your .env file.");
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    storage: AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false, // Set to false for native mobile apps
  },
});

function resolveSupabaseStorageKey(): string | null {
  const authKey = (supabase.auth as unknown as { storageKey?: unknown })?.storageKey;
  if (typeof authKey === 'string' && authKey.length > 0) {
    return authKey;
  }
  try {
    const projectRef = new URL(supabaseUrl).hostname.split('.')[0];
    return projectRef ? `sb-${projectRef}-auth-token` : null;
  } catch {
    return null;
  }
}

export async function readPersistedSupabaseSession(): Promise<Session | null> {
  const storageKey = resolveSupabaseStorageKey();
  if (!storageKey) return null;

  try {
    const raw = await AsyncStorage.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Session> | null;
    if (
      parsed &&
      typeof parsed === 'object' &&
      typeof parsed.refresh_token === 'string' &&
      parsed.refresh_token.length > 0 &&
      typeof parsed.user?.id === 'string' &&
      parsed.user.id.length > 0
    ) {
      return parsed as Session;
    }
    return null;
  } catch {
    return null;
  }
}

let autoRefreshListenerRegistered = false;
if (Platform.OS !== 'web' && !autoRefreshListenerRegistered) {
  autoRefreshListenerRegistered = true;
  if (AppState.currentState === 'active') {
    supabase.auth.startAutoRefresh();
  }
  AppState.addEventListener('change', (state) => {
    if (state === 'active') {
      supabase.auth.startAutoRefresh();
    } else {
      supabase.auth.stopAutoRefresh();
    }
  });
}