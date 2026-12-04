import QRCode from 'qrcode';
import {
  buildGuestInviteUrl,
  parseDeviceInfo,
  sanitizeText,
} from './museumLogic';
import type {
  AdminAuthStatus,
  DeviceClientHints,
  MuseumComment,
  MuseumPublicState,
  VisitorRecord,
} from './museumTypes';
import {
  DEFAULT_OFFLINE_PASSCODE,
  STATIC_GUEST_ACCESS_KEY,
  createStaticFallbackMuseumState,
} from './staticCatalog';

const STORAGE_KEYS = {
  visitors: 'museo_lumiere_local_visitors_v1',
  comments: 'museo_lumiere_local_comments_v1',
  guestKey: 'museo_lumiere_guest_key_v1',
  passcode: 'museo_lumiere_local_passcode_v1',
  cachedState: 'museo_lumiere_cached_state_v1',
};

const OFFLINE_TOKEN_PREFIX = 'offline-admin-';

let knownServerlessHost = false;

export function isServerlessHostDetected(): boolean {
  return knownServerlessHost;
}

export function setServerlessHostDetected(flag: boolean): void {
  knownServerlessHost = flag;
}

export function isOfflineAdminToken(token: string | null | undefined): boolean {
  return Boolean(token && token.startsWith(OFFLINE_TOKEN_PREFIX));
}

export function isJsonContent(res: Response): boolean {
  const ct = res.headers.get('content-type') || '';
  return ct.toLowerCase().includes('application/json');
}

function readLocalJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeLocalJson(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
}

export function getActiveOfflineGuestKey(): string {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEYS.guestKey);
    if (saved && saved.trim().length >= 8) return saved.trim();
  } catch {
    // Ignore
  }
  return STATIC_GUEST_ACCESS_KEY;
}

export function verifyGuestKeyOffline(candidate: string): boolean {
  const clean = candidate.trim();
  if (!clean) return false;
  return clean === STATIC_GUEST_ACCESS_KEY || clean === getActiveOfflineGuestKey();
}

export function getLocalVisitors(): VisitorRecord[] {
  return readLocalJson<VisitorRecord[]>(STORAGE_KEYS.visitors, []);
}

export function getLocalComments(includeDevice = false): MuseumComment[] {
  const list = readLocalJson<MuseumComment[]>(STORAGE_KEYS.comments, []);
  if (includeDevice) return list;
  return list.map(({ deviceName: _hidden, ...rest }) => rest);
}

export function getStaticOrCachedMuseumState(): MuseumPublicState {
  const base = createStaticFallbackMuseumState(window.location.origin);
  const cached = readLocalJson<Partial<MuseumPublicState> | null>(
    STORAGE_KEYS.cachedState,
    null,
  );
  const localComments = getLocalComments(false);

  if (cached && Array.isArray(cached.shelves) && cached.shelves.length > 0) {
    // Merge cached metadata while guaranteeing permanent /multimedia/ items stay present if /api/media isn't reachable
    const mergedShelves = base.shelves.map((staticShelf, idx) => {
      const cShelf = cached.shelves?.[idx];
      if (!cShelf) return staticShelf;
      if (cShelf.mediaUrl && cShelf.mediaUrl.startsWith('/multimedia/')) {
        return cShelf;
      }
      return {
        ...staticShelf,
        title: cShelf.title || staticShelf.title,
        author: cShelf.author || staticShelf.author,
        year: cShelf.year || staticShelf.year,
        description: cShelf.description || staticShelf.description,
      };
    });

    const mergedComments = [...localComments];
    if (Array.isArray(cached.comments)) {
      for (const c of cached.comments) {
        if (!mergedComments.some((existing) => existing.id === c.id)) {
          mergedComments.push(c);
        }
      }
    }

    return {
      museumName: cached.museumName || base.museumName,
      shelves: mergedShelves,
      cinema:
        cached.cinema?.videoUrl?.startsWith('/multimedia/')
          ? cached.cinema
          : base.cinema,
      music:
        Array.isArray(cached.music) &&
        cached.music.some((t) => t.audioUrl.startsWith('/multimedia/'))
          ? cached.music
          : base.music,
      comments: mergedComments,
      publicUrl: `${window.location.origin}/`,
    };
  }

  return {
    ...base,
    comments: localComments,
    publicUrl: `${window.location.origin}/`,
  };
}

export function cacheServerMuseumState(state: MuseumPublicState): void {
  writeLocalJson(STORAGE_KEYS.cachedState, state);
}

export async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit = {},
  timeoutMs = 3500,
): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

export async function verifyOfflineOrServerAuthStatus(): Promise<AdminAuthStatus> {
  try {
    const res = await fetchWithTimeout('/api/admin/status', {}, 2500);
    if (res.ok && isJsonContent(res)) {
      knownServerlessHost = false;
      return (await res.json()) as AdminAuthStatus;
    }
    knownServerlessHost = true;
  } catch {
    knownServerlessHost = true;
  }
  return {
    passcodeConfigured: true,
    needsFirstRunSetup: false,
    usingEnvPasscode: false,
  };
}

export async function loginAdminWithFallback(
  passcode: string,
  isSetup: boolean,
): Promise<{ ok: true; token: string; offline: boolean } | { ok: false; error: string }> {
  if (!knownServerlessHost) {
    try {
      const endpoint = isSetup ? '/api/admin/setup' : '/api/admin/login';
      const res = await fetchWithTimeout(
        endpoint,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ passcode }),
        },
        3500,
      );
      if (isJsonContent(res)) {
        knownServerlessHost = false;
        const data = (await res.json()) as { token?: string; error?: string };
        if (res.ok && data.token) {
          return { ok: true, token: data.token, offline: false };
        }
        return { ok: false, error: data.error || 'Clave incorrecta.' };
      }
      knownServerlessHost = true;
    } catch {
      knownServerlessHost = true;
    }
  }

  const expected =
    window.localStorage.getItem(STORAGE_KEYS.passcode) || DEFAULT_OFFLINE_PASSCODE;
  if (passcode === expected) {
    return {
      ok: true,
      token: `${OFFLINE_TOKEN_PREFIX}${Date.now()}`,
      offline: true,
    };
  }
  return { ok: false, error: 'Clave incorrecta. Intenta de nuevo.' };
}

export function registerVisitorLocally(
  name: string,
  hints: DeviceClientHints,
  options?: { id?: string; source?: string },
): VisitorRecord {
  const parsed = parseDeviceInfo(
    navigator.userAgent || '',
    navigator.maxTouchPoints || 0,
    window.screen?.width || window.innerWidth,
    window.screen?.height || window.innerHeight,
    hints,
  );
  const nowIso = new Date().toISOString();
  const record: VisitorRecord = {
    id: options?.id || `local_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    name: sanitizeText(name, 60) || 'Visitante',
    deviceName: parsed.deviceName,
    category: parsed.category,
    os: parsed.os,
    browser: parsed.browser,
    screen: parsed.screen,
    gpuRenderer: parsed.gpuRenderer,
    enteredAt: nowIso,
    lastSeenAt: nowIso,
    visitCount: 1,
    source: sanitizeText(options?.source || `Web / QR (${window.location.host})`, 120),
    storageOrigin: 'local',
  };

  const existing = getLocalVisitors();
  existing.unshift(record);
  writeLocalJson(STORAGE_KEYS.visitors, existing.slice(0, 2000));
  return record;
}

export function updateLocalVisitorLastSeen(
  visitorId: string,
  isReconnect = false,
  source?: string,
): void {
  if (!visitorId) return;
  const existing = getLocalVisitors();
  const idx = existing.findIndex((v) => v.id === visitorId);
  if (idx === -1) return;
  const current = existing[idx];
  existing[idx] = {
    ...current,
    lastSeenAt: new Date().toISOString(),
    visitCount: isReconnect
      ? (current.visitCount || 1) + 1
      : current.visitCount || 1,
    source: isReconnect && source ? sanitizeText(source, 120) : current.source,
  };
  writeLocalJson(STORAGE_KEYS.visitors, existing);
}

export function addCommentLocally(payload: {
  authorName: string;
  message: string;
  targetType: 'space' | 'shelf';
  slotIndex: number | null;
  x?: number | null;
  z?: number | null;
  clientHints?: DeviceClientHints;
}): MuseumComment[] {
  const parsed = parseDeviceInfo(
    navigator.userAgent || '',
    navigator.maxTouchPoints || 0,
    window.screen?.width || window.innerWidth,
    window.screen?.height || window.innerHeight,
    payload.clientHints || {},
  );

  const comment: MuseumComment = {
    id: `local-c-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    authorName: sanitizeText(payload.authorName, 60) || 'Visitante',
    message: sanitizeText(payload.message, 400),
    targetType: payload.targetType,
    slotIndex: payload.slotIndex,
    x: payload.x ?? null,
    z: payload.z ?? null,
    deviceName: parsed.deviceName,
    createdAt: new Date().toISOString(),
  };

  const existing = getLocalComments(true);
  existing.unshift(comment);
  writeLocalJson(STORAGE_KEYS.comments, existing.slice(0, 500));
  return getLocalComments(false);
}

export function deleteLocalComment(id: string): MuseumComment[] {
  const next = getLocalComments(true).filter((c) => c.id !== id);
  writeLocalJson(STORAGE_KEYS.comments, next);
  return next;
}

export function updateLocalPasscode(newPasscode: string): void {
  window.localStorage.setItem(STORAGE_KEYS.passcode, newPasscode);
}

export async function generateClientQrBundle(): Promise<{
  guestUrl: string;
  qrDataUrl: string;
  guestAccessKey: string;
}> {
  const guestUrl = `${window.location.origin.replace(/\/+$/, '')}/`;
  const qrDataUrl = await QRCode.toDataURL(guestUrl, {
    width: 360,
    margin: 2,
    color: {
      dark: '#14110F',
      light: '#F7F4EE',
    },
  });
  return { guestUrl, qrDataUrl, guestAccessKey: getActiveOfflineGuestKey() };
}
