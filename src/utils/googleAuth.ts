import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  browserPopupRedirectResolver,
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export const GOOGLE_SHEETS_SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
];

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);

const provider = new GoogleAuthProvider();
for (const scope of GOOGLE_SHEETS_SCOPES) {
  provider.addScope(scope);
}
provider.setCustomParameters({
  prompt: 'select_account',
});

let isSigningIn = false;
// Keep access token strictly in memory — never persist tokens in localStorage or sessionStorage
let cachedAccessToken: string | null = null;

export function isEmbeddedInIframe(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function formatGoogleAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code ?? '')
      : '';
  const hostname =
    typeof window !== 'undefined' ? window.location.hostname : '';

  switch (code) {
    case 'auth/unauthorized-domain':
      return `โดเมน "${hostname}" ยังไม่ได้รับอนุญาตให้เข้าสู่ระบบ Google ใน Firebase Console (กรุณาเพิ่มโดเมนนี้ใน Authentication → Settings → Authorized domains หรือเปิดแอปจากลิงก์ที่ได้รับอนุญาต)`;
    case 'auth/popup-blocked':
      return 'เบราว์เซอร์หรือหน้าต่าง Preview บล็อกป๊อปอัป (Pop-up) กรุณาอนุญาตป๊อปอัป หรือกด “เปิดแอปในแท็บใหม่” แล้วลองล็อคอินอีกครั้ง';
    case 'auth/popup-closed-by-user':
      return 'หน้าต่างเข้าสู่ระบบ Google ถูกปิดก่อนเสร็จสิ้น กรุณากด Sign in with Google อีกครั้ง';
    case 'auth/cancelled-popup-request':
      return 'มีหน้าต่างเข้าสู่ระบบเปิดค้างอยู่ กรุณารอสักครู่หรือรีเฟรชหน้าแล้วลองใหม่';
    case 'auth/operation-not-allowed':
      return 'ยังไม่ได้เปิดใช้งาน Google Sign-In ในโปรเจกต์ Firebase นี้';
    case 'auth/network-request-failed':
      return 'ไม่สามารถเชื่อมต่ออินเทอร์เน็ตได้ กรุณาตรวจสอบการเชื่อมต่อแล้วลองใหม่';
    case 'auth/invalid-api-key':
    case 'auth/configuration-not-found':
      return `การตั้งค่า Firebase Authentication ไม่ถูกต้อง (${code})`;
    default: {
      const msg = err instanceof Error ? err.message : 'กรุณาลองอีกครั้ง';
      return code
        ? `ไม่สามารถเข้าสู่ระบบ Google ได้ (${code}): ${msg}`
        : `ไม่สามารถเข้าสู่ระบบ Google ได้: ${msg}`;
    }
  }
}

export const initAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void
) => {
  return onAuthStateChanged(auth, async (user: User | null) => {
    if (user) {
      if (cachedAccessToken) {
        onAuthSuccess?.(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        onAuthFailure?.();
      }
    } else {
      cachedAccessToken = null;
      onAuthFailure?.();
    }
  });
};

export const googleSignIn = async (): Promise<{
  user: User;
  accessToken: string;
}> => {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(
      auth,
      provider,
      browserPopupRedirectResolver
    );
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('ไม่ได้รับสิทธิ์การเข้าถึง Google Sheets กรุณาลองเข้าสู่ระบบอีกครั้ง');
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
};

export const getAccessToken = (): string | null => cachedAccessToken;

export const clearAccessToken = (): void => {
  cachedAccessToken = null;
};

export const logoutGoogle = async (): Promise<void> => {
  await auth.signOut();
  cachedAccessToken = null;
};
