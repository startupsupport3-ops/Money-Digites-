import { initializeApp, getApps, getApp, FirebaseApp } from 'firebase/app';
import {
  getAuth,
  initializeAuth,
  browserLocalPersistence,
  browserSessionPersistence,
  indexedDBLocalPersistence,
  browserPopupRedirectResolver,
  Auth,
} from 'firebase/auth';
import { getFirestore, Firestore, doc, getDocFromServer } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import { resolveFirebaseClientConfig } from './utils/firebaseAuthConfig';

const PRIMARY_APP_NAME = '[DEFAULT]';
const ADMIN_CLOUD_APP_NAME = '[KUTUMBA_ADMIN_CLOUD]';

// Preserve projectId, appId, apiKey, and firestoreDatabaseId while resolving authDomain
// cleanly to same-origin when hosted externally over HTTPS (e.g. Render /__/auth/* proxy).
export const resolvedFirebaseConfig = resolveFirebaseClientConfig(firebaseConfig);

function initBrowserAuthWithFallback(app: FirebaseApp): Auth {
  if (typeof window === 'undefined') {
    return getAuth(app);
  }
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
    // Already initialized (e.g., hot reload or existing provider instance)
    return getAuth(app);
  }
}

export const firebaseApp: FirebaseApp =
  getApps().some((a) => a.name === PRIMARY_APP_NAME)
    ? getApp(PRIMARY_APP_NAME)
    : initializeApp(resolvedFirebaseConfig);

export const db: Firestore = getFirestore(firebaseApp, resolvedFirebaseConfig.firestoreDatabaseId);
export const auth: Auth = initBrowserAuthWithFallback(firebaseApp);

export const adminFirebaseApp: FirebaseApp =
  getApps().some((a) => a.name === ADMIN_CLOUD_APP_NAME)
    ? getApp(ADMIN_CLOUD_APP_NAME)
    : initializeApp(resolvedFirebaseConfig, ADMIN_CLOUD_APP_NAME);

export const adminDb: Firestore = getFirestore(
  adminFirebaseApp,
  resolvedFirebaseConfig.firestoreDatabaseId
);
export const adminAuth: Auth = initBrowserAuthWithFallback(adminFirebaseApp);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration (Firestore client appears offline).');
      return false;
    }
    // Missing document ('not-found') or permission check still proves live server reachability
    return true;
  }
}

void testConnection();
