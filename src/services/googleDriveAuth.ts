import { initializeApp, getApps, getApp, FirebaseApp } from 'firebase/app';
import {
  getAuth,
  initializeAuth,
  browserLocalPersistence,
  browserSessionPersistence,
  indexedDBLocalPersistence,
  browserPopupRedirectResolver,
  GoogleAuthProvider,
  signInWithPopup,
  onAuthStateChanged,
  signOut,
  User,
  Auth,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import { resolveFirebaseClientConfig } from '../utils/firebaseAuthConfig';

// Least-privilege scope: strictly manages files/folders created by Kutumba Finance in Google Drive.
export const DRIVE_SCOPES = ['https://www.googleapis.com/auth/drive.file'] as const;

// Isolated secondary Firebase Auth app dedicated exclusively to Google Drive OAuth,
// preventing Drive connection/disconnection from interfering with the user's primary workspace login.
const DRIVE_APP_NAME = 'kutumba-drive-oauth';
const resolvedDriveConfig = resolveFirebaseClientConfig(firebaseConfig);

let driveAppInstance: FirebaseApp | null = null;
function getDriveFirebaseApp(): FirebaseApp {
  if (driveAppInstance) return driveAppInstance;
  const existing = getApps().find((a) => a.name === DRIVE_APP_NAME);
  driveAppInstance = existing
    ? getApp(DRIVE_APP_NAME)
    : initializeApp(resolvedDriveConfig, DRIVE_APP_NAME);
  return driveAppInstance;
}

function initDriveAuth(app: FirebaseApp): Auth {
  if (typeof window === 'undefined') return getAuth(app);
  try {
    return initializeAuth(app, {
      popupRedirectResolver: browserPopupRedirectResolver,
      persistence: [
        indexedDBLocalPersistence,
        browserLocalPersistence,
        browserSessionPersistence,
      ],
    });
  } catch {
    return getAuth(app);
  }
}

const driveAuth = initDriveAuth(getDriveFirebaseApp());
const provider = new GoogleAuthProvider();
DRIVE_SCOPES.forEach((scope) => provider.addScope(scope));
provider.setCustomParameters({
  prompt: 'select_account consent',
  include_granted_scopes: 'true',
});

// Strict security requirement: hold the short-lived OAuth access token ONLY in memory.
// Never store raw OAuth access tokens in localStorage or sessionStorage.
let cachedAccessToken: string | null = null;
let cachedTokenObtainedAt = 0;
let isSigningIn = false;

const ACCESS_TOKEN_MAX_AGE_MS = 50 * 60 * 1000; // Refresh/re-prompt after 50 minutes

export interface GoogleDriveSessionState {
  hasLiveToken: boolean;
  email: string | null;
  displayName: string | null;
}

export function initDriveAuthListener(
  onUpdate: (state: GoogleDriveSessionState) => void
): () => void {
  return onAuthStateChanged(driveAuth, (user: User | null) => {
    if (!user) {
      cachedAccessToken = null;
      cachedTokenObtainedAt = 0;
      onUpdate({ hasLiveToken: false, email: null, displayName: null });
      return;
    }
    if (!isSigningIn && cachedAccessToken) {
      const expired = Date.now() - cachedTokenObtainedAt > ACCESS_TOKEN_MAX_AGE_MS;
      if (expired) {
        cachedAccessToken = null;
      }
    }
    onUpdate({
      hasLiveToken: Boolean(cachedAccessToken),
      email: user.email || null,
      displayName: user.displayName || null,
    });
  });
}

export async function signInToGoogleDrive(): Promise<{
  accessToken: string;
  email: string | null;
  displayName: string | null;
}> {
  if (isSigningIn) {
    throw new Error('Google Drive authorization is already open. Please finish or close the existing popup.');
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('Internet connection is required to authorize Google Drive.');
  }

  isSigningIn = true;
  try {
    const result = await signInWithPopup(driveAuth, provider, browserPopupRedirectResolver);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Google authorization did not return a Drive access token.');
    }
    cachedAccessToken = credential.accessToken;
    cachedTokenObtainedAt = Date.now();
    return {
      accessToken: cachedAccessToken,
      email: result.user.email || null,
      displayName: result.user.displayName || null,
    };
  } catch (err: any) {
    const code = String(err?.code || '');
    if (code === 'auth/popup-blocked') {
      throw new Error(
        'Popup blocked by browser. Please allow popups for this site or open TM Cashbook in a direct browser tab and click Connect Google Drive again.'
      );
    }
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      throw new Error('Google sign-in popup was closed before completing authorization.');
    }
    if (code === 'auth/unauthorized-domain') {
      const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
      throw new Error(
        `Domain "${host}" is not authorized in Firebase Authentication. Open TM Cashbook from the authorized preview URL or add "${host}" to Firebase Authorized Domains.`
      );
    }
    throw err;
  } finally {
    isSigningIn = false;
  }
}

export function getInMemoryDriveToken(): string | null {
  if (!cachedAccessToken) return null;
  if (Date.now() - cachedTokenObtainedAt > ACCESS_TOKEN_MAX_AGE_MS) {
    cachedAccessToken = null;
    return null;
  }
  return cachedAccessToken;
}

export function clearInMemoryDriveToken(): void {
  cachedAccessToken = null;
  cachedTokenObtainedAt = 0;
}

export async function signOutFromGoogleDrive(): Promise<void> {
  cachedAccessToken = null;
  cachedTokenObtainedAt = 0;
  try {
    await signOut(driveAuth);
  } catch {
    // Ignore offline sign-out errors after memory token has been cleared
  }
}

export function getCurrentGoogleUser(): { email: string | null; displayName: string | null } {
  const user = driveAuth.currentUser;
  return {
    email: user?.email || null,
    displayName: user?.displayName || null,
  };
}
