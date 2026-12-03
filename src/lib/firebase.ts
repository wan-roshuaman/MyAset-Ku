import { initializeApp, getApps, getApp, deleteApp } from 'firebase/app';
import {
  getAuth,
  browserLocalPersistence,
  setPersistence,
  createUserWithEmailAndPassword,
  signOut as firebaseSignOut,
} from 'firebase/auth';
import { getFirestore, doc, getDocFromServer } from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import { getFunctions } from 'firebase/functions';
import { initializeAppCheck, ReCaptchaV3Provider } from 'firebase/app-check';
interface AppletFirebaseConfig {
  apiKey?: string;
  authDomain?: string;
  projectId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId?: string;
  firestoreDatabaseId?: string;
  recaptchaSiteKey?: string;
}

const appletConfigModules = import.meta.glob<{ default?: AppletFirebaseConfig }>(
  '../../firebase-applet-config.json',
  { eager: true }
);
const appletConfig: AppletFirebaseConfig = Object.values(appletConfigModules)[0]?.default ?? {};

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || appletConfig.apiKey || '',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || appletConfig.authDomain || '',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || appletConfig.projectId || '',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || appletConfig.storageBucket || '',
  messagingSenderId:
    import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || appletConfig.messagingSenderId || '',
  appId: import.meta.env.VITE_FIREBASE_APP_ID || appletConfig.appId || '',
};

const firestoreDatabaseId =
  import.meta.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID || appletConfig.firestoreDatabaseId || '';

const functionsRegion = import.meta.env.VITE_FUNCTIONS_REGION || 'asia-southeast1';
const appCheckSiteKey =
  import.meta.env.VITE_FIREBASE_APP_CHECK_SITE_KEY || appletConfig.recaptchaSiteKey || '';

export const isAppCheckConfigured = Boolean(appCheckSiteKey);
export const activeFirestoreDatabaseId = firestoreDatabaseId || '(default)';
export const activeFunctionsRegion = functionsRegion;
export const activeFirebaseProjectId = firebaseConfig.projectId || 'ivory-tide-zkpm1';
export const MEMBER_AUTH_DOMAIN = 'myasetku.local';

export function toMemberAuthEmail(userId: string): string {
  const clean = userId.trim().toLowerCase().replace(/[^a-z0-9_.-]/g, '');
  return `${clean}@${MEMBER_AUTH_DOMAIN}`;
}

export const app = getApps().length ? getApp() : initializeApp(firebaseConfig);

if (typeof window !== 'undefined' && appCheckSiteKey) {
  try {
    if (import.meta.env.DEV && import.meta.env.VITE_APP_CHECK_DEBUG_TOKEN === 'true') {
      (window as unknown as { FIREBASE_APPCHECK_DEBUG_TOKEN?: boolean }).FIREBASE_APPCHECK_DEBUG_TOKEN = true;
    }
    initializeAppCheck(app, {
      provider: new ReCaptchaV3Provider(appCheckSiteKey),
      isTokenAutoRefreshEnabled: true,
    });
  } catch (err) {
    console.warn('App Check tidak dapat dimulakan:', err);
  }
}

export const auth = getAuth(app);
setPersistence(auth, browserLocalPersistence).catch((err) => {
  console.warn('Kegagalan menetapkan ketekalan sesi:', err);
});

export const db =
  firestoreDatabaseId && firestoreDatabaseId !== '(default)'
    ? getFirestore(app, firestoreDatabaseId)
    : getFirestore(app);

export const storage = getStorage(app);
export const functions = getFunctions(app, functionsRegion);

/**
 * Mencipta pengguna Firebase Auth baharu menggunakan aplikasi sekunder supaya sesi pentadbir semasa tidak log keluar.
 */
export async function createSecondaryMemberAccount(
  userId: string,
  password: string
): Promise<string> {
  const secondaryName = `member-provisioning-${Date.now()}`;
  const secondaryApp = initializeApp(firebaseConfig, secondaryName);
  const secondaryAuth = getAuth(secondaryApp);
  try {
    const email = toMemberAuthEmail(userId);
    const cred = await createUserWithEmailAndPassword(secondaryAuth, email, password);
    return cred.user.uid;
  } finally {
    await firebaseSignOut(secondaryAuth).catch(() => {});
    await deleteApp(secondaryApp).catch(() => {});
  }
}

export async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Sila semak konfigurasi Firebase anda. Klien berada di luar talian.');
      return false;
    }
    // Ralat permission-denied bermakna sambungan pelayan Firestore berjaya dicapai.
    return true;
  }
}

testConnection();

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
  console.error('Ralat Firestore: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}
