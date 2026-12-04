export type MediaKind = 'photo' | 'video';

export interface ShelfExhibit {
  id: string;
  slotIndex: number; // 0..12 (Estante 01..13)
  label: string;
  title: string;
  author: string;
  year: string;
  description: string;
  mediaKind: MediaKind | null;
  mediaUrl: string | null;
  isDefaultSeed?: boolean;
  updatedAt: string;
}

export interface CinemaConfig {
  title: string;
  description: string;
  videoUrl: string | null;
  updatedAt: string;
}

export interface MusicTrack {
  id: string;
  title: string;
  artist: string;
  audioUrl: string;
  durationLabel?: string;
  addedAt: string;
}

export interface DeviceClientHints {
  model?: string;
  platform?: string;
  platformVersion?: string;
  architecture?: string;
  devicePixelRatio?: number;
  gpuRenderer?: string;
  hardwareConcurrency?: number;
  deviceMemory?: number;
}

export interface DeviceInfo {
  deviceName: string; // e.g., "Samsung Galaxy S24 Ultra (SM-S928B)" or "Apple iPhone 15 Pro"
  category: 'Móvil' | 'Tablet' | 'Laptop / Escritorio';
  os: string;
  browser: string;
  screen: string;
  gpuRenderer?: string;
}

export interface VisitorRecord {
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
}

export interface MuseumComment {
  id: string;
  authorName: string;
  message: string;
  targetType: 'space' | 'shelf';
  slotIndex: number | null;
  x: number | null;
  z: number | null;
  deviceName?: string; // Visible only in Admin history
  createdAt: string;
}

export interface MuseumPublicState {
  museumName: string;
  shelves: ShelfExhibit[];
  cinema: CinemaConfig;
  music: MusicTrack[];
  comments: MuseumComment[];
  publicUrl: string;
}

export interface AdminAuthStatus {
  passcodeConfigured: boolean;
  needsFirstRunSetup: boolean;
  usingEnvPasscode: boolean;
}
