import AsyncStorage from '@react-native-async-storage/async-storage';

// STUB. Real Google/Apple OAuth is deferred — this persists a local "is there a
// linked account?" flag so the settings row can toggle Sign in / Sign out and
// the rest of the UI can build against the eventual shape. It does NOT touch the
// Firebase/Supabase anonymous session that backs journal data.

const ACCOUNT_KEY = 'goodparts:account';

export type AuthProvider = 'google' | 'apple';

export interface Account {
  signedIn: boolean;
  provider: AuthProvider | null;
  name: string | null;
}

export const SIGNED_OUT: Account = { signedIn: false, provider: null, name: null };

const PROVIDERS: readonly AuthProvider[] = ['google', 'apple'];

function isProvider(v: unknown): v is AuthProvider {
  return typeof v === 'string' && (PROVIDERS as readonly string[]).includes(v);
}

export async function getAccount(): Promise<Account> {
  const raw = await AsyncStorage.getItem(ACCOUNT_KEY);
  if (!raw) return { ...SIGNED_OUT };
  try {
    const parsed: unknown = JSON.parse(raw);
    const obj = (typeof parsed === 'object' && parsed !== null ? parsed : {}) as Record<string, unknown>;
    if (obj.signedIn === true && isProvider(obj.provider)) {
      return {
        signedIn: true,
        provider: obj.provider,
        name: typeof obj.name === 'string' ? obj.name : null,
      };
    }
    return { ...SIGNED_OUT };
  } catch {
    return { ...SIGNED_OUT };
  }
}

export async function signIn(provider: AuthProvider, name: string | null = null): Promise<Account> {
  const account: Account = { signedIn: true, provider, name };
  await AsyncStorage.setItem(ACCOUNT_KEY, JSON.stringify(account));
  return account;
}

export async function signOut(): Promise<Account> {
  await AsyncStorage.removeItem(ACCOUNT_KEY);
  return { ...SIGNED_OUT };
}
