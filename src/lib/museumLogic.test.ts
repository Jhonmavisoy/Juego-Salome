import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_BACKGROUND_MUSIC_VOLUME,
  SHELF_ANCHORS,
  SHELF_COUNT,
  appendMediaAccessParam,
  buildGuestInviteUrl,
  clampBackgroundMusicVolume,
  clampPlayerPosition,
  getNextTrackIndex,
  isInsideBlackRoom,
  isVisitorRecentlyOnline,
  mergeVisitorHistory,
  parseDeviceInfo,
  sanitizeText,
} from './museumLogic.ts';

test('parseDeviceInfo detects exact iPhone, Galaxy S24 Ultra, Redmi Note 13, and Windows 11 models', () => {
  const iphone15Pro = parseDeviceInfo(
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
    5,
    393,
    852,
    { devicePixelRatio: 3, gpuRenderer: 'Apple A17 Pro GPU' },
  );
  assert.equal(iphone15Pro.category, 'Móvil');
  assert.equal(iphone15Pro.deviceName, 'Apple iPhone 15 Pro');
  assert.equal(iphone15Pro.os, 'iOS');
  assert.equal(iphone15Pro.browser, 'Safari');
  assert.equal(iphone15Pro.gpuRenderer, 'Apple A17 Pro GPU');

  const samsungS24 = parseDeviceInfo(
    'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
    5,
    412,
    915,
    { model: 'SM-S928B', platform: 'Android', platformVersion: '14.0.0' },
  );
  assert.equal(samsungS24.category, 'Móvil');
  assert.equal(samsungS24.deviceName, 'Samsung Galaxy S24 Ultra (SM-S928B)');
  assert.equal(samsungS24.os, 'Android 14.0.0');

  const redmi = parseDeviceInfo(
    'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
    5,
    393,
    873,
    { model: '2312DRA50G', platform: 'Android', platformVersion: '14' },
  );
  assert.equal(redmi.deviceName, 'Redmi Note 13 Pro 5G (2312DRA50G)');

  const win11 = parseDeviceInfo(
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    0,
    1920,
    1080,
    { platform: 'Windows', platformVersion: '15.0.0', gpuRenderer: 'NVIDIA GeForce RTX 4060' },
  );
  assert.equal(win11.category, 'Laptop / Escritorio');
  assert.equal(win11.os, 'Windows 11');
  assert.equal(win11.gpuRenderer, 'NVIDIA GeForce RTX 4060');
});

test('isInsideBlackRoom detects transition into pitch-black isolation room', () => {
  assert.equal(isInsideBlackRoom(0, 5), false);
  assert.equal(isInsideBlackRoom(0, -23.8), false);
  assert.equal(isInsideBlackRoom(0, -25.2), true);
  assert.equal(isInsideBlackRoom(-3.5, -29.0), true);
  assert.equal(isInsideBlackRoom(10.0, -29.0), false);
});

test('clampPlayerPosition keeps player in corridors, handles center partitions including Partition C, and allows portal doorway', () => {
  const inPortal = clampPlayerPosition(0, -23.8);
  assert.equal(inPortal.x, 0);
  assert.equal(inPortal.z, -23.8);

  const blockedAtWall = clampPlayerPosition(5.0, -23.8);
  assert.ok(blockedAtWall.z >= -23.8 + 0.5);

  const blockedPartition = clampPlayerPosition(-2.2, 2.2);
  assert.ok(Math.abs(blockedPartition.x - -2.2) >= 0.7);

  const blockedPartitionC = clampPlayerPosition(3.8, -16.2);
  assert.ok(Math.abs(blockedPartitionC.z - -16.2) >= 0.7);

  const clampedRight = clampPlayerPosition(20, 0);
  assert.ok(clampedRight.x < 8.7);
});

test('SHELF_ANCHORS provides 13 sequential unique slots and background music volume caps at 50%', () => {
  assert.equal(SHELF_COUNT, 13);
  assert.equal(SHELF_ANCHORS.length, 13);
  SHELF_ANCHORS.forEach((a, idx) => assert.equal(a.slotIndex, idx));

  assert.equal(MAX_BACKGROUND_MUSIC_VOLUME, 0.5);
  assert.equal(clampBackgroundMusicVolume(1.0), 0.5);
  assert.equal(clampBackgroundMusicVolume(0.3), 0.3);
  assert.equal(clampBackgroundMusicVolume(-0.2), 0);
});

test('getNextTrackIndex loops cleanly back to 0', () => {
  assert.equal(getNextTrackIndex(0, 3), 1);
  assert.equal(getNextTrackIndex(2, 3), 0);
  assert.equal(getNextTrackIndex(0, 1), 0);
  assert.equal(getNextTrackIndex(0, 0), -1);
});

test('buildGuestInviteUrl, appendMediaAccessParam, and sanitizeText format safely', () => {
  assert.equal(
    buildGuestInviteUrl('https://museo.example.com/', 'abc123xyz'),
    'https://museo.example.com/?vista=invitado&acceso=abc123xyz',
  );
  assert.equal(
    appendMediaAccessParam('/api/media/foto.jpg', 'abc123xyz'),
    '/api/media/foto.jpg?acceso=abc123xyz',
  );
  assert.equal(
    appendMediaAccessParam('/api/media/foto.jpg?token=old', null, 'newTok'),
    '/api/media/foto.jpg?token=newTok',
  );
  assert.equal(
    appendMediaAccessParam('/src/assets/images/seed.jpg', 'abc123xyz'),
    '/src/assets/images/seed.jpg',
  );
  assert.equal(sanitizeText('   Hola Mundo   ', 6), 'Hola M');
});

test('staticCatalog maps all 13 curated shelves, cinema, and music to permanent /multimedia/ assets', async () => {
  const {
    CURATED_CINEMA_DEFAULT,
    CURATED_MULTIMEDIA_SHELVES,
    CURATED_MUSIC_DEFAULTS,
    STATIC_GUEST_ACCESS_KEY,
    createStaticFallbackMuseumState,
  } = await import('./staticCatalog.ts');

  assert.equal(STATIC_GUEST_ACCESS_KEY, 'rXH7bbpft4zp');
  assert.equal(CURATED_MULTIMEDIA_SHELVES.length, 13);
  for (let i = 0; i < 13; i++) {
    assert.equal(CURATED_MULTIMEDIA_SHELVES[i].slotIndex, i);
    assert.ok(
      CURATED_MULTIMEDIA_SHELVES[i].mediaUrl.startsWith('/multimedia/'),
      `Shelf ${i} must point to /multimedia/`,
    );
    assert.ok(CURATED_MULTIMEDIA_SHELVES[i].description.length > 5);
  }
  assert.equal(CURATED_CINEMA_DEFAULT.videoUrl, '/multimedia/sala-negra-recuerdos.mp4');
  assert.equal(
    CURATED_MUSIC_DEFAULTS[0].audioUrl,
    '/multimedia/musica-aunque-no-sea-conmigo.mp3',
  );

  const fallback = createStaticFallbackMuseumState('https://museo.example.com');
  assert.equal(fallback.shelves.length, 13);
  assert.equal(
    fallback.publicUrl,
    'https://museo.example.com/?vista=invitado&acceso=rXH7bbpft4zp',
  );
});

test('mergeVisitorHistory preserves earliest entry, latest connection time, highest visitCount, and sorts by recent connection', () => {
  const local = [
    {
      id: 'vis_1',
      name: 'Salomé',
      deviceName: 'Apple iPhone 15 Pro',
      category: 'Móvil' as const,
      os: 'iOS',
      browser: 'Safari',
      screen: '393×852',
      enteredAt: '2026-12-04T10:00:00.000Z',
      lastSeenAt: '2026-12-04T10:02:00.000Z',
      visitCount: 1,
      storageOrigin: 'local' as const,
    },
  ];
  const cloud = [
    {
      id: 'vis_1',
      name: 'Salomé',
      deviceName: 'Apple iPhone 15 Pro',
      category: 'Móvil' as const,
      os: 'iOS',
      browser: 'Safari',
      screen: '393×852',
      enteredAt: '2026-12-04T10:00:05.000Z',
      lastSeenAt: '2026-12-04T12:15:00.000Z',
      visitCount: 3,
      storageOrigin: 'cloud' as const,
    },
    {
      id: 'vis_2',
      name: 'Camila',
      deviceName: 'Samsung Galaxy S24 Ultra',
      category: 'Móvil' as const,
      os: 'Android 14',
      browser: 'Chrome',
      screen: '412×915',
      enteredAt: '2026-12-04T11:00:00.000Z',
      lastSeenAt: '2026-12-04T11:05:00.000Z',
      visitCount: 1,
      storageOrigin: 'cloud' as const,
    },
  ];

  const merged = mergeVisitorHistory(cloud, local);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].id, 'vis_1');
  assert.equal(merged[0].enteredAt, '2026-12-04T10:00:00.000Z');
  assert.equal(merged[0].lastSeenAt, '2026-12-04T12:15:00.000Z');
  assert.equal(merged[0].visitCount, 3);
  assert.equal(merged[0].storageOrigin, 'cloud');
  assert.equal(merged[1].id, 'vis_2');
});

test('isVisitorRecentlyOnline detects active sessions within 2 minutes', () => {
  const now = Date.parse('2026-12-04T12:00:00.000Z');
  assert.equal(isVisitorRecentlyOnline('2026-12-04T11:59:10.000Z', now), true);
  assert.equal(isVisitorRecentlyOnline('2026-12-04T11:55:00.000Z', now), false);
  assert.equal(isVisitorRecentlyOnline(undefined, now), false);
});
