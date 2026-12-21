import { initializeApp, getApps, getApp, FirebaseApp } from 'firebase/app';
import {
  getAuth,
  signInWithPopup,
  GoogleAuthProvider,
  onAuthStateChanged,
  User,
  signOut,
  Auth,
} from 'firebase/auth';

const env = ((import.meta as any)?.env || {}) as Record<string, string | undefined>;

const firebaseConfig = {
  apiKey: (env.VITE_FIREBASE_API_KEY || '').trim(),
  authDomain: (env.VITE_FIREBASE_AUTH_DOMAIN || '').trim(),
  projectId: (env.VITE_FIREBASE_PROJECT_ID || '').trim(),
  storageBucket: (env.VITE_FIREBASE_STORAGE_BUCKET || '').trim(),
  messagingSenderId: (env.VITE_FIREBASE_MESSAGING_SENDER_ID || '').trim(),
  appId: (env.VITE_FIREBASE_APP_ID || '').trim(),
};

export function isFirebaseConfigured(): boolean {
  return Boolean(firebaseConfig.apiKey && firebaseConfig.authDomain && firebaseConfig.projectId);
}

let app: FirebaseApp | null = null;
let authInstance: Auth | null = null;
let provider: GoogleAuthProvider | null = null;

export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';

if (isFirebaseConfigured()) {
  app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApp();
  authInstance = getAuth(app);
  provider = new GoogleAuthProvider();
  provider.addScope(DRIVE_SCOPE);
  provider.addScope('email');
  provider.addScope('profile');
  provider.setCustomParameters({
    prompt: 'select_account',
  });
}

export const auth = authInstance;

let isSigningIn = false;
// Cache the access token in memory (Strictly NOT in localStorage/sessionStorage)
let cachedAccessToken: string | null = null;

export interface AuthState {
  user: User | null;
  isAuthenticated: boolean;
  accessToken: string | null;
}

/**
 * Initialize auth state listener safely. When optional Firebase Drive credentials
 * are not configured, immediately resolves to signed-out offline/local state.
 */
export const initAuth = (onAuthChange: (state: AuthState) => void) => {
  if (!authInstance) {
    onAuthChange({
      user: null,
      isAuthenticated: false,
      accessToken: null,
    });
    return () => {};
  }

  return onAuthStateChanged(authInstance, async (user: User | null) => {
    if (user && cachedAccessToken) {
      onAuthChange({
        user,
        isAuthenticated: true,
        accessToken: cachedAccessToken,
      });
    } else if (user && !cachedAccessToken && !isSigningIn) {
      onAuthChange({
        user,
        isAuthenticated: false,
        accessToken: null,
      });
    } else {
      cachedAccessToken = null;
      onAuthChange({
        user: null,
        isAuthenticated: false,
        accessToken: null,
      });
    }
  });
};

/**
 * Sign in with Google Popup (must be called from a user interaction like a button click)
 */
export const googleSignIn = async (): Promise<{ user: User; accessToken: string }> => {
  if (!authInstance || !provider) {
    throw new Error(
      'Sinkronisasi Google Drive belum dikonfigurasi. Isi variabel VITE_FIREBASE_* di file .env (lihat .env.example) jika ingin mengaktifkan cadangan Google Drive.'
    );
  }

  try {
    isSigningIn = true;
    const result = await signInWithPopup(authInstance, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);

    if (!credential?.accessToken) {
      throw new Error('Gagal mendapatkan token akses Google Drive. Pastikan izin telah diberikan.');
    }

    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } catch (error: any) {
    if (error?.code === 'auth/popup-closed-by-user') {
      throw new Error('Jendela masuk Google ditutup sebelum proses selesai.');
    }
    if (error?.code === 'auth/popup-blocked') {
      throw new Error('Popup login diblokir oleh browser. Izinkan popup untuk situs ini lalu coba lagi.');
    }
    console.error('Sign in error:', error);
    throw error;
  } finally {
    isSigningIn = false;
  }
};

/**
 * Retrieve cached in-memory access token
 */
export const getAccessToken = async (): Promise<string | null> => {
  return cachedAccessToken;
};

/**
 * Sign out and clear in-memory access token
 */
export const logout = async (): Promise<void> => {
  cachedAccessToken = null;
  if (authInstance) {
    await signOut(authInstance);
  }
};
