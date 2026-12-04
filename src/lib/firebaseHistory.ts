import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  getAuth,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  Timestamp,
  collection,
  doc,
  getDocFromServer,
  getFirestore,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { sanitizeText } from './museumLogic';
import type { DeviceInfo, VisitorRecord } from './museumTypes';

export const ADMIN_ALLOWED_EMAIL = 'jhonmavisoy12@gmail.com';
const ACTIVE_GUEST_SESSION_KEY = 'museo_lumiere_active_guest_session_v1';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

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
  path: string | null,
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

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.includes('the client is offline')
    ) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
testConnection();

export interface StoredGuestSession {
  visitId: string;
  sessionToken: string;
  name: string;
  enteredAt: string;
}

export function getSavedGuestSession(): StoredGuestSession | null {
  try {
    const raw = window.localStorage.getItem(ACTIVE_GUEST_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredGuestSession>;
    if (
      typeof parsed.visitId === 'string' &&
      /^[a-zA-Z0-9_-]{4,128}$/.test(parsed.visitId) &&
      typeof parsed.sessionToken === 'string' &&
      /^[a-zA-Z0-9_-]{16,128}$/.test(parsed.sessionToken) &&
      typeof parsed.name === 'string' &&
      parsed.name.trim().length > 0
    ) {
      return {
        visitId: parsed.visitId,
        sessionToken: parsed.sessionToken,
        name: parsed.name,
        enteredAt:
          typeof parsed.enteredAt === 'string'
            ? parsed.enteredAt
            : new Date().toISOString(),
      };
    }
  } catch {
    // Ignore storage read failure
  }
  return null;
}

export function saveGuestSession(session: StoredGuestSession): void {
  try {
    window.localStorage.setItem(
      ACTIVE_GUEST_SESSION_KEY,
      JSON.stringify(session),
    );
  } catch {
    // Ignore storage quota error
  }
}

export function detectEntrySourceLabel(): string {
  try {
    const ref = document.referrer || '';
    if (ref.includes('qr.codes')) {
      return 'QR Escaneado (qr.codes)';
    }
    const params = new URLSearchParams(window.location.search);
    if (params.get('vista') === 'invitado') {
      return `Invitado (${window.location.host})`;
    }
    return `Web / QR (${window.location.host})`;
  } catch {
    return 'Web / QR';
  }
}

function generateSafeId(prefix: string): string {
  const bytes = new Uint8Array(12);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(
    '',
  );
  return `${prefix}${Date.now()}_${hex}`;
}

export async function createCloudVisitEntry(params: {
  visitId?: string;
  sessionToken?: string;
  name: string;
  deviceInfo: DeviceInfo;
  source?: string;
}): Promise<{ visitId: string; sessionToken: string } | null> {
  const visitId =
    params.visitId && /^[a-zA-Z0-9_-]{4,128}$/.test(params.visitId)
      ? params.visitId
      : generateSafeId('vis_');
  const sessionToken =
    params.sessionToken && /^[a-zA-Z0-9_-]{16,128}$/.test(params.sessionToken)
      ? params.sessionToken
      : generateSafeId('tok_');

  const safeName = sanitizeText(params.name, 60) || 'Visitante';
  const safeDevice =
    sanitizeText(params.deviceInfo.deviceName, 120) || 'Dispositivo Desconocido';
  const safeCategory = sanitizeText(params.deviceInfo.category, 40) || 'Móvil';
  const safeOs = sanitizeText(params.deviceInfo.os, 50) || 'Desconocido';
  const safeBrowser =
    sanitizeText(params.deviceInfo.browser, 50) || 'Navegador Web';
  const safeScreen =
    sanitizeText(params.deviceInfo.screen, 40) || 'Desconocida';
  const safeGpu = sanitizeText(params.deviceInfo.gpuRenderer, 120);
  const safeSource =
    sanitizeText(params.source || detectEntrySourceLabel(), 120) || 'Web / QR';

  const payload: Record<string, unknown> = {
    name: safeName,
    deviceName: safeDevice,
    category: safeCategory,
    os: safeOs,
    browser: safeBrowser,
    screen: safeScreen,
    sessionToken,
    source: safeSource,
    visitCount: 1,
    enteredAt: serverTimestamp(),
    lastSeenAt: serverTimestamp(),
  };

  if (safeGpu) {
    payload.gpuRenderer = safeGpu;
  }

  const docPath = `visit_history/${visitId}`;
  try {
    await setDoc(doc(db, 'visit_history', visitId), payload);
    return { visitId, sessionToken };
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.CREATE, docPath);
    } catch {
      // Allow museum tour to continue smoothly even if cloud write fails offline
    }
    return null;
  }
}

export async function refreshCloudVisitHeartbeat(
  visitId: string,
  _sessionToken: string,
  isReconnect = false,
  source?: string,
): Promise<boolean> {
  if (!/^[a-zA-Z0-9_-]{4,128}$/.test(visitId)) return false;
  const docPath = `visit_history/${visitId}`;
  try {
    const payload: Record<string, unknown> = {
      lastSeenAt: serverTimestamp(),
    };
    if (isReconnect) {
      payload.visitCount = increment(1);
      payload.source = sanitizeText(
        source || detectEntrySourceLabel(),
        120,
      ) || 'Web / QR';
    }
    await updateDoc(doc(db, 'visit_history', visitId), payload);
    return true;
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.UPDATE, docPath);
    } catch {
      // Fail quietly for background heartbeat
    }
    return false;
  }
}

export function isAuthorizedCloudAdmin(user: User | null): boolean {
  return Boolean(
    user &&
      user.emailVerified &&
      user.email &&
      user.email.toLowerCase() === ADMIN_ALLOWED_EMAIL,
  );
}

export function onAdminAuthStateChanged(
  callback: (user: User | null) => void,
): () => void {
  return onAuthStateChanged(auth, callback);
}

export async function signInAdminWithGoogle(): Promise<User> {
  const credential = await signInWithPopup(auth, googleProvider);
  return credential.user;
}

export async function signOutAdminGoogle(): Promise<void> {
  await signOut(auth);
}

function toIsoString(value: unknown, fallbackIso: string): string {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (
    value &&
    typeof value === 'object' &&
    'toDate' in value &&
    typeof (value as { toDate: () => Date }).toDate === 'function'
  ) {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof value === 'string' && value.length > 0) {
    return value;
  }
  return fallbackIso;
}

export function subscribeAdminCloudHistory(
  onRecords: (records: VisitorRecord[]) => void,
  onError?: (err: Error) => void,
): () => void {
  if (!isAuthorizedCloudAdmin(auth.currentUser)) {
    return () => {};
  }

  const path = 'visit_history';
  const q = query(
    collection(db, path),
    orderBy('lastSeenAt', 'desc'),
    limit(500),
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const nowIso = new Date().toISOString();
      const list: VisitorRecord[] = snapshot.docs.map((snap) => {
        const d = snap.data() as Record<string, unknown>;
        const enteredAt = toIsoString(d.enteredAt, nowIso);
        const lastSeenAt = toIsoString(d.lastSeenAt, enteredAt);
        const category =
          d.category === 'Móvil' ||
          d.category === 'Tablet' ||
          d.category === 'Laptop / Escritorio'
            ? d.category
            : 'Móvil';

        return {
          id: snap.id,
          name: typeof d.name === 'string' ? d.name : 'Visitante',
          deviceName:
            typeof d.deviceName === 'string'
              ? d.deviceName
              : 'Dispositivo Desconocido',
          category,
          os: typeof d.os === 'string' ? d.os : 'Desconocido',
          browser: typeof d.browser === 'string' ? d.browser : 'Navegador Web',
          screen: typeof d.screen === 'string' ? d.screen : 'Desconocida',
          gpuRenderer:
            typeof d.gpuRenderer === 'string' && d.gpuRenderer
              ? d.gpuRenderer
              : undefined,
          enteredAt,
          lastSeenAt,
          visitCount:
            typeof d.visitCount === 'number' && Number.isFinite(d.visitCount)
              ? d.visitCount
              : 1,
          source: typeof d.source === 'string' ? d.source : undefined,
          storageOrigin: 'cloud',
        };
      });
      onRecords(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped);
        }
      }
    },
  );
}
