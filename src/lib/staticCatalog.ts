import type {
  CinemaConfig,
  MediaKind,
  MuseumPublicState,
  MusicTrack,
  ShelfExhibit,
} from './museumTypes.ts';
import { SHELF_COUNT, buildGuestInviteUrl } from './museumLogic.ts';

export const STATIC_GUEST_ACCESS_KEY = 'rXH7bbpft4zp';
export const DEFAULT_OFFLINE_PASSCODE = '1234';

export interface CuratedMediaItem {
  slotIndex: number;
  mediaKind: MediaKind;
  mediaUrl: string;
  title: string;
  author: string;
  year: string;
  description: string;
}

export const CURATED_MULTIMEDIA_SHELVES: CuratedMediaItem[] = [
  {
    slotIndex: 0,
    mediaKind: 'video',
    mediaUrl: '/multimedia/estante-01-caminata-nocturna.mp4',
    title: 'Caminata nocturna',
    author: 'Salome',
    year: '2025',
    description: 'Una noche de amor haciendo tik toks',
  },
  {
    slotIndex: 1,
    mediaKind: 'photo',
    mediaUrl: '/multimedia/estante-02-mi-jugadora.png',
    title: 'Mi jugadora #1',
    author: 'Jhon',
    year: '2025',
    description: 'Te apoyaré siempre <3',
  },
  {
    slotIndex: 2,
    mediaKind: 'video',
    mediaUrl: '/multimedia/estante-03-un-beso.mp4',
    title: 'Un Beso Robado',
    author: 'Jhon & Salomé',
    year: '2025',
    description:
      'Un instante tierno de cariño y sonrisas compartidas bajo la calidez del momento.',
  },
  {
    slotIndex: 3,
    mediaKind: 'photo',
    mediaUrl: '/multimedia/estante-04-sapo-helado.jpg',
    title: 'Helado y Sombrero de Ranita',
    author: 'Jhon & Salomé',
    year: '2025',
    description:
      'Tarde soleada disfrutando un cono de helado juntos, con sombrero tejido de ranita y gafas blancas.',
  },
  {
    slotIndex: 4,
    mediaKind: 'video',
    mediaUrl: '/multimedia/estante-05-cita-casual.mp4',
    title: 'Nuestra Cita Casual',
    author: 'Jhon & Salomé',
    year: '2025',
    description:
      'Miradas cómplices y compañía tranquila compartiendo una salida sin prisas.',
  },
  {
    slotIndex: 5,
    mediaKind: 'photo',
    mediaUrl: '/multimedia/estante-06-boda.jpg',
    title: 'Noche de Gala',
    author: 'Jhon & Salomé',
    year: '2025',
    description:
      'Elegancia y complicidad bajo las luces cálidas de una velada inolvidable.',
  },
  {
    slotIndex: 6,
    mediaKind: 'photo',
    mediaUrl: '/multimedia/estante-07-teatro.jpg',
    title: 'Tarde en el Teatro',
    author: 'Jhon & Salomé',
    year: '2025',
    description:
      'Retrato juntos frente al gran mural artístico antes de disfrutar la función.',
  },
  {
    slotIndex: 7,
    mediaKind: 'photo',
    mediaUrl: '/multimedia/estante-08-cita-casual-3.jpg',
    title: 'Risas y Maquillaje',
    author: 'Jhon & Salomé',
    year: '2025',
    description:
      'Una cita llena de juego, gestos divertidos y espontaneidad que siempre saca una sonrisa.',
  },
  {
    slotIndex: 8,
    mediaKind: 'photo',
    mediaUrl: '/multimedia/estante-09-juego-guitarras.jpeg',
    title: 'Duelo de Guitarras',
    author: 'Jhon & Salomé',
    year: '2025',
    description:
      'Competencia musical entre luces neón tocando guitarras arcade hombro con hombro.',
  },
  {
    slotIndex: 9,
    mediaKind: 'photo',
    mediaUrl: '/multimedia/estante-10-cita-casual-2.jpeg',
    title: 'Momento de Calma',
    author: 'Jhon & Salomé',
    year: '2025',
    description:
      'La paz de estar cerca, sin poses, guardando un recuerdo sencillo y verdadero.',
  },
  {
    slotIndex: 10,
    mediaKind: 'photo',
    mediaUrl: '/multimedia/estante-11-cuidamos-pichon.png',
    title: 'Cuidando a un Pichón',
    author: 'Jhon & Salomé',
    year: '2025',
    description:
      'Protegiendo entre las manos a un pequeño pichón bajo el cielo azul, un gesto de ternura compartida.',
  },
  {
    slotIndex: 11,
    mediaKind: 'photo',
    mediaUrl: '/multimedia/estante-12-familia.png',
    title: 'En el Páramo en Familia',
    author: 'Jhon & Salomé',
    year: '2025',
    description:
      'Excursión entre la neblina de la montaña y los frailejones junto a su familia.',
  },
  {
    slotIndex: 12,
    mediaKind: 'photo',
    mediaUrl: '/multimedia/estante-13-cumpleanos.png',
    title: 'Celebración de Cumpleaños',
    author: 'Jhon & Salomé',
    year: '2025',
    description:
      'Festejo especial con pastel temático de corazón y momentos dulces para recordar.',
  },
];

export const CURATED_CINEMA_DEFAULT: CinemaConfig = {
  title: 'Recuerdos — Nuestra Historia',
  description:
    '«A veces te extraño, y sonrío al recordar.» Proyección especial de nuestros momentos juntos en la Sala Negra.',
  videoUrl: '/multimedia/sala-negra-recuerdos.mp4',
  updatedAt: '2025-01-01T00:00:00.000Z',
};

export const CURATED_MUSIC_DEFAULTS: MusicTrack[] = [
  {
    id: 'curated-track-1',
    title: 'Aunque no sea conmigo',
    artist: 'Enrique Bunbury (2018 Remaster)',
    audioUrl: '/multimedia/musica-aunque-no-sea-conmigo.mp3',
    addedAt: '2025-01-01T00:00:00.000Z',
  },
];

export function buildStaticCuratedShelves(timestamp = '2025-01-01T00:00:00.000Z'): ShelfExhibit[] {
  const result: ShelfExhibit[] = [];
  for (let i = 0; i < SHELF_COUNT; i++) {
    const item = CURATED_MULTIMEDIA_SHELVES[i];
    const label = `Estante ${String(i + 1).padStart(2, '0')}`;
    if (item) {
      result.push({
        id: `shelf-${i}`,
        slotIndex: i,
        label,
        title: item.title,
        author: item.author,
        year: item.year,
        description: item.description,
        mediaKind: item.mediaKind,
        mediaUrl: item.mediaUrl,
        isDefaultSeed: false,
        updatedAt: timestamp,
      });
    } else {
      result.push({
        id: `shelf-${i}`,
        slotIndex: i,
        label,
        title: label,
        author: '',
        year: '',
        description: '',
        mediaKind: null,
        mediaUrl: null,
        isDefaultSeed: false,
        updatedAt: timestamp,
      });
    }
  }
  return result;
}

export function createStaticFallbackMuseumState(origin = ''): MuseumPublicState {
  return {
    museumName: 'Museo Lumière',
    shelves: buildStaticCuratedShelves(),
    cinema: { ...CURATED_CINEMA_DEFAULT },
    music: CURATED_MUSIC_DEFAULTS.map((t) => ({ ...t })),
    comments: [],
    publicUrl: origin ? buildGuestInviteUrl(origin, STATIC_GUEST_ACCESS_KEY) : '',
  };
}
