import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  browserPopupRedirectResolver,
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export const GOOGLE_SHEETS_SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
];

const REDIRECT_PENDING_KEY = 'rd_paper_stock_auth_redirect';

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
let redirectResultResolved = false;
let redirectResultPromise: Promise<{
  user: User;
  accessToken: string;
  fromRedirect: true;
} | null> | null = null;

export function isEmbeddedInIframe(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function isInAppBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /Line\/|FBAN|FBAV|FB_IAB|Instagram|MicroMessenger|BytedanceWebview|TikTok|; wv\)/i.test(
    ua
  );
}

export function isStandalonePwa(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia?.('(display-mode: standalone)').matches === true ||
    nav.standalone === true
  );
}

export function isMobileOrStandalone(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || isStandalonePwa();
}

function markRedirectPending(): void {
  try {
    window.sessionStorage.setItem(REDIRECT_PENDING_KEY, '1');
  } catch {
    // Ignore storage errors
  }
}

function consumeRedirectPending(): boolean {
  try {
    const val = window.sessionStorage.getItem(REDIRECT_PENDING_KEY);
    if (val === '1') {
      window.sessionStorage.removeItem(REDIRECT_PENDING_KEY);
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function hasRedirectPending(): boolean {
  try {
    return window.sessionStorage.getItem(REDIRECT_PENDING_KEY) === '1';
  } catch {
    return false;
  }
}

export function formatGoogleAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code ?? '')
      : '';
  const rawMsg = err instanceof Error ? err.message : '';
  const hostname =
    typeof window !== 'undefined' ? window.location.hostname : '';

  if (/disallowed_useragent/i.test(rawMsg)) {
    return 'Google ไม่อนุญาตให้ล็อคอินผ่านเบราว์เซอร์ภายในแอป (เช่น LINE, Facebook, Instagram) กรุณาเปิดลิงก์นี้ด้วย Safari หรือ Chrome แล้วลองอีกครั้ง';
  }

  switch (code) {
    case 'auth/unauthorized-domain':
      return `โดเมน "${hostname}" ยังไม่ได้รับอนุญาตให้เข้าสู่ระบบ Google ใน Firebase Console (กรุณาเพิ่มโดเมนนี้ใน Authentication → Settings → Authorized domains)`;
    case 'auth/popup-blocked':
      return 'เบราว์เซอร์มือถือบล็อกป๊อปอัป (Pop-up) กรุณากดปุ่ม “เข้าสู่ระบบแบบเปลี่ยนหน้า (สำหรับมือถือ)” ด้านล่างแทน';
    case 'auth/popup-closed-by-user':
    case 'auth/user-cancelled':
      return 'หน้าต่างเข้าสู่ระบบ Google ถูกปิดก่อนเสร็จสิ้น หากเป็นบนมือถือให้ลองกด “เข้าสู่ระบบแบบเปลี่ยนหน้า (สำหรับมือถือ)”';
    case 'auth/cancelled-popup-request':
      return 'มีหน้าต่างเข้าสู่ระบบเปิดค้างอยู่ กรุณารอสักครู่หรือรีเฟรชหน้าแล้วลองใหม่';
    case 'auth/operation-not-supported-in-this-environment':
    case 'auth/web-storage-unsupported':
      return 'เบราว์เซอร์นี้ไม่รองรับป๊อปอัปหรือคุกกี้บุคคลที่สาม กรุณาเปิดใน Chrome/Safari หรือกด “เข้าสู่ระบบแบบเปลี่ยนหน้า (สำหรับมือถือ)”';
    case 'auth/operation-not-allowed':
      return 'ยังไม่ได้เปิดใช้งาน Google Sign-In ในโปรเจกต์ Firebase นี้';
    case 'auth/network-request-failed':
      return 'ไม่สามารถเชื่อมต่ออินเทอร์เน็ตได้ กรุณาตรวจสอบการเชื่อมต่อแล้วลองใหม่';
    case 'auth/internal-error':
      return 'เกิดข้อผิดพลาดระหว่างยืนยันตัวตนกับ Google บนมือถือ กรุณาลองกด “เข้าสู่ระบบแบบเปลี่ยนหน้า (สำหรับมือถือ)” หรือเปิดด้วย Chrome/Safari';
    case 'auth/invalid-api-key':
    case 'auth/configuration-not-found':
      return `การตั้งค่า Firebase Authentication ไม่ถูกต้อง (${code})`;
    default: {
      const msg = rawMsg || 'กรุณาลองอีกครั้ง';
      return code
        ? `ไม่สามารถเข้าสู่ระบบ Google ได้ (${code}): ${msg}`
        : `ไม่สามารถเข้าสู่ระบบ Google ได้: ${msg}`;
    }
  }
}

function checkRedirectResultOnce(): Promise<{
  user: User;
  accessToken: string;
  fromRedirect: true;
} | null> {
  if (!redirectResultPromise) {
    redirectResultPromise = (async () => {
      try {
        const result = await getRedirectResult(auth, browserPopupRedirectResolver);
        if (!result) return null;
        const credential = GoogleAuthProvider.credentialFromResult(result);
        if (!credential?.accessToken) {
          throw new Error('ไม่ได้รับสิทธิ์การเข้าถึง Google Sheets กรุณาลองเข้าสู่ระบบอีกครั้ง');
        }
        cachedAccessToken = credential.accessToken;
        return {
          user: result.user,
          accessToken: cachedAccessToken,
          fromRedirect: true as const,
        };
      } finally {
        redirectResultResolved = true;
      }
    })();
  }
  return redirectResultPromise;
}

export const initAuth = (
  onAuthSuccess?: (user: User, token: string, fromRedirect?: boolean) => void,
  onAuthFailure?: () => void,
  onAuthError?: (err: unknown) => void
) => {
  let active = true;
  const wasRedirectPending = hasRedirectPending();

  const redirectCheck = checkRedirectResultOnce()
    .then((redirectRes) => {
      if (!active) return;
      const consumed = consumeRedirectPending();
      if (redirectRes) {
        onAuthSuccess?.(redirectRes.user, redirectRes.accessToken, true);
      } else if (consumed) {
        // Redirect returned without a result (e.g. blocked third-party storage on Safari ITP)
        onAuthError?.(
          new Error(
            'เบราว์เซอร์มือถือบล็อกการส่งต่อเซสชันหลังเปลี่ยนหน้า (เช่น โหมดส่วนตัว หรือ Prevent Cross-Site Tracking ใน Safari) กรุณาลองเปิดด้วย Chrome หรือปิดการป้องกันการติดตามข้ามเว็บไซต์แล้วลองอีกครั้ง'
          )
        );
        onAuthFailure?.();
      }
    })
    .catch((err) => {
      consumeRedirectPending();
      if (!active) return;
      console.error('Google redirect sign-in failed:', err);
      onAuthError?.(err);
      onAuthFailure?.();
    });

  const unsubscribe = onAuthStateChanged(auth, async (user: User | null) => {
    if (!redirectResultResolved) {
      await redirectCheck;
    }
    if (!active) return;

    if (user) {
      if (cachedAccessToken) {
        onAuthSuccess?.(user, cachedAccessToken, false);
      } else if (!isSigningIn && !wasRedirectPending) {
        cachedAccessToken = null;
        onAuthFailure?.();
      }
    } else if (!isSigningIn && !wasRedirectPending) {
      cachedAccessToken = null;
      onAuthFailure?.();
    }
  });

  return () => {
    active = false;
    unsubscribe();
  };
};

export const googleSignIn = async (): Promise<{
  user: User;
  accessToken: string;
}> => {
  try {
    isSigningIn = true;
    // Invoke synchronously inside user click handler so mobile Safari keeps user gesture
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

export const googleSignInRedirect = async (): Promise<void> => {
  isSigningIn = true;
  markRedirectPending();
  try {
    await signInWithRedirect(auth, provider, browserPopupRedirectResolver);
  } catch (err) {
    consumeRedirectPending();
    isSigningIn = false;
    throw err;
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
