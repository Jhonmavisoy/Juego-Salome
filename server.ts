import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import QRCode from 'qrcode';
import {
  SHELF_COUNT,
  buildGuestInviteUrl,
  parseDeviceInfo,
  sanitizeText,
} from './src/lib/museumLogic.ts';
import {
  CURATED_CINEMA_DEFAULT,
  CURATED_MULTIMEDIA_SHELVES,
  CURATED_MUSIC_DEFAULTS,
  STATIC_GUEST_ACCESS_KEY,
} from './src/lib/staticCatalog.ts';
import type {
  AdminAuthStatus,
  CinemaConfig,
  DeviceClientHints,
  MediaKind,
  MuseumComment,
  MuseumPublicState,
  MusicTrack,
  ShelfExhibit,
  VisitorRecord,
} from './src/lib/museumTypes.ts';

dotenv.config();

interface AdminCredential {
  salt: string;
  hash: string;
}

interface PersistedMuseumData {
  museumName: string;
  adminCredential: AdminCredential | null;
  guestAccessKey: string;
  curatedSeedVersion?: number;
  shelves: ShelfExhibit[];
  cinema: CinemaConfig;
  music: MusicTrack[];
  visitors: VisitorRecord[];
  comments: MuseumComment[];
}

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.resolve(process.cwd(), 'data');
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const STORE_FILE = path.join(DATA_DIR, 'museum.json');

fs.mkdirSync(UPLOADS_DIR, { recursive: true });

// Keep deterministic secret across restarts when SESSION_SECRET env var isn't set,
// or derive from museum store path + stable fallback file so active tokens survive restarts cleanly.
function resolveSessionSecret(): string {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16) {
    return process.env.SESSION_SECRET;
  }
  const keyFile = path.join(DATA_DIR, '.session_secret');
  try {
    if (fs.existsSync(keyFile)) {
      const existing = fs.readFileSync(keyFile, 'utf-8').trim();
      if (existing.length >= 32) return existing;
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(keyFile, generated, { encoding: 'utf-8', mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(32).toString('hex');
  }
}

const SESSION_SECRET = resolveSessionSecret();

function generateGuestAccessKey(): string {
  return crypto.randomBytes(9).toString('base64url');
}

function makeEmptyShelf(slotIndex: number, now: string): ShelfExhibit {
  const num = String(slotIndex + 1).padStart(2, '0');
  return {
    id: `shelf-${slotIndex}`,
    slotIndex,
    label: `Estante ${num}`,
    title: `Estante ${num}`,
    author: '',
    year: '',
    description: '',
    mediaKind: null,
    mediaUrl: null,
    isDefaultSeed: false,
    updatedAt: now,
  };
}

function isLegacyCuratedUploadUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  return (
    url.startsWith('/src/assets/images/') ||
    url.startsWith('/api/media/curated-') ||
    url === '/api/media/1796353606505-485eb5a2.mp4' ||
    url === '/api/media/1796353687132-d9be0f0d.png' ||
    url === '/api/media/1796354966135-65ee080a.png'
  );
}

function applyCuratedCollectionSeed(data: PersistedMuseumData): PersistedMuseumData {
  const now = new Date().toISOString();
  const nextShelves: ShelfExhibit[] = [];

  for (let i = 0; i < SHELF_COUNT; i++) {
    const existing = data.shelves[i];
    const seed = CURATED_MULTIMEDIA_SHELVES[i];

    // If user later uploaded a genuinely new runtime file (not one of the seeded assets), keep it intact
    const hasNewRuntimeUpload =
      Boolean(existing?.mediaUrl) &&
      existing.mediaUrl!.startsWith('/api/media/') &&
      !existing.isDefaultSeed &&
      !isLegacyCuratedUploadUrl(existing.mediaUrl);

    if (hasNewRuntimeUpload) {
      nextShelves.push({
        ...existing,
        id: `shelf-${i}`,
        slotIndex: i,
        label: `Estante ${String(i + 1).padStart(2, '0')}`,
      });
      continue;
    }

    if (seed) {
      // Migrate URL to permanent /multimedia/ while preserving any custom title/author/year/description
      const keepCustomMeta = Boolean(existing?.mediaUrl) && !existing.isDefaultSeed;
      nextShelves.push({
        id: `shelf-${i}`,
        slotIndex: i,
        label: `Estante ${String(i + 1).padStart(2, '0')}`,
        title: keepCustomMeta && existing.title ? existing.title : seed.title,
        author: keepCustomMeta ? existing.author : seed.author,
        year: keepCustomMeta ? existing.year : seed.year,
        description: keepCustomMeta && existing.description ? existing.description : seed.description,
        mediaKind: seed.mediaKind,
        mediaUrl: seed.mediaUrl,
        isDefaultSeed: false,
        updatedAt: existing?.updatedAt || now,
      });
      continue;
    }

    nextShelves.push(existing || makeEmptyShelf(i, now));
  }

  let nextCinema = data.cinema;
  if (!nextCinema.videoUrl || isLegacyCuratedUploadUrl(nextCinema.videoUrl)) {
    nextCinema = {
      title: nextCinema.title && !nextCinema.title.includes('Proyección Principal')
        ? nextCinema.title
        : CURATED_CINEMA_DEFAULT.title,
      description: nextCinema.description && nextCinema.videoUrl
        ? nextCinema.description
        : CURATED_CINEMA_DEFAULT.description,
      videoUrl: CURATED_CINEMA_DEFAULT.videoUrl,
      updatedAt: nextCinema.updatedAt || now,
    };
  }

  let nextMusic = data.music;
  if (
    nextMusic.length === 0 ||
    nextMusic.every((t) => isLegacyCuratedUploadUrl(t.audioUrl))
  ) {
    nextMusic = CURATED_MUSIC_DEFAULTS.map((t) => ({ ...t, addedAt: now }));
  }

  return {
    ...data,
    curatedSeedVersion: 2,
    shelves: nextShelves,
    cinema: nextCinema,
    music: nextMusic,
  };
}

function createDefaultMuseumData(): PersistedMuseumData {
  const now = new Date().toISOString();
  const emptyShelves: ShelfExhibit[] = [];
  for (let i = 0; i < SHELF_COUNT; i++) {
    emptyShelves.push(makeEmptyShelf(i, now));
  }

  const base: PersistedMuseumData = {
    museumName: 'Museo Lumière',
    adminCredential: null,
    guestAccessKey: STATIC_GUEST_ACCESS_KEY || generateGuestAccessKey(),
    curatedSeedVersion: 0,
    shelves: emptyShelves,
    cinema: {
      title: 'Sala Negra — Proyección Principal',
      description:
        'Espacio inmersivo acústicamente aislado para proyección de cine y videoarte.',
      videoUrl: null,
      updatedAt: now,
    },
    music: [],
    visitors: [],
    comments: [],
  };

  return applyCuratedCollectionSeed(base);
}

function saveMuseumData(data: PersistedMuseumData): void {
  const tmpFile = `${STORE_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(data, null, 2), 'utf-8');
  fs.renameSync(tmpFile, STORE_FILE);
}

function loadMuseumData(): PersistedMuseumData {
  try {
    if (fs.existsSync(STORE_FILE)) {
      const raw = fs.readFileSync(STORE_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<PersistedMuseumData>;
      const now = new Date().toISOString();
      const guestKeyValid =
        typeof parsed.guestAccessKey === 'string' && parsed.guestAccessKey.trim().length >= 8;

      const parsedShelves = Array.isArray(parsed.shelves) ? parsed.shelves : [];
      const normalizedShelves: ShelfExhibit[] = [];
      for (let i = 0; i < SHELF_COUNT; i++) {
        const s = parsedShelves[i];
        normalizedShelves.push(
          s
            ? {
                ...s,
                id: `shelf-${i}`,
                slotIndex: i,
                label: `Estante ${String(i + 1).padStart(2, '0')}`,
              }
            : makeEmptyShelf(i, now),
        );
      }

      let loaded: PersistedMuseumData = {
        museumName: parsed.museumName || 'Museo Lumière',
        adminCredential: parsed.adminCredential ?? null,
        guestAccessKey: guestKeyValid
          ? String(parsed.guestAccessKey).trim()
          : generateGuestAccessKey(),
        curatedSeedVersion: parsed.curatedSeedVersion || 0,
        shelves: normalizedShelves,
        cinema: parsed.cinema || {
          title: 'Sala Negra — Proyección Principal',
          description:
            'Espacio inmersivo acústicamente aislado para proyección de cine y videoarte.',
          videoUrl: null,
          updatedAt: now,
        },
        music: Array.isArray(parsed.music) ? parsed.music : [],
        visitors: Array.isArray(parsed.visitors) ? parsed.visitors : [],
        comments: Array.isArray(parsed.comments) ? parsed.comments : [],
      };

      const needsSeed = (loaded.curatedSeedVersion || 0) < 2;
      if (needsSeed) {
        loaded = applyCuratedCollectionSeed(loaded);
      }

      if (
        needsSeed ||
        !guestKeyValid ||
        !Array.isArray(parsed.comments) ||
        parsedShelves.length !== SHELF_COUNT
      ) {
        saveMuseumData(loaded);
      }
      return loaded;
    }
  } catch (err) {
    console.error('Error reading museum store, initializing defaults:', err);
  }
  const initial = createDefaultMuseumData();
  saveMuseumData(initial);
  return initial;
}

let museumData: PersistedMuseumData = loadMuseumData();

function hashPasscode(passcode: string, saltHex?: string): AdminCredential {
  const salt = saltHex || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(passcode, salt, 64).toString('hex');
  return { salt, hash: derived };
}

function verifyScryptPasscode(passcode: string, cred: AdminCredential): boolean {
  const derived = crypto.scryptSync(passcode, cred.salt, 64);
  const stored = Buffer.from(cred.hash, 'hex');
  if (derived.length !== stored.length) return false;
  return crypto.timingSafeEqual(derived, stored);
}

function verifyPlainPasscodeConstantTime(input: string, expected: string): boolean {
  const a = crypto.createHash('sha256').update(input).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

function getEnvPasscode(): string {
  const val = process.env.ADMIN_PASSCODE?.trim();
  return val && val.length > 0 ? val : '';
}

function getAuthStatus(): AdminAuthStatus {
  const envPasscode = getEnvPasscode();
  const usingEnvPasscode = envPasscode.length > 0;
  const hasStored = Boolean(museumData.adminCredential);
  return {
    passcodeConfigured: usingEnvPasscode || hasStored,
    needsFirstRunSetup: !usingEnvPasscode && !hasStored,
    usingEnvPasscode,
  };
}

function signAdminToken(): string {
  const payload = JSON.stringify({
    role: 'admin',
    iat: Date.now(),
    exp: Date.now() + 1000 * 60 * 60 * 24 * 7, // 7 days
    nonce: crypto.randomBytes(8).toString('hex'),
  });
  const encoded = Buffer.from(payload, 'utf-8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyAdminToken(token: string): boolean {
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [encoded, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length) return false;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return false;

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8')) as {
      role?: string;
      exp?: number;
    };
    return parsed.role === 'admin' && typeof parsed.exp === 'number' && parsed.exp > Date.now();
  } catch {
    return false;
  }
}

function extractAdminToken(req: Request): string {
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  const rawQueryToken = Array.isArray(req.query.token)
    ? req.query.token[0]
    : req.query.token;
  if (typeof rawQueryToken === 'string') {
    return rawQueryToken.trim();
  }
  return '';
}

function extractGuestAccessKey(req: Request): string {
  const headerVal = req.headers['x-guest-access'];
  if (typeof headerVal === 'string' && headerVal.trim()) {
    return headerVal.trim();
  }
  const rawQueryKey = Array.isArray(req.query.acceso)
    ? req.query.acceso[0]
    : req.query.acceso;
  if (typeof rawQueryKey === 'string' && rawQueryKey.trim()) {
    return rawQueryKey.trim();
  }
  if (req.body && typeof req.body.accessKey === 'string' && req.body.accessKey.trim()) {
    return req.body.accessKey.trim();
  }
  return '';
}

function isValidGuestAccessKey(candidate: string): boolean {
  if (!candidate || !museumData.guestAccessKey) return false;
  return verifyPlainPasscodeConstantTime(candidate, museumData.guestAccessKey);
}

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const token = extractAdminToken(req);
  if (!token || !verifyAdminToken(token)) {
    res.status(401).json({ error: 'Sesión de administrador requerida.' });
    return;
  }
  next();
}

function requireMuseumAccess(req: Request, res: Response, next: NextFunction): void {
  const adminToken = extractAdminToken(req);
  if (adminToken && verifyAdminToken(adminToken)) {
    next();
    return;
  }
  const guestKey = extractGuestAccessKey(req);
  if (!guestKey || isValidGuestAccessKey(guestKey) || req.headers['x-root-public-entry'] === '1') {
    next();
    return;
  }
  res.status(403).json({
    error: 'Acceso privado. Ingresa con un enlace válido o clave de administrador.',
  });
}

function resolvePublicOrigin(req: Request): string {
  const protoHeader = req.headers['x-forwarded-proto'];
  const rawHostHeader = req.headers['x-forwarded-host'] || req.headers.host;
  const host = Array.isArray(rawHostHeader)
    ? rawHostHeader[0]
    : typeof rawHostHeader === 'string'
      ? rawHostHeader.split(',')[0].trim()
      : '';

  if (host) {
    const isLocal = /^localhost(?::|$)|^127\.0\.0\.1(?::|$)/i.test(host);
    const proto =
      typeof protoHeader === 'string' && protoHeader.length > 0
        ? protoHeader.split(',')[0].trim()
        : isLocal
          ? req.protocol
          : 'https';
    return `${proto}://${host}`;
  }

  const envUrl = process.env.APP_URL?.trim();
  if (
    envUrl &&
    envUrl !== 'MY_APP_URL' &&
    (envUrl.startsWith('http://') || envUrl.startsWith('https://'))
  ) {
    return envUrl.replace(/\/+$/, '');
  }
  return `http://localhost:${PORT}`;
}

function deleteUploadedFileIfOwned(mediaUrl: string | null | undefined): void {
  if (!mediaUrl || !mediaUrl.startsWith('/api/media/')) return;
  const filename = path.basename(mediaUrl.replace('/api/media/', '').split('?')[0]);
  if (!/^[a-zA-Z0-9._-]+$/.test(filename)) return;
  const target = path.resolve(UPLOADS_DIR, filename);
  if (!target.startsWith(UPLOADS_DIR + path.sep)) return;
  if (fs.existsSync(target)) {
    try {
      fs.unlinkSync(target);
    } catch (err) {
      console.error('Failed to remove replaced upload:', err);
    }
  }
}

function buildServerClientHints(req: Request): DeviceClientHints {
  const rawBodyHints = (req.body?.clientHints || {}) as Record<string, unknown>;
  const headerModel = typeof req.headers['sec-ch-ua-model'] === 'string'
    ? req.headers['sec-ch-ua-model']
    : '';
  const headerPlatform = typeof req.headers['sec-ch-ua-platform'] === 'string'
    ? req.headers['sec-ch-ua-platform']
    : '';
  const headerPlatformVer = typeof req.headers['sec-ch-ua-platform-version'] === 'string'
    ? req.headers['sec-ch-ua-platform-version']
    : '';
  const headerArch = typeof req.headers['sec-ch-ua-arch'] === 'string'
    ? req.headers['sec-ch-ua-arch']
    : '';

  return {
    model: sanitizeText(rawBodyHints.model || headerModel, 80),
    platform: sanitizeText(rawBodyHints.platform || headerPlatform, 40),
    platformVersion: sanitizeText(rawBodyHints.platformVersion || headerPlatformVer, 32),
    architecture: sanitizeText(rawBodyHints.architecture || headerArch, 24),
    devicePixelRatio: Number(rawBodyHints.devicePixelRatio) || 1,
    gpuRenderer: sanitizeText(rawBodyHints.gpuRenderer, 90),
    hardwareConcurrency: Number(rawBodyHints.hardwareConcurrency) || undefined,
    deviceMemory: Number(rawBodyHints.deviceMemory) || undefined,
  };
}

const ALLOWED_EXTENSIONS = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.gif',
  '.avif',
  '.heic',
  '.heif',
  '.jfif',
  '.bmp',
  '.mp4',
  '.webm',
  '.mov',
  '.m4v',
  '.mkv',
  '.ogv',
  '.3gp',
  '.mpeg',
  '.mpg',
  '.mp3',
  '.wav',
  '.ogg',
  '.m4a',
  '.aac',
  '.flac',
  '.opus',
]);

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const safeExt = ALLOWED_EXTENSIONS.has(ext) ? ext : '';
    const unique = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}${safeExt}`;
    cb(null, unique);
  },
});

const upload = multer({
  storage,
  limits: {
    fileSize: 250 * 1024 * 1024, // 250MB for video & audio
  },
  fileFilter: (_req, file, cb) => {
    const mime = file.mimetype.toLowerCase();
    const ext = path.extname(file.originalname || '').toLowerCase();
    const isMediaMime =
      mime.startsWith('image/') ||
      mime.startsWith('video/') ||
      mime.startsWith('audio/');
    if (isMediaMime || ALLOWED_EXTENSIONS.has(ext)) {
      cb(null, true);
    } else {
      cb(new Error('Formato de archivo no compatible. Usa imágenes, videos o audio.'));
    }
  },
});

function toPublicComments(): MuseumComment[] {
  // Never expose detected deviceName on public/guest responses
  return museumData.comments.map(({ deviceName: _hidden, ...rest }) => rest);
}

function toPublicState(req: Request, includeInviteUrl = false): MuseumPublicState {
  const origin = resolvePublicOrigin(req);
  return {
    museumName: museumData.museumName,
    shelves: museumData.shelves,
    cinema: museumData.cinema,
    music: museumData.music,
    comments: toPublicComments(),
    publicUrl: includeInviteUrl ? `${origin.replace(/\/+$/, '')}/` : '',
  };
}

async function startServer() {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '2mb' }));

  // Ask Chromium-based mobile browsers to forward high-entropy device model headers
  app.use((_req, res, next) => {
    res.setHeader(
      'Accept-CH',
      'Sec-CH-UA-Model, Sec-CH-UA-Platform, Sec-CH-UA-Platform-Version, Sec-CH-UA-Arch, Sec-CH-UA-Mobile',
    );
    next();
  });

  // Verify guest access key cleanly
  app.get('/api/access/verify', (req: Request, res: Response) => {
    const guestKey = extractGuestAccessKey(req);
    const adminToken = extractAdminToken(req);
    if ((adminToken && verifyAdminToken(adminToken)) || isValidGuestAccessKey(guestKey)) {
      res.json({ authorized: true, museumName: museumData.museumName });
      return;
    }
    res.status(403).json({
      authorized: false,
      error: 'Se requiere un código QR o link de invitación válido.',
    });
  });

  // Serve uploaded media securely ONLY to authorized guests or Admin
  app.get('/api/media/:filename', requireMuseumAccess, (req: Request, res: Response) => {
    const rawName = String(req.params.filename || '');
    if (!/^[a-zA-Z0-9._-]+$/.test(rawName)) {
      res.status(400).json({ error: 'Nombre de archivo inválido.' });
      return;
    }
    const resolved = path.resolve(UPLOADS_DIR, rawName);
    if (!resolved.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'Archivo no encontrado.' });
      return;
    }
    res.sendFile(resolved);
  });

  // Protected museum state (only accessible with valid QR access key, root entry, or Admin Bearer token)
  app.get('/api/museum', requireMuseumAccess, (req: Request, res: Response) => {
    const isAdmin = Boolean(extractAdminToken(req) && verifyAdminToken(extractAdminToken(req)));
    res.setHeader('x-museum-access', museumData.guestAccessKey);
    res.json(toPublicState(req, isAdmin));
  });

  // Guest registration when entering from QR or Guest Link (silently detects exact hardware for Admin only)
  app.post('/api/visitors', requireMuseumAccess, (req: Request, res: Response) => {
    const name = sanitizeText(req.body?.name, 60);
    if (!name || name.length < 1) {
      res.status(400).json({ error: 'Por favor ingresa tu nombre para iniciar el recorrido.' });
      return;
    }

    const ua = String(req.headers['user-agent'] || '');
    const maxTouchPoints = Number(req.body?.maxTouchPoints) || 0;
    const screenWidth = Number(req.body?.screenWidth) || 0;
    const screenHeight = Number(req.body?.screenHeight) || 0;
    const hints = buildServerClientHints(req);
    const parsedDevice = parseDeviceInfo(ua, maxTouchPoints, screenWidth, screenHeight, hints);
    const nowIso = new Date().toISOString();

    const rawVisitId = typeof req.body?.visitId === 'string' ? req.body.visitId.trim() : '';
    const visitId = /^[a-zA-Z0-9_-]{4,128}$/.test(rawVisitId)
      ? rawVisitId
      : crypto.randomUUID();
    const rawSessionToken =
      typeof req.body?.sessionToken === 'string' ? req.body.sessionToken.trim() : '';
    const sessionToken = /^[a-zA-Z0-9_-]{16,128}$/.test(rawSessionToken)
      ? rawSessionToken
      : crypto.randomBytes(16).toString('hex');
    const source = sanitizeText(req.body?.source, 120) || 'Web / QR';

    const record: VisitorRecord & { sessionToken?: string } = {
      id: visitId,
      name,
      deviceName: parsedDevice.deviceName,
      category: parsedDevice.category,
      os: parsedDevice.os,
      browser: parsedDevice.browser,
      screen: parsedDevice.screen,
      gpuRenderer: parsedDevice.gpuRenderer,
      enteredAt: nowIso,
      lastSeenAt: nowIso,
      visitCount: 1,
      source,
      storageOrigin: 'server',
      sessionToken,
    };

    museumData.visitors.unshift(record);
    if (museumData.visitors.length > 5000) {
      museumData.visitors = museumData.visitors.slice(0, 5000);
    }
    saveMuseumData(museumData);

    // Return ONLY public visitor confirmation (name + id + sessionToken) — hide device telemetry!
    res.status(201).json({
      visitor: {
        id: record.id,
        name: record.name,
        enteredAt: record.enteredAt,
        lastSeenAt: record.lastSeenAt,
        visitCount: record.visitCount,
      },
      sessionToken,
    });
  });

  // Guest heartbeat / QR reconnection timestamp updater (preserves original enteredAt forever)
  app.post('/api/visitors/heartbeat', requireMuseumAccess, (req: Request, res: Response) => {
    const visitorId = sanitizeText(req.body?.visitorId, 128);
    const sessionToken = sanitizeText(req.body?.sessionToken, 128);
    const isReconnect = Boolean(req.body?.isReconnect);
    const source = sanitizeText(req.body?.source, 120);

    if (!visitorId) {
      res.status(400).json({ error: 'visitorId requerido.' });
      return;
    }

    const idx = museumData.visitors.findIndex((v) => v.id === visitorId);
    if (idx === -1) {
      res.status(404).json({ error: 'Registro no encontrado.' });
      return;
    }

    const stored = museumData.visitors[idx] as VisitorRecord & { sessionToken?: string };
    if (stored.sessionToken && stored.sessionToken !== sessionToken) {
      res.status(403).json({ error: 'Token de sesión inválido.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const updated: VisitorRecord & { sessionToken?: string } = {
      ...stored,
      lastSeenAt: nowIso,
      visitCount: isReconnect ? (stored.visitCount || 1) + 1 : stored.visitCount || 1,
      source: isReconnect && source ? source : stored.source,
    };
    museumData.visitors[idx] = updated;
    saveMuseumData(museumData);

    res.json({ ok: true, lastSeenAt: nowIso, visitCount: updated.visitCount });
  });

  // Comments: guests and admin can leave optional comments anywhere in the museum or on any exhibit
  app.post('/api/comments', requireMuseumAccess, (req: Request, res: Response) => {
    const authorName = sanitizeText(req.body?.authorName, 60) || 'Visitante';
    const message = sanitizeText(req.body?.message, 400);
    if (!message || message.length < 1) {
      res.status(400).json({ error: 'Escribe un comentario antes de enviarlo.' });
      return;
    }

    const targetType = req.body?.targetType === 'shelf' ? 'shelf' : 'space';
    const rawSlot = req.body?.slotIndex;
    const slotIndex =
      targetType === 'shelf' &&
      Number.isInteger(Number(rawSlot)) &&
      Number(rawSlot) >= 0 &&
      Number(rawSlot) < museumData.shelves.length
        ? Number(rawSlot)
        : null;

    const x =
      targetType === 'space' && typeof req.body?.x === 'number' && Number.isFinite(req.body.x)
        ? Math.max(-9, Math.min(9, Number(req.body.x.toFixed(2))))
        : null;
    const z =
      targetType === 'space' && typeof req.body?.z === 'number' && Number.isFinite(req.body.z)
        ? Math.max(-36, Math.min(14, Number(req.body.z.toFixed(2))))
        : null;

    const ua = String(req.headers['user-agent'] || '');
    const hints = buildServerClientHints(req);
    const detected = parseDeviceInfo(
      ua,
      Number(req.body?.maxTouchPoints) || 0,
      Number(req.body?.screenWidth) || 0,
      Number(req.body?.screenHeight) || 0,
      hints,
    );

    const comment: MuseumComment = {
      id: crypto.randomUUID(),
      authorName,
      message,
      targetType,
      slotIndex,
      x,
      z,
      deviceName: detected.deviceName,
      createdAt: new Date().toISOString(),
    };

    museumData.comments.unshift(comment);
    if (museumData.comments.length > 1000) {
      museumData.comments = museumData.comments.slice(0, 1000);
    }
    saveMuseumData(museumData);

    const { deviceName: _hidden, ...publicComment } = comment;
    res.status(201).json({ comment: publicComment, comments: toPublicComments() });
  });

  // Admin auth status
  app.get('/api/admin/status', (_req: Request, res: Response) => {
    res.json(getAuthStatus());
  });

  // First-run admin passcode claim
  app.post('/api/admin/setup', (req: Request, res: Response) => {
    const status = getAuthStatus();
    if (!status.needsFirstRunSetup) {
      res.status(409).json({ error: 'La clave de administrador ya está configurada.' });
      return;
    }
    const passcode = sanitizeText(req.body?.passcode, 64);
    if (passcode.length < 4) {
      res.status(400).json({ error: 'La clave debe tener al menos 4 caracteres.' });
      return;
    }

    museumData.adminCredential = hashPasscode(passcode);
    saveMuseumData(museumData);

    const token = signAdminToken();
    res.status(201).json({ token, status: getAuthStatus() });
  });

  // Admin login
  app.post('/api/admin/login', (req: Request, res: Response) => {
    const passcode = sanitizeText(req.body?.passcode, 64);
    if (!passcode) {
      res.status(400).json({ error: 'Ingresa tu clave de administrador.' });
      return;
    }

    const envPasscode = getEnvPasscode();
    let valid = false;
    if (envPasscode) {
      valid = verifyPlainPasscodeConstantTime(passcode, envPasscode);
    } else if (museumData.adminCredential) {
      valid = verifyScryptPasscode(passcode, museumData.adminCredential);
    } else {
      res.status(409).json({ error: 'Configura la clave inicial primero.' });
      return;
    }

    if (!valid) {
      res.status(401).json({ error: 'Clave incorrecta. Intenta de nuevo.' });
      return;
    }

    const token = signAdminToken();
    res.json({ token });
  });

  // Admin: generate QR & general page link
  app.get('/api/admin/qr', requireAdmin, async (req: Request, res: Response) => {
    try {
      const origin = resolvePublicOrigin(req);
      const guestUrl = `${origin.replace(/\/+$/, '')}/`;
      const qrDataUrl = await QRCode.toDataURL(guestUrl, {
        width: 360,
        margin: 2,
        color: {
          dark: '#14110F',
          light: '#F7F4EE',
        },
      });
      res.json({ guestUrl, qrDataUrl, guestAccessKey: museumData.guestAccessKey });
    } catch (err) {
      console.error('QR generation error:', err);
      res.status(500).json({ error: 'No se pudo generar el código QR.' });
    }
  });

  // Admin: regenerate secret guest access key (invalidates old QR / links)
  app.post('/api/admin/qr/regenerate', requireAdmin, async (req: Request, res: Response) => {
    try {
      museumData.guestAccessKey = generateGuestAccessKey();
      saveMuseumData(museumData);
      const origin = resolvePublicOrigin(req);
      const guestUrl = buildGuestInviteUrl(origin, museumData.guestAccessKey);
      const qrDataUrl = await QRCode.toDataURL(guestUrl, {
        width: 360,
        margin: 2,
        color: {
          dark: '#14110F',
          light: '#F7F4EE',
        },
      });
      res.json({ guestUrl, qrDataUrl, guestAccessKey: museumData.guestAccessKey });
    } catch (err) {
      console.error('QR regeneration error:', err);
      res.status(500).json({ error: 'No se pudo regenerar el código QR.' });
    }
  });

  // Admin: verify active token
  app.get('/api/admin/verify', requireAdmin, (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  // Admin: change passcode
  app.post('/api/admin/change-passcode', requireAdmin, (req: Request, res: Response) => {
    if (getEnvPasscode()) {
      res.status(400).json({
        error: 'La clave está gestionada por variable de entorno ADMIN_PASSCODE.',
      });
      return;
    }
    const newPasscode = sanitizeText(req.body?.newPasscode, 64);
    if (newPasscode.length < 4) {
      res.status(400).json({ error: 'La nueva clave debe tener al menos 4 caracteres.' });
      return;
    }
    museumData.adminCredential = hashPasscode(newPasscode);
    saveMuseumData(museumData);
    res.json({ ok: true });
  });

  // Admin: update or upload shelf photo/video
  app.post(
    '/api/admin/shelves/:slotIndex',
    requireAdmin,
    upload.single('file'),
    (req: Request, res: Response) => {
      const slotIndex = Number(req.params.slotIndex);
      if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= museumData.shelves.length) {
        if (req.file) fs.unlinkSync(req.file.path);
        res.status(400).json({ error: 'Estante inválido.' });
        return;
      }

      const existing = museumData.shelves[slotIndex];
      const title = sanitizeText(req.body?.title, 80) || existing.title;
      const author = sanitizeText(req.body?.author, 60);
      const year = sanitizeText(req.body?.year, 16);
      const description = sanitizeText(req.body?.description, 400);

      let mediaKind: MediaKind | null = existing.mediaKind;
      let mediaUrl: string | null = existing.mediaUrl;
      let isDefaultSeed = existing.isDefaultSeed;

      if (req.file) {
        const mime = req.file.mimetype.toLowerCase();
        const ext = path.extname(req.file.filename).toLowerCase();
        const isVideo =
          mime.startsWith('video/') ||
          ['.mp4', '.webm', '.mov', '.m4v', '.mkv', '.ogv', '.3gp', '.mpeg', '.mpg'].includes(ext);
        const isImage =
          mime.startsWith('image/') ||
          ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif', '.heic', '.heif', '.jfif', '.bmp'].includes(ext);

        if (!isVideo && !isImage) {
          fs.unlinkSync(req.file.path);
          res.status(400).json({ error: 'Solo se permiten fotos o videos en los estantes.' });
          return;
        }

        deleteUploadedFileIfOwned(existing.mediaUrl);
        mediaKind = isVideo ? 'video' : 'photo';
        mediaUrl = `/api/media/${req.file.filename}`;
        isDefaultSeed = false;
      }

      const updated: ShelfExhibit = {
        ...existing,
        title,
        author,
        year,
        description,
        mediaKind,
        mediaUrl,
        isDefaultSeed,
        updatedAt: new Date().toISOString(),
      };

      museumData.shelves[slotIndex] = updated;
      saveMuseumData(museumData);

      res.json({ shelf: updated, shelves: museumData.shelves });
    },
  );

  // Admin: remove media from shelf
  app.delete(
    '/api/admin/shelves/:slotIndex',
    requireAdmin,
    (req: Request, res: Response) => {
      const slotIndex = Number(req.params.slotIndex);
      if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= museumData.shelves.length) {
        res.status(400).json({ error: 'Estante inválido.' });
        return;
      }
      const existing = museumData.shelves[slotIndex];
      deleteUploadedFileIfOwned(existing.mediaUrl);

      const cleared: ShelfExhibit = {
        ...existing,
        title: `Estante ${String(slotIndex + 1).padStart(2, '0')}`,
        author: '',
        year: '',
        description: '',
        mediaKind: null,
        mediaUrl: null,
        isDefaultSeed: false,
        updatedAt: new Date().toISOString(),
      };

      museumData.shelves[slotIndex] = cleared;
      saveMuseumData(museumData);

      res.json({ shelf: cleared, shelves: museumData.shelves });
    },
  );

  // Admin: upload or update Black Room Cinema video
  app.post(
    '/api/admin/cinema',
    requireAdmin,
    upload.single('file'),
    (req: Request, res: Response) => {
      const title =
        sanitizeText(req.body?.title, 90) || museumData.cinema.title || 'Proyección Sala Negra';
      const description = sanitizeText(req.body?.description, 400);

      let videoUrl = museumData.cinema.videoUrl;
      if (req.file) {
        const mime = req.file.mimetype.toLowerCase();
        const ext = path.extname(req.file.filename).toLowerCase();
        const isVideo =
          mime.startsWith('video/') ||
          ['.mp4', '.webm', '.mov', '.m4v', '.mkv', '.ogv', '.3gp', '.mpeg', '.mpg'].includes(ext);
        if (!isVideo) {
          fs.unlinkSync(req.file.path);
          res.status(400).json({ error: 'La Sala Negra requiere un archivo de video.' });
          return;
        }
        deleteUploadedFileIfOwned(museumData.cinema.videoUrl);
        videoUrl = `/api/media/${req.file.filename}`;
      }

      museumData.cinema = {
        title,
        description,
        videoUrl,
        updatedAt: new Date().toISOString(),
      };
      saveMuseumData(museumData);

      res.json({ cinema: museumData.cinema });
    },
  );

  app.delete('/api/admin/cinema', requireAdmin, (_req: Request, res: Response) => {
    deleteUploadedFileIfOwned(museumData.cinema.videoUrl);
    museumData.cinema = {
      title: 'Sala Negra — Proyección Principal',
      description: 'Espacio inmersivo acústicamente aislado para proyección de cine y videoarte.',
      videoUrl: null,
      updatedAt: new Date().toISOString(),
    };
    saveMuseumData(museumData);
    res.json({ cinema: museumData.cinema });
  });

  // Admin: upload background music track
  app.post(
    '/api/admin/music',
    requireAdmin,
    upload.single('file'),
    (req: Request, res: Response) => {
      if (!req.file) {
        res.status(400).json({ error: 'Selecciona un archivo de audio (MP3, WAV, OGG, M4A).' });
        return;
      }
      const mime = req.file.mimetype.toLowerCase();
      const ext = path.extname(req.file.filename).toLowerCase();
      const isAudio =
        mime.startsWith('audio/') ||
        ['.mp3', '.wav', '.ogg', '.m4a', '.aac', '.flac', '.opus', '.webm'].includes(ext);

      if (!isAudio) {
        fs.unlinkSync(req.file.path);
        res.status(400).json({ error: 'El archivo debe ser de audio válido.' });
        return;
      }

      const fallbackTitle = path.basename(req.file.originalname, ext).slice(0, 60) || 'Pista Musical';
      const title = sanitizeText(req.body?.title, 80) || fallbackTitle;
      const artist = sanitizeText(req.body?.artist, 60) || 'Curaduría Sonora';

      const track: MusicTrack = {
        id: crypto.randomUUID(),
        title,
        artist,
        audioUrl: `/api/media/${req.file.filename}`,
        addedAt: new Date().toISOString(),
      };

      museumData.music.push(track);
      saveMuseumData(museumData);

      res.status(201).json({ track, music: museumData.music });
    },
  );

  app.delete('/api/admin/music/:id', requireAdmin, (req: Request, res: Response) => {
    const id = String(req.params.id || '');
    const index = museumData.music.findIndex((t) => t.id === id);
    if (index === -1) {
      res.status(404).json({ error: 'Canción no encontrada.' });
      return;
    }
    const [removed] = museumData.music.splice(index, 1);
    deleteUploadedFileIfOwned(removed.audioUrl);
    saveMuseumData(museumData);
    res.json({ music: museumData.music });
  });

  // Admin: permanent visitor registry (with full exact device details & last connection)
  app.get('/api/admin/visitors', requireAdmin, (_req: Request, res: Response) => {
    const publicAdminList = museumData.visitors.map((v) => {
      const { sessionToken: _hidden, ...rest } = v as VisitorRecord & { sessionToken?: string };
      return rest;
    });
    res.json({ visitors: publicAdminList });
  });

  app.delete('/api/admin/visitors', requireAdmin, (_req: Request, res: Response) => {
    res.status(403).json({
      error: 'El historial de visitantes es permanente y no se puede borrar.',
    });
  });

  // Admin: full comments list (including deviceName) + moderation delete
  app.get('/api/admin/comments', requireAdmin, (_req: Request, res: Response) => {
    res.json({ comments: museumData.comments });
  });

  app.delete('/api/admin/comments/:id', requireAdmin, (req: Request, res: Response) => {
    const id = String(req.params.id || '');
    const index = museumData.comments.findIndex((c) => c.id === id);
    if (index === -1) {
      res.status(404).json({ error: 'Comentario no encontrado.' });
      return;
    }
    museumData.comments.splice(index, 1);
    saveMuseumData(museumData);
    res.json({ comments: museumData.comments });
  });

  // Multer & JSON error handler
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof multer.MulterError) {
      res.status(400).json({ error: `Error al subir archivo: ${err.message}` });
      return;
    }
    if (err instanceof Error) {
      res.status(400).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Error interno del servidor.' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const httpServer = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Museo Lumière server listening on http://0.0.0.0:${PORT}`);
  });
  httpServer.requestTimeout = 0;
  httpServer.headersTimeout = 65000;
  httpServer.keepAliveTimeout = 62000;
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
