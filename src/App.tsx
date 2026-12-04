import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Eye,
  Film,
  Gamepad2,
  Lock,
  MessageSquare,
  Pause,
  Play,
  QrCode,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { AdminDashboard } from './components/AdminDashboard';
import { BackgroundMusicPlayer } from './components/BackgroundMusicPlayer';
import { CommentsDrawer } from './components/CommentsDrawer';
import { ExhibitLightbox } from './components/ExhibitLightbox';
import { GuestWelcomeModal } from './components/GuestWelcomeModal';
import { MobileJoystick } from './components/MobileJoystick';
import { PrivateAccessGate } from './components/PrivateAccessGate';
import { collectExactDeviceHints } from './lib/deviceDetect';
import { appendMediaAccessParam } from './lib/museumLogic';
import {
  addCommentLocally,
  cacheServerMuseumState,
  fetchWithTimeout,
  getStaticOrCachedMuseumState,
  isJsonContent,
  isOfflineAdminToken,
  isServerlessHostDetected,
  verifyGuestKeyOffline,
  verifyOfflineOrServerAuthStatus,
} from './lib/offlineBridge';
import type {
  AdminAuthStatus,
  MuseumComment,
  MuseumPublicState,
  ShelfExhibit,
  VisitorRecord,
} from './lib/museumTypes';
import {
  MuseumViewport,
  type MuseumViewportHandle,
} from './museum/MuseumViewport';

function isGuestRoute(): boolean {
  const params = new URLSearchParams(window.location.search);
  return (
    params.get('vista') === 'invitado' ||
    window.location.pathname === '/invitado'
  );
}

function readGuestAccessParam(): string {
  const params = new URLSearchParams(window.location.search);
  return (params.get('acceso') || '').trim();
}

function isAutostartFlag(): boolean {
  const params = new URLSearchParams(window.location.search);
  return params.get('autostart') === '1';
}

export default function App() {
  const [guestMode, setGuestMode] = useState<boolean>(() => isGuestRoute());
  const [guestAccessKey, setGuestAccessKey] = useState<string>(() =>
    readGuestAccessParam(),
  );
  const [autostart] = useState<boolean>(() => isAutostartFlag());

  const [authStatus, setAuthStatus] = useState<AdminAuthStatus | null>(null);
  const [accessChecked, setAccessChecked] = useState(false);
  const [accessVerified, setAccessVerified] = useState(false);

  const [museum, setMuseum] = useState<MuseumPublicState>(() =>
    getStaticOrCachedMuseumState(),
  );
  const [loading, setLoading] = useState(false);

  // Guest tour registration & audio unlock
  const [guestVisitor, setGuestVisitor] = useState<VisitorRecord | null>(null);
  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const [musicMuted, setMusicMuted] = useState(false);
  const [trackIndex, setTrackIndex] = useState(0);

  // Spatial & interactive state
  const [inBlackRoom, setInBlackRoom] = useState(false);
  const [nearbyShelf, setNearbyShelf] = useState<ShelfExhibit | null>(null);
  const [activeLightboxShelf, setActiveLightboxShelf] =
    useState<ShelfExhibit | null>(null);
  const [cinemaPlaying, setCinemaPlaying] = useState(false);

  // Comments UI state
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [focusedComment, setFocusedComment] = useState<MuseumComment | null>(
    null,
  );

  // Admin panel & token held in memory only
  const [adminOpen, setAdminOpen] = useState(false);
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [runtimeMediaKey, setRuntimeMediaKey] = useState<string>('');

  // HUD controls collapse & mobile joystick preference
  const [hudCollapsed, setHudCollapsed] = useState(false);
  const [isTouchEnv, setIsTouchEnv] = useState(false);
  const [forceJoystick, setForceJoystick] = useState(false);

  const viewportRef = useRef<MuseumViewportHandle | null>(null);

  // Procedural Web Audio fallback tone inside Black Room ONLY if no custom video uploaded
  const ambientCinemaAudioRef = useRef<{
    ctx: AudioContext;
    osc1: OscillatorNode;
    osc2: OscillatorNode;
    gain: GainNode;
  } | null>(null);

  useEffect(() => {
    const checkTouchOrMobile = () => {
      const touch =
        'ontouchstart' in window ||
        (navigator.maxTouchPoints || 0) > 0 ||
        window.innerWidth < 1024;
      setIsTouchEnv(touch);
    };
    checkTouchOrMobile();
    window.addEventListener('resize', checkTouchOrMobile);
    return () => window.removeEventListener('resize', checkTouchOrMobile);
  }, []);

  // Verify whether current session holds valid Admin auth or valid QR Guest Access Key (with serverless HTTPS fallback)
  useEffect(() => {
    let active = true;
    const verifyAccess = async () => {
      try {
        const status = await verifyOfflineOrServerAuthStatus();
        if (active) setAuthStatus(status);
      } catch {
        // Ignore status check transient issue
      }

      if (adminToken) {
        if (active) {
          setAccessVerified(true);
          setAccessChecked(true);
        }
        return;
      }

      if (!guestMode) {
        if (active) {
          setAccessVerified(true);
          setAccessChecked(true);
        }
        return;
      }

      if (guestMode && guestAccessKey) {
        if (!isServerlessHostDetected()) {
          try {
            const res = await fetchWithTimeout(
              `/api/access/verify?acceso=${encodeURIComponent(guestAccessKey)}`,
              {},
              3000,
            );
            if (isJsonContent(res)) {
              if (active) {
                setAccessVerified(res.ok);
                setAccessChecked(true);
              }
              return;
            }
          } catch {
            // Server unreachable -> verify against embedded static key
          }
        }
        if (active) {
          setAccessVerified(verifyGuestKeyOffline(guestAccessKey));
          setAccessChecked(true);
        }
        return;
      }

      if (active) {
        setAccessVerified(false);
        setAccessChecked(true);
        setLoading(false);
      }
    };

    verifyAccess();
    return () => {
      active = false;
    };
  }, [adminToken, guestMode, guestAccessKey]);

  const hasAccess = Boolean(adminToken || !guestMode || (guestAccessKey && accessVerified));

  const fetchMuseum = useCallback(async () => {
    if (!adminToken && guestMode && !(guestAccessKey && accessVerified)) {
      return;
    }
    if (isOfflineAdminToken(adminToken) || isServerlessHostDetected()) {
      setMuseum(getStaticOrCachedMuseumState());
      setLoading(false);
      return;
    }
    try {
      const headers: Record<string, string> = {};
      if (adminToken) {
        headers.Authorization = `Bearer ${adminToken}`;
      }
      if (guestAccessKey) {
        headers['x-guest-access'] = guestAccessKey;
      } else if (!guestMode) {
        headers['x-root-public-entry'] = '1';
      }
      const query = !adminToken && guestAccessKey
        ? `?acceso=${encodeURIComponent(guestAccessKey)}`
        : '';
      const res = await fetchWithTimeout(`/api/museum${query}`, { headers }, 3500);
      if (isJsonContent(res)) {
        if (res.ok) {
          const serverAccessHeader = res.headers.get('x-museum-access');
          if (serverAccessHeader) {
            setRuntimeMediaKey(serverAccessHeader);
          }
          const data = (await res.json()) as MuseumPublicState;
          setMuseum(data);
          cacheServerMuseumState(data);
        } else if (res.status === 401 || res.status === 403) {
          setAccessVerified(false);
        }
      } else {
        setMuseum(getStaticOrCachedMuseumState());
      }
    } catch {
      // Server offline / sleeping -> keep permanent /multimedia/ catalog
      setMuseum(getStaticOrCachedMuseumState());
    } finally {
      setLoading(false);
    }
  }, [adminToken, guestMode, guestAccessKey, accessVerified]);

  useEffect(() => {
    if (hasAccess) {
      fetchMuseum();
    }
  }, [hasAccess, fetchMuseum]);

  // Append access parameter (?acceso=... or ?token=...) so <img>, <video>, <audio>, and WebGL textures load securely
  const authorizedMuseum = useMemo<MuseumPublicState>(() => {
    const activeGuestKey = guestMode
      ? guestAccessKey
      : runtimeMediaKey || guestAccessKey || null;
    const activeToken = adminToken;
    return {
      ...museum,
      shelves: museum.shelves.map((shelf) => ({
        ...shelf,
        mediaUrl: appendMediaAccessParam(
          shelf.mediaUrl,
          activeGuestKey,
          activeToken,
        ),
      })),
      cinema: {
        ...museum.cinema,
        videoUrl: appendMediaAccessParam(
          museum.cinema.videoUrl,
          activeGuestKey,
          activeToken,
        ),
      },
      music: museum.music.map((track) => ({
        ...track,
        audioUrl:
          appendMediaAccessParam(track.audioUrl, activeGuestKey, activeToken) ||
          track.audioUrl,
      })),
    };
  }, [museum, guestMode, guestAccessKey, runtimeMediaKey, adminToken]);

  const handleAddComment = useCallback(
    async (payload: {
      authorName: string;
      message: string;
      targetType: 'space' | 'shelf';
      slotIndex: number | null;
      x?: number | null;
      z?: number | null;
    }): Promise<boolean> => {
      try {
        const clientHints = await collectExactDeviceHints();
        if (isServerlessHostDetected() || isOfflineAdminToken(adminToken)) {
          const nextComments = addCommentLocally({ ...payload, clientHints });
          setMuseum((prev) => ({ ...prev, comments: nextComments }));
          return true;
        }
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
        };
        if (adminToken) {
          headers.Authorization = `Bearer ${adminToken}`;
        }
        if (guestAccessKey) {
          headers['x-guest-access'] = guestAccessKey;
        } else if (!guestMode) {
          headers['x-root-public-entry'] = '1';
        }

        const res = await fetchWithTimeout(
          '/api/comments',
          {
            method: 'POST',
            headers,
            body: JSON.stringify({
              authorName: payload.authorName,
              message: payload.message,
              targetType: payload.targetType,
              slotIndex: payload.slotIndex,
              x: payload.x ?? null,
              z: payload.z ?? null,
              accessKey: guestAccessKey || undefined,
              maxTouchPoints: navigator.maxTouchPoints || 0,
              screenWidth: window.screen?.width || window.innerWidth,
              screenHeight: window.screen?.height || window.innerHeight,
              clientHints,
            }),
          },
          3500,
        );

        if (isJsonContent(res)) {
          if (!res.ok) return false;
          const data = await res.json();
          if (Array.isArray(data.comments)) {
            setMuseum((prev) => ({
              ...prev,
              comments: data.comments as MuseumComment[],
            }));
          } else {
            await fetchMuseum();
          }
          return true;
        }
        // Fallback: save comment locally when server is offline
        const nextComments = addCommentLocally({ ...payload, clientHints });
        setMuseum((prev) => ({ ...prev, comments: nextComments }));
        return true;
      } catch {
        const nextComments = addCommentLocally(payload);
        setMuseum((prev) => ({ ...prev, comments: nextComments }));
        return true;
      }
    },
    [adminToken, guestAccessKey, fetchMuseum],
  );

  // Sync URL navigation cleanly
  const switchToGuestView = (inviteUrl?: string) => {
    setAdminOpen(false);
    setGuestVisitor(null);
    const target = inviteUrl || museum.publicUrl;
    if (target) {
      const parsed = new URL(target, window.location.origin);
      const key = (parsed.searchParams.get('acceso') || '').trim();
      if (key) {
        setGuestAccessKey(key);
        setAccessVerified(true);
      }
      setGuestMode(true);
      window.history.pushState({}, '', parsed.toString());
      return;
    }
    setGuestMode(true);
    const url = new URL(window.location.href);
    url.searchParams.set('vista', 'invitado');
    if (guestAccessKey) {
      url.searchParams.set('acceso', guestAccessKey);
    }
    window.history.pushState({}, '', url.toString());
  };

  const switchToAdminMainView = () => {
    setGuestMode(false);
    const url = new URL(window.location.href);
    url.searchParams.delete('vista');
    url.searchParams.delete('acceso');
    if (url.pathname === '/invitado') {
      url.pathname = '/';
    }
    window.history.pushState({}, '', url.toString());
  };

  useEffect(() => {
    const onPopState = () => {
      setGuestMode(isGuestRoute());
      setGuestAccessKey(readGuestAccessParam());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Acoustic Isolation: stop Cinema playback & procedural tone when exiting Black Room
  useEffect(() => {
    if (!inBlackRoom && cinemaPlaying) {
      setCinemaPlaying(false);
    }
  }, [inBlackRoom, cinemaPlaying]);

  useEffect(() => {
    const shouldRunFallbackTone =
      inBlackRoom && cinemaPlaying && !authorizedMuseum.cinema.videoUrl;

    if (shouldRunFallbackTone) {
      if (!ambientCinemaAudioRef.current) {
        try {
          const AudioCtx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext: typeof AudioContext })
              .webkitAudioContext;
          const ctx = new AudioCtx();
          const gain = ctx.createGain();
          gain.gain.value = 0.06;
          gain.connect(ctx.destination);

          const osc1 = ctx.createOscillator();
          osc1.type = 'sine';
          osc1.frequency.value = 110;
          osc1.connect(gain);
          osc1.start();

          const osc2 = ctx.createOscillator();
          osc2.type = 'triangle';
          osc2.frequency.value = 164.81;
          osc2.connect(gain);
          osc2.start();

          ambientCinemaAudioRef.current = { ctx, osc1, osc2, gain };
        } catch {
          // Ignore audio context restriction
        }
      }
    } else if (ambientCinemaAudioRef.current) {
      try {
        ambientCinemaAudioRef.current.osc1.stop();
        ambientCinemaAudioRef.current.osc2.stop();
        ambientCinemaAudioRef.current.ctx.close();
      } catch {
        // Ignore
      }
      ambientCinemaAudioRef.current = null;
    }
  }, [inBlackRoom, cinemaPlaying, authorizedMuseum.cinema.videoUrl]);

  // Show loading screen briefly while verifying QR link key
  if (!accessChecked) {
    return (
      <div className="w-full h-full bg-[#0E0C0A] text-[#D9B97E] flex items-center justify-center text-sm font-serif">
        Verificando acceso al museo…
      </div>
    );
  }

  // Private Access Gate: block anyone without valid QR/invite key OR admin credentials
  if (!hasAccess) {
    return (
      <PrivateAccessGate
        isGuestAttempt={guestMode}
        authStatus={authStatus}
        onAdminAuthenticated={(token) => {
          setAdminToken(token);
          setGuestMode(false);
          setAccessVerified(true);
        }}
      />
    );
  }

  const showGuestWelcome = !adminToken && !guestVisitor && !autostart && !adminOpen;
  const showJoystick = isTouchEnv || forceJoystick;
  const currentTrack =
    authorizedMuseum.music.length > 0
      ? authorizedMuseum.music[trackIndex % authorizedMuseum.music.length]
      : null;

  return (
    <div
      data-view={adminToken && !guestMode ? 'admin' : 'guest'}
      data-zone={inBlackRoom ? 'black-room' : 'gallery'}
      className="relative w-full h-full overflow-hidden bg-[#12100E] text-[#F5F1EA]"
      onPointerDown={() => {
        if (!audioUnlocked && !showGuestWelcome) {
          setAudioUnlocked(true);
        }
      }}
    >
      {/* 3D First-Person Museum Canvas */}
      {!loading && (
        <MuseumViewport
          ref={viewportRef}
          shelves={authorizedMuseum.shelves}
          cinema={authorizedMuseum.cinema}
          comments={authorizedMuseum.comments}
          cinemaPlaying={cinemaPlaying}
          onSelectShelf={(shelf) => {
            setAudioUnlocked(true);
            setActiveLightboxShelf(shelf);
          }}
          onSelectComment={(comment) => {
            setAudioUnlocked(true);
            setFocusedComment(comment);
            setCommentsOpen(true);
          }}
          onEnterBlackRoomChange={(entered) => {
            setInBlackRoom(entered);
          }}
          onNearbyShelfChange={(shelf) => {
            setNearbyShelf(shelf);
          }}
          onCinemaEnded={() => {
            setCinemaPlaying(false);
          }}
          onPressCinemaPlay={() => {
            if (inBlackRoom) {
              setCinemaPlaying((prev) => !prev);
            } else {
              viewportRef.current?.teleportTo(0, -27.2, 0);
            }
          }}
        />
      )}

      {/* Background Looping Music Controller (Silenced automatically inside Black Room) */}
      <BackgroundMusicPlayer
        tracks={authorizedMuseum.music}
        unlocked={audioUnlocked}
        mutedByUser={musicMuted}
        silencedByRoom={
          inBlackRoom ||
          Boolean(
            activeLightboxShelf && activeLightboxShelf.mediaKind === 'video',
          )
        }
        currentTrackIndex={trackIndex}
        onTrackChange={(nextIdx) => setTrackIndex(nextIdx)}
      />

      {/* Top Navigation Bar */}
      <header
        className={`fixed top-0 left-0 right-0 z-20 px-3 sm:px-6 py-2.5 flex items-center justify-between gap-4 border-b transition-colors ${
          inBlackRoom
            ? 'bg-black/95 border-white/5'
            : 'bg-[#14110E]/92 border-white/10'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <span className="font-serif text-lg sm:text-xl font-semibold tracking-tight text-[#F7F3EB] whitespace-nowrap shrink-0">
            {authorizedMuseum.museumName}
          </span>
          <span aria-hidden="true" className="hidden sm:inline text-white/25">
            ·
          </span>
          <span className="hidden sm:inline text-xs text-[#B8AE9F] whitespace-nowrap truncate">
            {inBlackRoom
              ? 'Sala Negra (Audio Aislado)'
              : guestVisitor
                ? `Visitante: ${guestVisitor.name}`
                : guestMode
                  ? 'Recorrido de Invitado'
                  : 'Galería Principal'}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {authorizedMuseum.music.length > 0 && !inBlackRoom && (
            <button
              type="button"
              onClick={() => {
                setAudioUnlocked(true);
                setMusicMuted((m) => !m);
              }}
              aria-label={
                musicMuted
                  ? 'Activar música de fondo'
                  : 'Silenciar música de fondo'
              }
              className="min-h-[40px] px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-medium text-[#EAE2D3] flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              {musicMuted ? (
                <VolumeX className="w-4 h-4 text-[#9C9284]" />
              ) : (
                <Volume2 className="w-4 h-4 text-[#D9B97E]" />
              )}
              <span className="hidden md:inline truncate max-w-[140px]">
                {musicMuted
                  ? 'Silencio'
                  : currentTrack?.title || 'Música'}
              </span>
            </button>
          )}

          {!guestMode ? (
            <>
              {adminToken && (
                <button
                  type="button"
                  onClick={() => switchToGuestView()}
                  className="min-h-[40px] px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-medium text-[#EAE2D3] flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <QrCode className="w-4 h-4 text-[#D9B97E]" />
                  <span className="hidden sm:inline">Vista Invitado</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setAdminOpen(true)}
                className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-[#D9B97E] hover:bg-[#E4C792] text-[#14110E] text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>{adminToken ? 'Admin' : 'Ingresar como Admin'}</span>
              </button>
            </>
          ) : (
            !autostart && (
              <span className="text-xs text-[#9C9284] whitespace-nowrap px-2">
                Solo Lectura
              </span>
            )
          )}
        </div>
      </header>

      {/* Mobile Virtual Thumbstick */}
      {showJoystick &&
        !showGuestWelcome &&
        !adminOpen &&
        !activeLightboxShelf &&
        !commentsOpen && (
          <div className="fixed bottom-20 sm:bottom-6 left-4 z-20">
            <MobileJoystick
              onMove={(vx, vy) => {
                setAudioUnlocked(true);
                viewportRef.current?.setJoystickVector(vx, vy);
              }}
            />
          </div>
        )}

      {/* Bottom Dock & Spatial Actions */}
      {!showGuestWelcome &&
        !adminOpen &&
        !activeLightboxShelf &&
        !commentsOpen && (
          <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center gap-2 max-w-[94vw]">
            {inBlackRoom ? (
              <div className="flex items-center gap-2 bg-[#14110E]/95 border border-[#D9B97E]/45 rounded-2xl p-2 shadow-2xl">
                <button
                  type="button"
                  onClick={() => setCinemaPlaying((p) => !p)}
                  className="min-h-[46px] px-5 py-2.5 rounded-xl bg-[#D9B97E] hover:bg-[#E4C792] text-[#14110E] font-semibold text-sm flex items-center gap-2 whitespace-nowrap cursor-pointer"
                >
                  {cinemaPlaying ? (
                    <>
                      <Pause className="w-4 h-4" />
                      <span>Pausar</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-4 h-4" />
                      <span>Reproducir</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCinemaPlaying(false);
                    viewportRef.current?.teleportTo(0, -19.5, 0);
                  }}
                  className="min-h-[44px] px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-[#F5EFE6] whitespace-nowrap cursor-pointer"
                >
                  Salir a Galería
                </button>
              </div>
            ) : (
              nearbyShelf && (
                <button
                  type="button"
                  onClick={() => setActiveLightboxShelf(nearbyShelf)}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-[#191612]/95 border border-[#D9B97E]/45 text-xs sm:text-sm font-medium text-[#F7F3EB] flex items-center gap-2 shadow-xl hover:bg-[#241F1A] cursor-pointer whitespace-nowrap"
                >
                  <Eye className="w-4 h-4 text-[#D9B97E]" />
                  <span>
                    Ver {nearbyShelf.label}:{' '}
                    {nearbyShelf.mediaUrl ? nearbyShelf.title : 'Disponible'}
                  </span>
                </button>
              )
            )}

            <button
              type="button"
              onClick={() => setHudCollapsed((c) => !c)}
              aria-label={hudCollapsed ? 'Mostrar controles' : 'Ocultar controles'}
              className="min-h-[32px] px-3 py-1 rounded-t-xl bg-[#161310]/90 border border-b-0 border-white/10 text-[11px] text-[#B8AE9F] hover:text-white flex items-center gap-1 cursor-pointer"
            >
              {hudCollapsed ? (
                <>
                  <ChevronUp className="w-3.5 h-3.5" />
                  <span>Controles</span>
                </>
              ) : (
                <>
                  <ChevronDown className="w-3.5 h-3.5" />
                  <span>Ocultar</span>
                </>
              )}
            </button>

            {!hudCollapsed && (
              <div className="bg-[#161310]/92 border border-white/12 rounded-2xl px-3 py-2 flex items-center gap-2 overflow-x-auto max-w-full shadow-xl">
                <button
                  type="button"
                  onClick={() => {
                    setAudioUnlocked(true);
                    viewportRef.current?.teleportTo(0.45, 11.8, 0.04);
                  }}
                  className="min-h-[40px] px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-medium text-[#EAE2D3] whitespace-nowrap cursor-pointer"
                >
                  Inicio Galería
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAudioUnlocked(true);
                    viewportRef.current?.teleportTo(0, -27.2, 0);
                  }}
                  className="min-h-[40px] px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-medium text-[#EAE2D3] flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Film className="w-3.5 h-3.5 text-[#D9B97E]" />
                  <span>Ir a Sala Negra</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAudioUnlocked(true);
                    setFocusedComment(null);
                    setCommentsOpen(true);
                  }}
                  className="min-h-[40px] px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-medium text-[#EAE2D3] flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <MessageSquare className="w-3.5 h-3.5 text-[#D9B97E]" />
                  <span>Comentarios ({authorizedMuseum.comments.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setForceJoystick((v) => !v)}
                  className="hidden lg:flex min-h-[40px] px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-medium text-[#EAE2D3] items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Gamepad2 className="w-3.5 h-3.5 text-[#D9B97E]" />
                  <span>{showJoystick ? 'Ocultar Joystick' : 'Joystick'}</span>
                </button>
                <span className="hidden md:inline text-[11px] text-[#9C9284] px-2 whitespace-nowrap">
                  WASD o arrastra · Toca una obra
                </span>
              </div>
            )}
          </div>
        )}

      {/* Guest Welcome Menu with Admin entry option on root view (Strictly NO device details displayed) */}
      {showGuestWelcome && (
        <GuestWelcomeModal
          museumName={authorizedMuseum.museumName}
          accessKey={guestAccessKey}
          isRootEntry={!guestMode}
          showAdminOption={!guestMode}
          onAdminClick={() => setAdminOpen(true)}
          onRegistered={(visitor) => {
            setGuestVisitor(visitor);
            setAudioUnlocked(true);
          }}
        />
      )}

      {/* Artwork / Video Inspection Lightbox with Optional Shelf Comments */}
      {activeLightboxShelf && (
        <ExhibitLightbox
          shelf={activeLightboxShelf}
          comments={authorizedMuseum.comments}
          defaultAuthorName={guestVisitor?.name || ''}
          onAddComment={(payload) => handleAddComment(payload)}
          onClose={() => setActiveLightboxShelf(null)}
        />
      )}

      {/* Spatial & General Comments Drawer */}
      {commentsOpen && (
        <CommentsDrawer
          comments={authorizedMuseum.comments}
          shelves={authorizedMuseum.shelves}
          defaultAuthorName={guestVisitor?.name || ''}
          focusedComment={focusedComment}
          currentPose={
            viewportRef.current?.getPlayerPose() || { x: 0.45, z: 11.8, yaw: 0 }
          }
          onAddComment={(payload) => handleAddComment(payload)}
          onTeleportToComment={(x, z) => {
            viewportRef.current?.teleportTo(x, z);
          }}
          onClose={() => {
            setCommentsOpen(false);
            setFocusedComment(null);
          }}
        />
      )}

      {/* Admin Panel (Only available in Main/Admin view) */}
      {!guestMode && adminOpen && (
        <AdminDashboard
          shelves={authorizedMuseum.shelves}
          cinema={authorizedMuseum.cinema}
          music={authorizedMuseum.music}
          comments={authorizedMuseum.comments}
          adminToken={adminToken}
          onAuthenticated={(token) => setAdminToken(token)}
          onLogout={() => {
            setAdminToken(null);
            setAdminOpen(false);
          }}
          onMuseumUpdated={fetchMuseum}
          onOpenGuestPreview={(guestUrl) => switchToGuestView(guestUrl)}
          onClose={() => setAdminOpen(false)}
        />
      )}

      {/* Return button if Admin entered Guest Preview */}
      {guestMode &&
        adminToken &&
        !showGuestWelcome &&
        !adminOpen &&
        window.location.pathname !== '/invitado' && (
          <button
            type="button"
            onClick={switchToAdminMainView}
            className="fixed bottom-4 right-4 z-30 min-h-[38px] px-3 py-1.5 rounded-xl bg-[#1A1713]/95 border border-[#D9B97E]/30 text-xs text-[#D9B97E] hover:bg-[#241F1A] cursor-pointer"
          >
            Volver a Admin
          </button>
        )}
    </div>
  );
}
