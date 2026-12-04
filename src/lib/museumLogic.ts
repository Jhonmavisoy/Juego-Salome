import type { DeviceClientHints, DeviceInfo } from './museumTypes.ts';

export const MUSEUM_BOUNDS = {
  // Main gallery hall: x in [-8.7, 8.7], z in [-23.8, 13.8]
  galleryMinX: -8.7,
  galleryMaxX: 8.7,
  galleryMinZ: -23.8,
  galleryMaxZ: 13.8,
  // Portal opening into Black Room at z = -23.8: x in [-1.85, 1.85]
  portalHalfWidth: 1.85,
  portalZ: -23.8,
  // Pitch-black screening room: x in [-7.2, 7.2], z in [-37.0, -23.8]
  blackRoomMinX: -7.2,
  blackRoomMaxX: 7.2,
  blackRoomMinZ: -37.0,
  blackRoomMaxZ: -23.8,
};

export const SHELF_COUNT = 13;
export const MAX_BACKGROUND_MUSIC_VOLUME = 0.5;

export function clampBackgroundMusicVolume(volume: number): number {
  if (!Number.isFinite(volume)) return MAX_BACKGROUND_MUSIC_VOLUME;
  return Math.max(0, Math.min(MAX_BACKGROUND_MUSIC_VOLUME, volume));
}

export interface ShelfSpatialAnchor {
  slotIndex: number;
  zone:
    | 'west-wall'
    | 'east-wall'
    | 'partition-a'
    | 'partition-b'
    | 'partition-c'
    | 'north-wall';
  x: number;
  z: number;
  facingY: number; // Rotation around Y so local +Z faces the viewer
}

// 13 curated museum stations matching the architectural gallery & center partitions
export const SHELF_ANCHORS: ShelfSpatialAnchor[] = [
  // West Slate-Blue Wall (facing +X toward gallery)
  { slotIndex: 0, zone: 'west-wall', x: -8.78, z: 8.0, facingY: Math.PI / 2 },
  // Partition A West Face (facing -X toward west aisle)
  { slotIndex: 1, zone: 'partition-a', x: -2.45, z: 2.2, facingY: -Math.PI / 2 },
  // West Slate-Blue Wall
  { slotIndex: 2, zone: 'west-wall', x: -8.78, z: 1.5, facingY: Math.PI / 2 },
  // Partition A East Face (facing +X toward main nave)
  { slotIndex: 3, zone: 'partition-a', x: -1.95, z: 2.2, facingY: Math.PI / 2 },
  // West Slate-Blue Wall
  { slotIndex: 4, zone: 'west-wall', x: -8.78, z: -5.5, facingY: Math.PI / 2 },
  // Partition B South Face (facing +Z toward approaching visitor)
  { slotIndex: 5, zone: 'partition-b', x: 2.8, z: -8.15, facingY: 0 },
  // West Slate-Blue Wall
  { slotIndex: 6, zone: 'west-wall', x: -8.78, z: -12.5, facingY: Math.PI / 2 },
  // Partition B North Face (facing -Z toward back gallery)
  { slotIndex: 7, zone: 'partition-b', x: 2.8, z: -8.65, facingY: Math.PI },
  // North Gallery Wall Left of Black Room Portal (facing +Z)
  { slotIndex: 8, zone: 'north-wall', x: -5.4, z: -23.54, facingY: 0 },
  // North Gallery Wall Right of Black Room Portal (facing +Z)
  { slotIndex: 9, zone: 'north-wall', x: 5.4, z: -23.54, facingY: 0 },
  // West Slate-Blue Wall North Bay (facing +X)
  { slotIndex: 10, zone: 'west-wall', x: -8.78, z: -19.5, facingY: Math.PI / 2 },
  // Partition C South Face (facing +Z toward approaching visitor)
  { slotIndex: 11, zone: 'partition-c', x: 3.8, z: -15.95, facingY: 0 },
  // East Wall North Bay (facing -X toward gallery)
  { slotIndex: 12, zone: 'east-wall', x: 8.78, z: -19.9, facingY: -Math.PI / 2 },
];

export interface BoxObstacle {
  x: number;
  z: number;
  halfW: number;
  halfD: number;
}

// Freestanding exhibition partition walls
export const PARTITION_OBSTACLES: BoxObstacle[] = [
  // Partition A: runs north-south at x = -2.2, z from -1.0 to +5.4
  { x: -2.2, z: 2.2, halfW: 0.24, halfD: 3.25 },
  // Partition B: runs east-west at z = -8.4, x from 0.2 to 5.4
  { x: 2.8, z: -8.4, halfW: 2.65, halfD: 0.24 },
  // Partition C: runs east-west at z = -16.2, x from 1.4 to 6.2
  { x: 3.8, z: -16.2, halfW: 2.4, halfD: 0.24 },
];

// Tufted dark leather museum benches
export const BENCH_OBSTACLES: BoxObstacle[] = [
  { x: 3.6, z: 5.0, halfW: 1.25, halfD: 0.55 },
  { x: -4.8, z: -16.5, halfW: 1.25, halfD: 0.55 },
];

export function isInsideBlackRoom(x: number, z: number): boolean {
  return (
    z < MUSEUM_BOUNDS.portalZ - 0.55 &&
    z >= MUSEUM_BOUNDS.blackRoomMinZ - 0.5 &&
    Math.abs(x) <= MUSEUM_BOUNDS.blackRoomMaxX + 0.5
  );
}

function resolveBoxCollision(
  x: number,
  z: number,
  box: BoxObstacle,
  radius: number,
): { x: number; z: number } {
  const bw = box.halfW + radius;
  const bd = box.halfD + radius;
  const dx = x - box.x;
  const dz = z - box.z;
  if (Math.abs(dx) < bw && Math.abs(dz) < bd) {
    const overlapX = bw - Math.abs(dx);
    const overlapZ = bd - Math.abs(dz);
    if (overlapX < overlapZ) {
      return { x: box.x + (dx >= 0 ? bw : -bw), z };
    }
    return { x, z: box.z + (dz >= 0 ? bd : -bd) };
  }
  return { x, z };
}

export function clampPlayerPosition(
  nextX: number,
  nextZ: number,
  radius = 0.52,
): { x: number; z: number } {
  let x = nextX;
  let z = nextZ;

  const portalHalf = MUSEUM_BOUNDS.portalHalfWidth - radius;
  const wallZ = MUSEUM_BOUNDS.portalZ;

  z = Math.max(
    MUSEUM_BOUNDS.blackRoomMinZ + radius + 1.4,
    Math.min(MUSEUM_BOUNDS.galleryMaxZ - radius, z),
  );

  if (z < wallZ + radius && z > wallZ - radius) {
    if (Math.abs(x) > portalHalf) {
      if (nextZ < wallZ) {
        x = Math.sign(x) * portalHalf;
      } else {
        z = wallZ + radius;
      }
    }
  }

  if (z < wallZ) {
    x = Math.max(
      MUSEUM_BOUNDS.blackRoomMinX + radius,
      Math.min(MUSEUM_BOUNDS.blackRoomMaxX - radius, x),
    );
    if (z < -34.2) {
      z = -34.2;
    }
  } else {
    x = Math.max(
      MUSEUM_BOUNDS.galleryMinX + radius,
      Math.min(MUSEUM_BOUNDS.galleryMaxX - radius, x),
    );
  }

  for (const part of PARTITION_OBSTACLES) {
    const resolved = resolveBoxCollision(x, z, part, radius);
    x = resolved.x;
    z = resolved.z;
  }
  for (const bench of BENCH_OBSTACLES) {
    const resolved = resolveBoxCollision(x, z, bench, radius);
    x = resolved.x;
    z = resolved.z;
  }

  return { x, z };
}

export function getNextTrackIndex(currentIndex: number, totalTracks: number): number {
  if (totalTracks <= 0) return -1;
  return (currentIndex + 1) % totalTracks;
}

export function buildGuestInviteUrl(origin: string, accessKey?: string): string {
  const cleanOrigin = origin.replace(/\/+$/, '');
  if (accessKey && accessKey.trim().length > 0) {
    return `${cleanOrigin}/?vista=invitado&acceso=${encodeURIComponent(accessKey.trim())}`;
  }
  return `${cleanOrigin}/?vista=invitado`;
}

export function appendMediaAccessParam(
  url: string | null | undefined,
  accessKey?: string | null,
  adminToken?: string | null,
): string | null {
  if (!url) return null;
  if (!url.startsWith('/api/media/')) return url;
  const [basePath, rawQuery = ''] = url.split('?');
  const params = new URLSearchParams(rawQuery);
  params.delete('acceso');
  params.delete('token');
  if (accessKey && accessKey.trim().length > 0) {
    params.set('acceso', accessKey.trim());
  } else if (adminToken && adminToken.trim().length > 0) {
    params.set('token', adminToken.trim());
  }
  const qs = params.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}

export function sanitizeText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

const HARDWARE_MODEL_PREFIXES: Array<[RegExp, string]> = [
  [/^SM-S938/i, 'Samsung Galaxy S25 Ultra'],
  [/^SM-S936/i, 'Samsung Galaxy S25+'],
  [/^SM-S931/i, 'Samsung Galaxy S25'],
  [/^SM-S928/i, 'Samsung Galaxy S24 Ultra'],
  [/^SM-S926/i, 'Samsung Galaxy S24+'],
  [/^SM-S921/i, 'Samsung Galaxy S24'],
  [/^SM-S721/i, 'Samsung Galaxy S24 FE'],
  [/^SM-S918/i, 'Samsung Galaxy S23 Ultra'],
  [/^SM-S916/i, 'Samsung Galaxy S23+'],
  [/^SM-S911/i, 'Samsung Galaxy S23'],
  [/^SM-S711/i, 'Samsung Galaxy S23 FE'],
  [/^SM-S908/i, 'Samsung Galaxy S22 Ultra'],
  [/^SM-S906/i, 'Samsung Galaxy S22+'],
  [/^SM-S901/i, 'Samsung Galaxy S22'],
  [/^SM-F956/i, 'Samsung Galaxy Z Fold6'],
  [/^SM-F741/i, 'Samsung Galaxy Z Flip6'],
  [/^SM-F946/i, 'Samsung Galaxy Z Fold5'],
  [/^SM-F731/i, 'Samsung Galaxy Z Flip5'],
  [/^SM-A556/i, 'Samsung Galaxy A55 5G'],
  [/^SM-A546/i, 'Samsung Galaxy A54 5G'],
  [/^SM-A536/i, 'Samsung Galaxy A53 5G'],
  [/^SM-A356/i, 'Samsung Galaxy A35 5G'],
  [/^SM-A346/i, 'Samsung Galaxy A34 5G'],
  [/^SM-A256/i, 'Samsung Galaxy A25 5G'],
  [/^SM-A15[56]/i, 'Samsung Galaxy A15'],
  [/^SM-A05/i, 'Samsung Galaxy A05'],
  [/^SM-G998/i, 'Samsung Galaxy S21 Ultra'],
  [/^SM-G991/i, 'Samsung Galaxy S21'],
  [/^SM-X[789]/i, 'Samsung Galaxy Tab S9'],
  [/^24030PN60/i, 'Xiaomi 14'],
  [/^23116PN5B/i, 'Xiaomi 14 Pro'],
  [/^2407FPN8E/i, 'Xiaomi 14T Pro'],
  [/^23090RA98/i, 'Redmi Note 13 Pro+ 5G'],
  [/^2312DRA50/i, 'Redmi Note 13 Pro 5G'],
  [/^23129RAA4/i, 'Redmi Note 13'],
  [/^22101316/i, 'Redmi Note 12 Pro'],
  [/^23021RAA2/i, 'Redmi Note 12'],
  [/^2311DRK48/i, 'POCO X6 Pro 5G'],
  [/^23122PCD1/i, 'POCO X6 5G'],
  [/^24069PC21/i, 'POCO F6'],
];

function resolveCommercialAndroidModel(rawModel: string): string {
  const clean = rawModel.replace(/^"|"$/g, '').trim();
  if (!clean) return '';

  for (const [pattern, friendly] of HARDWARE_MODEL_PREFIXES) {
    if (pattern.test(clean)) {
      return `${friendly} (${clean})`;
    }
  }
  if (/^SM-/i.test(clean)) return `Samsung Galaxy (${clean.toUpperCase()})`;
  if (/^Pixel/i.test(clean)) return `Google ${clean}`;
  if (/^Redmi|^POCO|^Xiaomi|^Mi\s/i.test(clean)) return clean;
  if (/^moto|^motorola/i.test(clean)) return clean.startsWith('Motorola') ? clean : `Motorola ${clean}`;
  if (/^CPH/i.test(clean)) return `OPPO (${clean.toUpperCase()})`;
  if (/^RMX/i.test(clean)) return `Realme (${clean.toUpperCase()})`;
  if (/^V2\d{3}/i.test(clean)) return `Vivo (${clean.toUpperCase()})`;
  if (/^ELS-|^ANA-|^VOG-|^MAR-|^HUAWEI/i.test(clean)) return `Huawei (${clean.toUpperCase()})`;
  return clean;
}

function inferApplePhoneModel(
  w: number,
  h: number,
  dpr: number,
  gpu: string,
): string {
  const minDim = Math.min(w, h);
  const maxDim = Math.max(w, h);
  if (minDim === 440 && maxDim === 956) return 'Apple iPhone 16 Pro Max';
  if (minDim === 402 && maxDim === 874) return 'Apple iPhone 16 Pro';
  if (minDim === 430 && maxDim === 932) {
    if (/A17/i.test(gpu)) return 'Apple iPhone 15 Pro Max';
    return 'Apple iPhone 14 Pro Max / 15 Plus / 16 Plus';
  }
  if (minDim === 393 && maxDim === 852) {
    if (/A17/i.test(gpu)) return 'Apple iPhone 15 Pro';
    return 'Apple iPhone 14 Pro / 15 / 16';
  }
  if (minDim === 428 && maxDim === 926) return 'Apple iPhone 12/13 Pro Max · 14 Plus';
  if (minDim === 390 && maxDim === 844) return 'Apple iPhone 12 / 13 / 14';
  if (minDim === 375 && maxDim === 812) return 'Apple iPhone X / XS / 11 Pro · mini';
  if (minDim === 414 && maxDim === 896) {
    return dpr >= 3 ? 'Apple iPhone XS Max / 11 Pro Max' : 'Apple iPhone XR / 11';
  }
  if (minDim === 375 && maxDim === 667) return 'Apple iPhone SE / 8';
  return 'Apple iPhone';
}

export function parseDeviceInfo(
  userAgent: string,
  maxTouchPoints = 0,
  screenWidth = 0,
  screenHeight = 0,
  hints: DeviceClientHints = {},
): DeviceInfo {
  const ua = userAgent || '';
  const hintModel = sanitizeText(hints.model, 80).replace(/^"|"$/g, '');
  const hintPlatform = sanitizeText(hints.platform, 40).replace(/^"|"$/g, '');
  const hintPlatformVersion = sanitizeText(hints.platformVersion, 32).replace(/^"|"$/g, '');
  const hintArch = sanitizeText(hints.architecture, 24).replace(/^"|"$/g, '');
  const gpu = sanitizeText(hints.gpuRenderer, 90);
  const dpr = Number(hints.devicePixelRatio) || 0;

  let os = 'Desconocido';
  if (/iPhone|iPod/i.test(ua)) os = 'iOS';
  else if (/iPad/i.test(ua) || (/Macintosh/i.test(ua) && maxTouchPoints > 1)) os = 'iPadOS';
  else if (/Android/i.test(ua) || /Android/i.test(hintPlatform)) {
    const majorVer = hintPlatformVersion ? hintPlatformVersion.split('.')[0] : '';
    const uaMatch = ua.match(/Android\s([\d.]+)/i);
    if (majorVer && Number(majorVer) >= 11) {
      os = `Android ${hintPlatformVersion}`;
    } else if (uaMatch) {
      os = `Android ${uaMatch[1]}`;
    } else {
      os = 'Android';
    }
  } else if (/Windows/i.test(ua) || /Windows/i.test(hintPlatform)) {
    const majorWin = hintPlatformVersion ? Number(hintPlatformVersion.split('.')[0]) : 0;
    os = majorWin >= 13 ? 'Windows 11' : majorWin >= 1 ? 'Windows 10' : 'Windows';
  } else if (/Mac OS X|Macintosh/i.test(ua) || /macOS/i.test(hintPlatform)) {
    os = hintPlatformVersion ? `macOS ${hintPlatformVersion}` : 'macOS';
  } else if (/CrOS/i.test(ua)) {
    os = 'ChromeOS';
  } else if (/Linux/i.test(ua)) {
    os = 'Linux';
  }

  let browser = 'Navegador Web';
  if (/EdgA|EdgiOS|Edg\//i.test(ua)) browser = 'Microsoft Edge';
  else if (/OPR|Opera/i.test(ua)) browser = 'Opera';
  else if (/SamsungBrowser/i.test(ua)) browser = 'Samsung Internet';
  else if (/CriOS|Chrome/i.test(ua)) browser = 'Chrome';
  else if (/FxiOS|Firefox/i.test(ua)) browser = 'Firefox';
  else if (/Safari/i.test(ua)) browser = 'Safari';

  let category: DeviceInfo['category'] = 'Laptop / Escritorio';
  let deviceName = 'Computadora';

  if (/iPhone/i.test(ua)) {
    category = 'Móvil';
    deviceName = inferApplePhoneModel(screenWidth, screenHeight, dpr, gpu);
  } else if (/iPad/i.test(ua) || (/Macintosh/i.test(ua) && maxTouchPoints > 1)) {
    category = 'Tablet';
    deviceName = /M\d/i.test(gpu) ? 'Apple iPad Pro / Air (M-Series)' : 'Apple iPad';
  } else if (/Android/i.test(ua) || /Android/i.test(hintPlatform)) {
    const isMobile = /Mobile/i.test(ua) || Math.min(screenWidth || 999, screenHeight || 999) < 600;
    category = isMobile ? 'Móvil' : 'Tablet';

    if (hintModel) {
      deviceName = resolveCommercialAndroidModel(hintModel);
    } else if (/SM-[A-Z0-9]+/i.test(ua)) {
      const m = ua.match(/(SM-[A-Z0-9]+)/i);
      deviceName = m ? resolveCommercialAndroidModel(m[1]) : 'Samsung Galaxy';
    } else if (/Pixel\s?[0-9a-zA-Z\s]*/i.test(ua)) {
      const m = ua.match(/(Pixel\s?[0-9a-zA-Z]+)/i);
      deviceName = `Google ${m ? m[1].trim() : 'Pixel'}`;
    } else if (/Redmi|POCO|Mi\s?\d|Xiaomi|22\d{5}|23\d{5}|24\d{5}/i.test(ua)) {
      const m = ua.match(/(Redmi\s?[A-Za-z0-9+]+|POCO\s?[A-Za-z0-9]+|Mi\s?\d+[A-Za-z]*|\d{7}[A-Z0-9]+)/i);
      deviceName = m ? resolveCommercialAndroidModel(m[1]) : 'Xiaomi / Redmi';
    } else if (/moto\s?[a-z0-9]+|Motorola/i.test(ua)) {
      const m = ua.match(/(moto\s?[a-z0-9\s]+?)(?:;|\))/i);
      deviceName = m ? `Motorola ${m[1].trim()}` : 'Motorola';
    } else {
      const buildMatch = ua.match(/;\s*([^;)]+?)\s+Build\//i);
      if (buildMatch && buildMatch[1] && buildMatch[1].trim().toUpperCase() !== 'K' && buildMatch[1].length <= 32) {
        deviceName = resolveCommercialAndroidModel(buildMatch[1].trim());
      } else {
        deviceName = isMobile ? 'Teléfono Android' : 'Tablet Android';
      }
    }
  } else if (/Macintosh/i.test(ua) || /macOS/i.test(hintPlatform)) {
    category = 'Laptop / Escritorio';
    const isArm = /arm/i.test(hintArch) || /Apple M\d/i.test(gpu);
    deviceName = isArm ? 'MacBook / Mac (Apple Silicon)' : 'MacBook / Mac';
  } else if (/Windows/i.test(ua) || /Windows/i.test(hintPlatform)) {
    category = 'Laptop / Escritorio';
    if (hintModel) {
      deviceName = `${hintModel} (Windows)`;
    } else {
      deviceName = maxTouchPoints > 0 ? 'Laptop Táctil Windows' : 'PC / Laptop Windows';
    }
  } else if (/CrOS/i.test(ua)) {
    category = 'Laptop / Escritorio';
    deviceName = 'Chromebook';
  } else if (/Linux/i.test(ua)) {
    category = 'Laptop / Escritorio';
    deviceName = 'Laptop / PC Linux';
  }

  const screen = screenWidth > 0 && screenHeight > 0 ? `${screenWidth}×${screenHeight}` : 'Desconocida';

  return {
    deviceName,
    category,
    os,
    browser,
    screen,
    gpuRenderer: gpu || undefined,
  };
}

export function isVisitorRecentlyOnline(
  lastSeenAt: string | undefined,
  nowMs = Date.now(),
  thresholdMs = 120_000,
): boolean {
  if (!lastSeenAt) return false;
  const parsed = Date.parse(lastSeenAt);
  if (!Number.isFinite(parsed)) return false;
  return nowMs - parsed <= thresholdMs && nowMs - parsed >= -30_000;
}

export function mergeVisitorHistory(
  ...sources: Array<Array<{
    id: string;
    name: string;
    deviceName: string;
    category: 'Móvil' | 'Tablet' | 'Laptop / Escritorio';
    os: string;
    browser: string;
    screen: string;
    gpuRenderer?: string;
    enteredAt: string;
    lastSeenAt?: string;
    visitCount?: number;
    source?: string;
    storageOrigin?: 'cloud' | 'server' | 'local';
  }>>
) {
  const byId = new Map<string, (typeof sources)[number][number]>();

  for (const list of sources) {
    for (const item of list) {
      const key = item.id || `${item.name}::${item.enteredAt}`;
      const existing = byId.get(key);
      if (!existing) {
        byId.set(key, {
          ...item,
          lastSeenAt: item.lastSeenAt || item.enteredAt,
          visitCount: item.visitCount && item.visitCount > 0 ? item.visitCount : 1,
        });
        continue;
      }

      const prevLast = Date.parse(existing.lastSeenAt || existing.enteredAt) || 0;
      const nextLast = Date.parse(item.lastSeenAt || item.enteredAt) || 0;
      const prevEntered = Date.parse(existing.enteredAt) || Number.MAX_SAFE_INTEGER;
      const nextEntered = Date.parse(item.enteredAt) || Number.MAX_SAFE_INTEGER;

      byId.set(key, {
        ...existing,
        ...item,
        enteredAt: nextEntered < prevEntered ? item.enteredAt : existing.enteredAt,
        lastSeenAt:
          nextLast >= prevLast
            ? item.lastSeenAt || item.enteredAt
            : existing.lastSeenAt || existing.enteredAt,
        visitCount: Math.max(existing.visitCount || 1, item.visitCount || 1),
        storageOrigin:
          existing.storageOrigin === 'cloud' || item.storageOrigin === 'cloud'
            ? 'cloud'
            : item.storageOrigin || existing.storageOrigin,
      });
    }
  }

  return Array.from(byId.values()).sort((a, b) => {
    const tA = Date.parse(a.lastSeenAt || a.enteredAt) || 0;
    const tB = Date.parse(b.lastSeenAt || b.enteredAt) || 0;
    return tB - tA;
  });
}
