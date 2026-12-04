import { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Check,
  Clock,
  Cloud,
  Copy,
  Download,
  ExternalLink,
  Film,
  History,
  Image as ImageIcon,
  Lock,
  MapPin,
  MessageSquare,
  Music,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  ADMIN_ALLOWED_EMAIL,
  isAuthorizedCloudAdmin,
  onAdminAuthStateChanged,
  signInAdminWithGoogle,
  signOutAdminGoogle,
  subscribeAdminCloudHistory,
} from '../lib/firebaseHistory';
import {
  appendMediaAccessParam,
  isVisitorRecentlyOnline,
  mergeVisitorHistory,
} from '../lib/museumLogic';
import {
  deleteLocalComment,
  fetchWithTimeout,
  generateClientQrBundle,
  getLocalComments,
  getLocalVisitors,
  isJsonContent,
  isOfflineAdminToken,
  loginAdminWithFallback,
  updateLocalPasscode,
  verifyOfflineOrServerAuthStatus,
} from '../lib/offlineBridge';
import type {
  AdminAuthStatus,
  CinemaConfig,
  MuseumComment,
  MusicTrack,
  ShelfExhibit,
  VisitorRecord,
} from '../lib/museumTypes';

type AdminTab = 'shelves' | 'cinema' | 'music' | 'guests' | 'comments';

interface AdminDashboardProps {
  shelves: ShelfExhibit[];
  cinema: CinemaConfig;
  music: MusicTrack[];
  comments: MuseumComment[];
  adminToken: string | null;
  onAuthenticated: (token: string) => void;
  onLogout: () => void;
  onMuseumUpdated: () => Promise<void>;
  onOpenGuestPreview: (guestUrl: string) => void;
  onClose: () => void;
}

function isVideoFile(file: File): boolean {
  if (file.type && file.type.toLowerCase().startsWith('video/')) return true;
  return /\.(mp4|webm|mov|m4v|mkv|ogv|3gp|mpeg|mpg)$/i.test(file.name);
}

function uploadFormWithProgress(
  url: string,
  form: FormData,
  adminToken: string,
  onProgress?: (pct: number) => void,
): Promise<{ status: number; data: Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    xhr.setRequestHeader('Authorization', `Bearer ${adminToken}`);
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && onProgress) {
        onProgress(Math.min(99, Math.round((ev.loaded / ev.total) * 100)));
      }
    };
    xhr.onload = () => {
      const contentType = (xhr.getResponseHeader('content-type') || '').toLowerCase();
      if (contentType && !contentType.includes('application/json')) {
        resolve({
          status: xhr.status === 200 ? 503 : xhr.status,
          data: {
            error:
              'El servidor de carga no está disponible en modo estático. Los archivos en /public/multimedia/ siguen funcionando en HTTPS.',
          },
        });
        return;
      }
      let parsed: Record<string, unknown> = {};
      try {
        parsed = xhr.responseText ? (JSON.parse(xhr.responseText) as Record<string, unknown>) : {};
      } catch {
        parsed = {
          error: `Respuesta inesperada del servidor (HTTP ${xhr.status}).`,
        };
      }
      resolve({ status: xhr.status, data: parsed });
    };
    xhr.onerror = () => reject(new Error('Error de red al subir el archivo.'));
    xhr.onabort = () => reject(new Error('La carga fue cancelada.'));
    xhr.send(form);
  });
}

export function AdminDashboard({
  shelves,
  cinema,
  music,
  comments,
  adminToken,
  onAuthenticated,
  onLogout,
  onMuseumUpdated,
  onOpenGuestPreview,
  onClose,
}: AdminDashboardProps) {
  const [authStatus, setAuthStatus] = useState<AdminAuthStatus | null>(null);
  const [passcodeInput, setPasscodeInput] = useState('');
  const [authError, setAuthError] = useState('');
  const [authLoading, setAuthLoading] = useState(false);

  const [activeTab, setActiveTab] = useState<AdminTab>('shelves');

  // Shelf editor state
  const [selectedSlot, setSelectedSlot] = useState(0);
  const [shelfTitle, setShelfTitle] = useState('');
  const [shelfAuthor, setShelfAuthor] = useState('');
  const [shelfYear, setShelfYear] = useState('');
  const [shelfDesc, setShelfDesc] = useState('');
  const [shelfFile, setShelfFile] = useState<File | null>(null);
  const [shelfSaving, setShelfSaving] = useState(false);
  const [shelfProgress, setShelfProgress] = useState<number | null>(null);
  const [shelfFeedback, setShelfFeedback] = useState('');

  // Cinema editor state
  const [cinemaTitle, setCinemaTitle] = useState(cinema.title);
  const [cinemaDesc, setCinemaDesc] = useState(cinema.description);
  const [cinemaFile, setCinemaFile] = useState<File | null>(null);
  const [cinemaSaving, setCinemaSaving] = useState(false);
  const [cinemaProgress, setCinemaProgress] = useState<number | null>(null);
  const [cinemaFeedback, setCinemaFeedback] = useState('');

  // Music uploader state
  const [trackTitle, setTrackTitle] = useState('');
  const [trackArtist, setTrackArtist] = useState('');
  const [trackFile, setTrackFile] = useState<File | null>(null);
  const [musicSaving, setMusicSaving] = useState(false);
  const [musicProgress, setMusicProgress] = useState<number | null>(null);
  const [musicFeedback, setMusicFeedback] = useState('');

  // QR, Visitors & Comments state
  const [qrInfo, setQrInfo] = useState<{ guestUrl: string; qrDataUrl: string } | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [visitors, setVisitors] = useState<VisitorRecord[]>([]);
  const [cloudVisitors, setCloudVisitors] = useState<VisitorRecord[]>([]);
  const [cloudUser, setCloudUser] = useState<User | null>(null);
  const [cloudError, setCloudError] = useState('');
  const [cloudConnecting, setCloudConnecting] = useState(false);
  const [historySearch, setHistorySearch] = useState('');
  const [historySort, setHistorySort] = useState<'lastSeen' | 'entered'>('lastSeen');
  const [adminComments, setAdminComments] = useState<MuseumComment[]>(comments);
  const [loadingVisitors, setLoadingVisitors] = useState(false);

  // Security passcode change state
  const [newPasscode, setNewPasscode] = useState('');
  const [passcodeMessage, setPasscodeMessage] = useState('');

  const selectedShelf = shelves[selectedSlot] || shelves[0];

  const shelfPreviewUrl = useMemo(
    () => (shelfFile ? URL.createObjectURL(shelfFile) : null),
    [shelfFile],
  );
  useEffect(() => {
    return () => {
      if (shelfPreviewUrl) URL.revokeObjectURL(shelfPreviewUrl);
    };
  }, [shelfPreviewUrl]);

  const cinemaPreviewUrl = useMemo(
    () => (cinemaFile ? URL.createObjectURL(cinemaFile) : null),
    [cinemaFile],
  );
  useEffect(() => {
    return () => {
      if (cinemaPreviewUrl) URL.revokeObjectURL(cinemaPreviewUrl);
    };
  }, [cinemaPreviewUrl]);

  useEffect(() => {
    setShelfFile(null);
    setShelfFeedback('');
  }, [selectedSlot]);

  useEffect(() => {
    if (!selectedShelf) return;
    setShelfTitle(selectedShelf.title);
    setShelfAuthor(selectedShelf.author);
    setShelfYear(selectedShelf.year);
    setShelfDesc(selectedShelf.description);
  }, [selectedShelf]);

  useEffect(() => {
    setCinemaTitle(cinema.title);
    setCinemaDesc(cinema.description);
  }, [cinema]);

  const fetchAuthStatus = useCallback(async () => {
    const data = await verifyOfflineOrServerAuthStatus();
    setAuthStatus(data);
  }, []);

  useEffect(() => {
    fetchAuthStatus();
  }, [fetchAuthStatus]);

  useEffect(() => {
    setAdminComments(comments);
  }, [comments]);

  const offlineMode = isOfflineAdminToken(adminToken);

  const fetchQrAndVisitors = useCallback(async () => {
    if (!adminToken) return;
    setLoadingVisitors(true);
    try {
      if (isOfflineAdminToken(adminToken)) {
        const localQr = await generateClientQrBundle();
        setQrInfo({ guestUrl: localQr.guestUrl, qrDataUrl: localQr.qrDataUrl });
        setVisitors(getLocalVisitors());
        setAdminComments(getLocalComments(true));
        return;
      }

      const headers = { Authorization: `Bearer ${adminToken}` };
      const [qrRes, visRes, comRes] = await Promise.all([
        fetchWithTimeout('/api/admin/qr', { headers }, 3500),
        fetchWithTimeout('/api/admin/visitors', { headers }, 3500),
        fetchWithTimeout('/api/admin/comments', { headers }, 3500),
      ]);
      if (qrRes.status === 401 || visRes.status === 401 || comRes.status === 401) {
        onLogout();
        return;
      }

      if (qrRes.ok && isJsonContent(qrRes)) {
        setQrInfo(await qrRes.json());
      } else {
        const localQr = await generateClientQrBundle();
        setQrInfo({ guestUrl: localQr.guestUrl, qrDataUrl: localQr.qrDataUrl });
      }

      if (visRes.ok && isJsonContent(visRes)) {
        const vData = await visRes.json();
        const serverVisitors = (vData.visitors || []) as VisitorRecord[];
        const localVisitors = getLocalVisitors();
        const merged = [...serverVisitors];
        for (const lv of localVisitors) {
          if (!merged.some((sv) => sv.name === lv.name && sv.enteredAt === lv.enteredAt)) {
            merged.push(lv);
          }
        }
        setVisitors(merged);
      } else {
        setVisitors(getLocalVisitors());
      }

      if (comRes.ok && isJsonContent(comRes)) {
        const cData = await comRes.json();
        setAdminComments(cData.comments || []);
      } else {
        setAdminComments(getLocalComments(true));
      }
    } catch {
      const localQr = await generateClientQrBundle();
      setQrInfo({ guestUrl: localQr.guestUrl, qrDataUrl: localQr.qrDataUrl });
      setVisitors(getLocalVisitors());
      setAdminComments(getLocalComments(true));
    } finally {
      setLoadingVisitors(false);
    }
  }, [adminToken, onLogout]);

  useEffect(() => {
    if (adminToken) {
      fetchQrAndVisitors();
    }
  }, [adminToken, activeTab, fetchQrAndVisitors]);

  useEffect(() => {
    const unsub = onAdminAuthStateChanged((user) => {
      setCloudUser(user);
      if (user && !isAuthorizedCloudAdmin(user)) {
        setCloudError(
          `Iniciaste sesión como ${user.email || 'otra cuenta'}, pero solo ${ADMIN_ALLOWED_EMAIL} tiene acceso al historial en la nube.`,
        );
      } else {
        setCloudError('');
      }
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!adminToken || !isAuthorizedCloudAdmin(cloudUser)) {
      setCloudVisitors([]);
      return;
    }
    const unsub = subscribeAdminCloudHistory(
      (records) => {
        setCloudVisitors(records);
        setCloudError('');
      },
      (err) => {
        setCloudError(
          err.message.includes('permission')
            ? `Permiso denegado en Firestore para esta cuenta. Usa ${ADMIN_ALLOWED_EMAIL}.`
            : 'No se pudo sincronizar el historial de Firestore.',
        );
      },
    );
    return () => unsub();
  }, [adminToken, cloudUser]);

  const mergedVisitors = useMemo(() => {
    const merged = mergeVisitorHistory(cloudVisitors, visitors, getLocalVisitors());
    const q = historySearch.trim().toLowerCase();
    const filtered = q
      ? merged.filter(
          (v) =>
            v.name.toLowerCase().includes(q) ||
            v.deviceName.toLowerCase().includes(q) ||
            v.os.toLowerCase().includes(q),
        )
      : merged;
    if (historySort === 'entered') {
      return [...filtered].sort(
        (a, b) =>
          (Date.parse(b.enteredAt) || 0) - (Date.parse(a.enteredAt) || 0),
      );
    }
    return filtered;
  }, [cloudVisitors, visitors, historySearch, historySort]);

  const handleConnectGoogleCloud = async () => {
    setCloudConnecting(true);
    setCloudError('');
    try {
      await signInAdminWithGoogle();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('unauthorized-domain')) {
        setCloudError(
          `Agrega "${window.location.hostname}" en Firebase Console > Authentication > Settings > Authorized domains para iniciar sesión desde este dominio.`,
        );
      } else if (!msg.includes('popup-closed-by-user')) {
        setCloudError('No se pudo conectar la cuenta de Google para el historial.');
      }
    } finally {
      setCloudConnecting(false);
    }
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = passcodeInput.trim();
    if (!code) {
      setAuthError('Ingresa la clave de acceso.');
      return;
    }
    setAuthError('');
    setAuthLoading(true);
    try {
      const result = await loginAdminWithFallback(
        code,
        Boolean(authStatus?.needsFirstRunSetup),
      );
      if (!result.ok) {
        setAuthError(result.error);
        return;
      }
      setPasscodeInput('');
      onAuthenticated(result.token);
      await fetchAuthStatus();
    } catch {
      setAuthError('Error al verificar la clave.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSaveShelf = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminToken || !selectedShelf) return;
    if (isOfflineAdminToken(adminToken)) {
      setShelfFeedback(
        'En modo estático sin servidor no se pueden subir archivos nuevos, pero toda la colección de /multimedia/ permanece visible.',
      );
      return;
    }
    setShelfSaving(true);
    setShelfProgress(shelfFile ? 0 : null);
    setShelfFeedback('');
    try {
      const form = new FormData();
      form.append('title', shelfTitle.trim() || selectedShelf.label);
      form.append('author', shelfAuthor.trim());
      form.append('year', shelfYear.trim());
      form.append('description', shelfDesc.trim());
      if (shelfFile) {
        form.append('file', shelfFile);
      }

      const { status, data } = await uploadFormWithProgress(
        `/api/admin/shelves/${selectedShelf.slotIndex}`,
        form,
        adminToken,
        shelfFile ? setShelfProgress : undefined,
      );
      if (status === 401) {
        onLogout();
        return;
      }
      if (status < 200 || status >= 300) {
        setShelfFeedback(
          (typeof data.error === 'string' && data.error) ||
            `No se pudo guardar el estante (HTTP ${status}).`,
        );
      } else {
        setShelfFile(null);
        setShelfFeedback('Guardado en el museo permanentemente.');
        await onMuseumUpdated();
      }
    } catch (err) {
      setShelfFeedback(err instanceof Error ? err.message : 'Error al subir el archivo.');
    } finally {
      setShelfSaving(false);
      setShelfProgress(null);
    }
  };

  const handleClearShelf = async () => {
    if (!adminToken || !selectedShelf) return;
    if (isOfflineAdminToken(adminToken)) {
      setShelfFeedback('Requiere servidor activo para modificar estantes permanentes.');
      return;
    }
    setShelfSaving(true);
    setShelfFeedback('');
    try {
      const res = await fetchWithTimeout(`/api/admin/shelves/${selectedShelf.slotIndex}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (res.status === 401) {
        onLogout();
        return;
      }
      if (res.ok && isJsonContent(res)) {
        setShelfFile(null);
        setShelfFeedback('Estante liberado correctamente.');
        await onMuseumUpdated();
      }
    } finally {
      setShelfSaving(false);
    }
  };

  const handleSaveCinema = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminToken) return;
    if (isOfflineAdminToken(adminToken)) {
      setCinemaFeedback(
        'En modo estático sin servidor no se pueden subir videos nuevos; el video actual de /multimedia/ sigue activo.',
      );
      return;
    }
    setCinemaSaving(true);
    setCinemaProgress(cinemaFile ? 0 : null);
    setCinemaFeedback('');
    try {
      const form = new FormData();
      form.append('title', cinemaTitle.trim() || 'Sala Negra — Proyección Principal');
      form.append('description', cinemaDesc.trim());
      if (cinemaFile) {
        form.append('file', cinemaFile);
      }
      const { status, data } = await uploadFormWithProgress(
        '/api/admin/cinema',
        form,
        adminToken,
        cinemaFile ? setCinemaProgress : undefined,
      );
      if (status === 401) {
        onLogout();
        return;
      }
      if (status < 200 || status >= 300) {
        setCinemaFeedback(
          (typeof data.error === 'string' && data.error) ||
            `No se pudo actualizar la Sala Negra (HTTP ${status}).`,
        );
      } else {
        setCinemaFile(null);
        setCinemaFeedback('Video de Sala Negra guardado permanentemente.');
        await onMuseumUpdated();
      }
    } catch (err) {
      setCinemaFeedback(err instanceof Error ? err.message : 'Error al subir el video.');
    } finally {
      setCinemaSaving(false);
      setCinemaProgress(null);
    }
  };

  const handleClearCinema = async () => {
    if (!adminToken) return;
    if (isOfflineAdminToken(adminToken)) {
      setCinemaFeedback('Requiere servidor activo para modificar la Sala Negra.');
      return;
    }
    setCinemaSaving(true);
    try {
      const res = await fetchWithTimeout('/api/admin/cinema', {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (res.ok && isJsonContent(res)) {
        setCinemaFile(null);
        setCinemaFeedback('Video de Sala Negra eliminado.');
        await onMuseumUpdated();
      }
    } finally {
      setCinemaSaving(false);
    }
  };

  const handleUploadTrack = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminToken || !trackFile) {
      setMusicFeedback('Selecciona una canción de tu dispositivo primero.');
      return;
    }
    if (isOfflineAdminToken(adminToken)) {
      setMusicFeedback(
        'En modo estático sin servidor no se pueden subir pistas nuevas; la música de /multimedia/ sigue sonando en bucle.',
      );
      return;
    }
    setMusicSaving(true);
    setMusicProgress(0);
    setMusicFeedback('');
    try {
      const form = new FormData();
      form.append('file', trackFile);
      if (trackTitle.trim()) form.append('title', trackTitle.trim());
      if (trackArtist.trim()) form.append('artist', trackArtist.trim());

      const { status, data } = await uploadFormWithProgress(
        '/api/admin/music',
        form,
        adminToken,
        setMusicProgress,
      );
      if (status === 401) {
        onLogout();
        return;
      }
      if (status < 200 || status >= 300) {
        setMusicFeedback(
          (typeof data.error === 'string' && data.error) ||
            `Error al agregar la canción (HTTP ${status}).`,
        );
      } else {
        setTrackTitle('');
        setTrackArtist('');
        setTrackFile(null);
        setMusicFeedback('Canción agregada al recorrido en bucle.');
        await onMuseumUpdated();
      }
    } catch (err) {
      setMusicFeedback(err instanceof Error ? err.message : 'Error de red al subir la canción.');
    } finally {
      setMusicSaving(false);
      setMusicProgress(null);
    }
  };

  const handleDeleteTrack = async (id: string) => {
    if (!adminToken || isOfflineAdminToken(adminToken)) return;
    const res = await fetchWithTimeout(`/api/admin/music/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    if (res.ok && isJsonContent(res)) {
      await onMuseumUpdated();
    }
  };

  const handleCopyInviteLink = async () => {
    if (!qrInfo) return;
    try {
      await navigator.clipboard.writeText(qrInfo.guestUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // Fallback ignored
    }
  };

  const handleDeleteComment = async (id: string) => {
    if (!adminToken) return;
    if (isOfflineAdminToken(adminToken)) {
      const next = deleteLocalComment(id);
      setAdminComments(next);
      await onMuseumUpdated();
      return;
    }
    try {
      const res = await fetchWithTimeout(`/api/admin/comments/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (res.status === 401) {
        onLogout();
        return;
      }
      if (res.ok && isJsonContent(res)) {
        const data = await res.json();
        setAdminComments(data.comments || []);
        await onMuseumUpdated();
      }
    } catch {
      const next = deleteLocalComment(id);
      setAdminComments(next);
      await onMuseumUpdated();
    }
  };

  const handleChangePasscode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminToken) return;
    const clean = newPasscode.trim();
    if (clean.length < 4) {
      setPasscodeMessage('La nueva clave debe tener al menos 4 caracteres.');
      return;
    }
    if (isOfflineAdminToken(adminToken)) {
      updateLocalPasscode(clean);
      setNewPasscode('');
      setPasscodeMessage('Clave local actualizada correctamente.');
      return;
    }
    try {
      const res = await fetchWithTimeout('/api/admin/change-passcode', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ newPasscode: clean }),
      });
      if (isJsonContent(res)) {
        const data = await res.json();
        if (!res.ok) {
          setPasscodeMessage(data.error || 'No se pudo actualizar.');
        } else {
          setNewPasscode('');
          setPasscodeMessage('Clave actualizada correctamente.');
        }
        return;
      }
      updateLocalPasscode(clean);
      setNewPasscode('');
      setPasscodeMessage('Clave local actualizada correctamente.');
    } catch {
      updateLocalPasscode(clean);
      setNewPasscode('');
      setPasscodeMessage('Clave local actualizada correctamente.');
    }
  };

  // --- Unauthenticated Gate ---
  if (!adminToken) {
    const isSetup = Boolean(authStatus?.needsFirstRunSetup);
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="admin-login-title"
        className="fixed inset-0 z-50 flex items-center justify-center bg-[#0D0B09]/92 p-4"
      >
        <div className="w-full max-w-sm bg-[#1A1713] border border-[#D9B97E]/30 rounded-2xl p-6 shadow-2xl">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2.5 text-[#D9B97E]">
              <Lock className="w-5 h-5" />
              <span className="text-xs font-mono uppercase tracking-wider">
                Acceso Privado
              </span>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar acceso admin"
              className="min-w-[40px] min-h-[40px] rounded-xl bg-white/5 hover:bg-white/10 text-[#EAE2D3] flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <h2
            id="admin-login-title"
            className="font-serif text-2xl font-semibold text-[#F7F3EB]"
          >
            {isSetup ? 'Activar Clave de Admin' : 'Panel de Administración'}
          </h2>
          <p className="text-sm text-[#B8AE9F] mt-1.5 leading-relaxed">
            {isSetup
              ? 'Primera visita: define tu clave de acceso (por ejemplo 1234) para gestionar estantes, música, video e invitados.'
              : 'Ingresa tu clave para editar los estantes, música de fondo, video de la Sala Negra y ver quién ingresó.'}
          </p>

          <form onSubmit={handleAuthSubmit} className="mt-5 space-y-4">
            <div>
              <label
                htmlFor="admin-passcode-input"
                className="block text-sm font-medium text-[#EAE2D3] mb-1.5"
              >
                {isSetup ? 'Nueva clave (ej. 1234)' : 'Clave de administrador'}
              </label>
              <input
                id="admin-passcode-input"
                type="password"
                inputMode="numeric"
                value={passcodeInput}
                onChange={(e) => {
                  setPasscodeInput(e.target.value);
                  if (authError) setAuthError('');
                }}
                placeholder="••••"
                autoFocus
                className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-[#110F0D] border border-white/15 text-[#F7F3EB] text-lg tracking-widest focus:outline-none focus:border-[#D9B97E]"
              />
              {authError && (
                <p role="alert" className="text-xs text-rose-400 mt-1.5">
                  {authError}
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={authLoading}
              className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-[#D9B97E] hover:bg-[#E4C792] disabled:opacity-60 text-[#14110E] font-semibold text-sm transition-colors cursor-pointer"
            >
              {authLoading
                ? 'Verificando…'
                : isSetup
                  ? 'Guardar Clave y Entrar'
                  : 'Ingresar al Panel'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  // --- Authenticated Admin Panel ---
  const tabs: Array<{ id: AdminTab; label: string; icon: typeof ImageIcon }> = [
    { id: 'shelves', label: 'Estantes', icon: ImageIcon },
    { id: 'cinema', label: 'Sala Negra', icon: Film },
    { id: 'music', label: 'Música', icon: Music },
    { id: 'guests', label: `Historial (${mergedVisitors.length})`, icon: History },
    { id: 'comments', label: `Comentarios (${adminComments.length})`, icon: MessageSquare },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-panel-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B0908]/92 p-2 sm:p-5"
    >
      <div className="w-full max-w-5xl h-[92vh] bg-[#181512] border border-[#D9B97E]/25 rounded-2xl flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 px-4 sm:px-6 py-3.5 border-b border-white/10 shrink-0">
          <div className="min-w-0">
            <h2
              id="admin-panel-title"
              className="font-serif text-xl sm:text-2xl font-semibold text-[#F7F3EB] truncate"
            >
              Panel de Administración
            </h2>
            <p className="text-xs text-[#9C9284] truncate">
              {offlineMode
                ? 'Modo estático HTTPS: colección /multimedia/, QR, invitados y comentarios locales activos'
                : 'Gestión permanente de exhibiciones, audio, cine y acceso QR'}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onLogout}
              className="px-3 py-2 min-h-[40px] rounded-xl bg-white/5 hover:bg-white/10 text-xs font-medium text-[#CCC3B4] whitespace-nowrap cursor-pointer"
            >
              Bloquear
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar panel de administración"
              className="min-w-[44px] min-h-[44px] rounded-xl bg-[#D9B97E] hover:bg-[#E4C792] text-[#14110E] flex items-center justify-center cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="px-4 sm:px-6 py-2.5 border-b border-white/10 flex items-center gap-2 overflow-x-auto shrink-0 bg-[#14110E]">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs sm:text-sm font-medium flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#D9B97E] text-[#14110E]'
                    : 'bg-white/5 text-[#CCC3B4] hover:bg-white/10 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Tab Content */}
        <div className="flex-1 overflow-y-auto museum-scroll p-4 sm:p-6">
          {/* TAB 1: SHELVES */}
          {activeTab === 'shelves' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-5 space-y-2">
                <p className="text-xs uppercase tracking-wider text-[#9C9284] mb-2">
                  Selecciona un estante del museo (01–{String(shelves.length).padStart(2, '0')})
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-2 gap-2.5">
                  {shelves.map((shelf) => {
                    const isSelected = shelf.slotIndex === selectedSlot;
                    return (
                      <button
                        key={shelf.id}
                        type="button"
                        onClick={() => setSelectedSlot(shelf.slotIndex)}
                        className={`p-3 rounded-xl border text-left transition-colors cursor-pointer min-h-[72px] flex flex-col justify-between ${
                          isSelected
                            ? 'bg-[#262018] border-[#D9B97E]'
                            : 'bg-[#12100E] border-white/10 hover:border-white/25'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-[#D9B97E]">
                          <span>{shelf.label}</span>
                          <span className="text-[#9C9284]">
                            {shelf.mediaKind === 'photo'
                              ? 'Foto'
                              : shelf.mediaKind === 'video'
                                ? 'Video'
                                : 'Vacío'}
                          </span>
                        </div>
                        <p className="text-xs sm:text-sm font-medium text-[#F5EFE6] truncate mt-1">
                          {shelf.mediaUrl ? shelf.title : 'Disponible'}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {selectedShelf && (
                <form
                  onSubmit={handleSaveShelf}
                  className="lg:col-span-7 bg-[#12100E] border border-white/10 rounded-2xl p-4 sm:p-5 space-y-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-mono text-[#D9B97E]">
                        {selectedShelf.label.toUpperCase()}
                      </p>
                      <h3 className="font-serif text-xl font-semibold text-[#F7F3EB]">
                        Configurar Obra o Video
                      </h3>
                    </div>
                    {selectedShelf.mediaUrl && (
                      <button
                        type="button"
                        onClick={handleClearShelf}
                        disabled={shelfSaving}
                        className="min-h-[40px] px-3 py-1.5 rounded-xl bg-rose-950/60 hover:bg-rose-900/70 border border-rose-500/30 text-rose-200 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Quitar del Estante</span>
                      </button>
                    )}
                  </div>

                  {/* Preview */}
                  <div className="bg-[#0B0A08] rounded-xl border border-white/10 p-3 flex items-center gap-4">
                    <div className="w-28 h-20 rounded-lg bg-[#1A1713] overflow-hidden flex items-center justify-center shrink-0">
                      {shelfFile && shelfPreviewUrl ? (
                        isVideoFile(shelfFile) ? (
                          <video
                            src={shelfPreviewUrl}
                            muted
                            playsInline
                            preload="metadata"
                            className="w-full h-full object-cover bg-black"
                          />
                        ) : (
                          <img
                            src={shelfPreviewUrl}
                            alt="Vista previa"
                            className="w-full h-full object-cover"
                          />
                        )
                      ) : selectedShelf.mediaUrl && selectedShelf.mediaKind === 'photo' ? (
                        <img
                          src={appendMediaAccessParam(selectedShelf.mediaUrl, null, adminToken) || selectedShelf.mediaUrl}
                          alt={selectedShelf.title}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : selectedShelf.mediaUrl && selectedShelf.mediaKind === 'video' ? (
                        <video
                          src={appendMediaAccessParam(selectedShelf.mediaUrl, null, adminToken) || selectedShelf.mediaUrl}
                          muted
                          playsInline
                          preload="metadata"
                          className="w-full h-full object-cover bg-black"
                        />
                      ) : (
                        <ImageIcon className="w-6 h-6 text-[#6B6257]" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <label
                        htmlFor="shelf-file-input"
                        className="inline-flex items-center gap-2 min-h-[40px] px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-[#F7F3EB] cursor-pointer"
                      >
                        <Upload className="w-4 h-4 text-[#D9B97E]" />
                        <span>Subir Foto o Video desde tu equipo</span>
                      </label>
                      <input
                        id="shelf-file-input"
                        type="file"
                        accept="image/*,video/*,.heic,.heif,.mov,.mkv,.m4v"
                        onChange={(e) => {
                          const f = e.target.files?.[0] || null;
                          setShelfFile(f);
                          e.target.value = '';
                        }}
                        className="sr-only"
                      />
                      <p className="text-xs text-[#9C9284] mt-1.5 truncate">
                        {shelfFile
                          ? `Seleccionado: ${shelfFile.name}`
                          : selectedShelf.mediaUrl
                            ? 'Archivo guardado permanentemente en este estante'
                            : 'Ningún archivo asignado todavía'}
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="shelf-title"
                        className="block text-xs text-[#B8AE9F] mb-1"
                      >
                        Título de la obra
                      </label>
                      <input
                        id="shelf-title"
                        type="text"
                        value={shelfTitle}
                        onChange={(e) => setShelfTitle(e.target.value)}
                        className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#1A1713] border border-white/10 text-sm text-[#F7F3EB] focus:outline-none focus:border-[#D9B97E]"
                      />
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <div className="col-span-2">
                        <label
                          htmlFor="shelf-author"
                          className="block text-xs text-[#B8AE9F] mb-1"
                        >
                          Autor
                        </label>
                        <input
                          id="shelf-author"
                          type="text"
                          value={shelfAuthor}
                          onChange={(e) => setShelfAuthor(e.target.value)}
                          placeholder="Opcional"
                          className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#1A1713] border border-white/10 text-sm text-[#F7F3EB] focus:outline-none focus:border-[#D9B97E]"
                        />
                      </div>
                      <div className="col-span-1">
                        <label
                          htmlFor="shelf-year"
                          className="block text-xs text-[#B8AE9F] mb-1"
                        >
                          Año
                        </label>
                        <input
                          id="shelf-year"
                          type="text"
                          value={shelfYear}
                          onChange={(e) => setShelfYear(e.target.value)}
                          placeholder="2026"
                          className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#1A1713] border border-white/10 text-sm text-[#F7F3EB] focus:outline-none focus:border-[#D9B97E]"
                        />
                      </div>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="shelf-desc"
                      className="block text-xs text-[#B8AE9F] mb-1"
                    >
                      Nota curatorial
                    </label>
                    <textarea
                      id="shelf-desc"
                      rows={3}
                      value={shelfDesc}
                      onChange={(e) => setShelfDesc(e.target.value)}
                      placeholder="Describe la historia o contexto de esta fotografía o video…"
                      className="w-full px-3 py-2 rounded-xl bg-[#1A1713] border border-white/10 text-sm text-[#F7F3EB] focus:outline-none focus:border-[#D9B97E]"
                    />
                  </div>

                  {shelfFeedback && (
                    <p className="text-xs text-[#D9B97E]">{shelfFeedback}</p>
                  )}

                  <button
                    type="submit"
                    disabled={shelfSaving}
                    className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-[#D9B97E] hover:bg-[#E4C792] disabled:opacity-60 text-[#14110E] font-semibold text-sm transition-colors cursor-pointer"
                  >
                    {shelfSaving
                      ? shelfProgress !== null
                        ? `Subiendo archivo (${shelfProgress}%)…`
                        : 'Guardando en el museo…'
                      : 'Guardar en Estante'}
                  </button>
                </form>
              )}
            </div>
          )}

          {/* TAB 2: SALA NEGRA CINEMA */}
          {activeTab === 'cinema' && (
            <form
              onSubmit={handleSaveCinema}
              className="max-w-2xl mx-auto bg-[#12100E] border border-white/10 rounded-2xl p-5 space-y-4"
            >
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-mono text-[#D9B97E]">
                    HABITACIÓN ACÚSTICA AL FONDO DEL MUSEO
                  </p>
                  <h3 className="font-serif text-2xl font-semibold text-[#F7F3EB]">
                    Pantalla Grande — Sala Negra
                  </h3>
                </div>
                {cinema.videoUrl && (
                  <button
                    type="button"
                    onClick={handleClearCinema}
                    disabled={cinemaSaving}
                    className="min-h-[40px] px-3 py-1.5 rounded-xl bg-rose-950/60 hover:bg-rose-900/70 border border-rose-500/30 text-rose-200 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Quitar Video</span>
                  </button>
                )}
              </div>

              <p className="text-sm text-[#B8AE9F] leading-relaxed">
                Al entrar en la Sala Negra, la música de fondo del museo desaparece por completo y solo suena el video cuando el visitante presiona el botón «Reproducir».
              </p>

              <div className="bg-[#080706] rounded-xl border border-white/10 p-4 space-y-3">
                {cinemaPreviewUrl ? (
                  <video
                    src={cinemaPreviewUrl}
                    controls
                    playsInline
                    className="w-full max-h-60 rounded-lg bg-black"
                  />
                ) : cinema.videoUrl ? (
                  <video
                    src={appendMediaAccessParam(cinema.videoUrl, null, adminToken) || cinema.videoUrl}
                    controls
                    playsInline
                    className="w-full max-h-60 rounded-lg bg-black"
                  />
                ) : (
                  <div className="py-8 text-center text-xs text-[#9C9284]">
                    Aún no has subido un video personalizado. Sube un MP4/WebM desde tu equipo.
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-3">
                  <label
                    htmlFor="cinema-video-input"
                    className="inline-flex items-center gap-2 min-h-[42px] px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-[#F7F3EB] cursor-pointer"
                  >
                    <Upload className="w-4 h-4 text-[#D9B97E]" />
                    <span>Seleccionar Video (MP4 / WebM)</span>
                  </label>
                  <input
                    id="cinema-video-input"
                    type="file"
                    accept="video/*,.mov,.mkv,.m4v"
                    onChange={(e) => {
                      const f = e.target.files?.[0] || null;
                      setCinemaFile(f);
                      e.target.value = '';
                    }}
                    className="sr-only"
                  />
                  {cinemaFile && (
                    <span className="text-xs text-[#D9B97E] truncate">
                      Listo para subir: {cinemaFile.name}
                    </span>
                  )}
                </div>
              </div>

              <div>
                <label
                  htmlFor="cinema-title-input"
                  className="block text-xs text-[#B8AE9F] mb-1"
                >
                  Título de la proyección
                </label>
                <input
                  id="cinema-title-input"
                  type="text"
                  value={cinemaTitle}
                  onChange={(e) => setCinemaTitle(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#1A1713] border border-white/10 text-sm text-[#F7F3EB] focus:outline-none focus:border-[#D9B97E]"
                />
              </div>

              <div>
                <label
                  htmlFor="cinema-desc-input"
                  className="block text-xs text-[#B8AE9F] mb-1"
                >
                  Descripción
                </label>
                <textarea
                  id="cinema-desc-input"
                  rows={2}
                  value={cinemaDesc}
                  onChange={(e) => setCinemaDesc(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#1A1713] border border-white/10 text-sm text-[#F7F3EB] focus:outline-none focus:border-[#D9B97E]"
                />
              </div>

              {cinemaFeedback && (
                <p className="text-xs text-[#D9B97E]">{cinemaFeedback}</p>
              )}

              <button
                type="submit"
                disabled={cinemaSaving}
                className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-[#D9B97E] hover:bg-[#E4C792] disabled:opacity-60 text-[#14110E] font-semibold text-sm cursor-pointer"
              >
                {cinemaSaving
                  ? cinemaProgress !== null
                    ? `Subiendo video (${cinemaProgress}%)…`
                    : 'Subiendo y guardando…'
                  : 'Guardar en Sala Negra'}
              </button>
            </form>
          )}

          {/* TAB 3: BACKGROUND MUSIC */}
          {activeTab === 'music' && (
            <div className="max-w-3xl mx-auto space-y-6">
              <form
                onSubmit={handleUploadTrack}
                className="bg-[#12100E] border border-white/10 rounded-2xl p-5 space-y-4"
              >
                <div>
                  <h3 className="font-serif text-2xl font-semibold text-[#F7F3EB]">
                    Música Ambiental del Recorrido
                  </h3>
                  <p className="text-sm text-[#B8AE9F] mt-1">
                    Las canciones suenan en secuencia con volumen suave al 50% y se repiten automáticamente durante todo el recorrido, excepto dentro de la Sala Negra.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="track-title"
                      className="block text-xs text-[#B8AE9F] mb-1"
                    >
                      Título de la canción
                    </label>
                    <input
                      id="track-title"
                      type="text"
                      value={trackTitle}
                      onChange={(e) => setTrackTitle(e.target.value)}
                      placeholder="Nombre automático si lo dejas vacío"
                      className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#1A1713] border border-white/10 text-sm text-[#F7F3EB] focus:outline-none focus:border-[#D9B97E]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="track-artist"
                      className="block text-xs text-[#B8AE9F] mb-1"
                    >
                      Artista / Intérprete
                    </label>
                    <input
                      id="track-artist"
                      type="text"
                      value={trackArtist}
                      onChange={(e) => setTrackArtist(e.target.value)}
                      placeholder="Ej. Nils Frahm"
                      className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#1A1713] border border-white/10 text-sm text-[#F7F3EB] focus:outline-none focus:border-[#D9B97E]"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <div className="flex items-center gap-3 min-w-0">
                    <label
                      htmlFor="music-file-input"
                      className="inline-flex items-center gap-2 min-h-[42px] px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-[#F7F3EB] cursor-pointer shrink-0"
                    >
                      <Upload className="w-4 h-4 text-[#D9B97E]" />
                      <span>Elegir Audio (MP3 / WAV / M4A)</span>
                    </label>
                    <input
                      id="music-file-input"
                      type="file"
                      accept="audio/*"
                      onChange={(e) => {
                        const f = e.target.files?.[0] || null;
                        setTrackFile(f);
                        e.target.value = '';
                      }}
                      className="sr-only"
                    />
                    {trackFile && (
                      <span className="text-xs text-[#D9B97E] truncate">
                        {trackFile.name}
                      </span>
                    )}
                  </div>

                  <button
                    type="submit"
                    disabled={musicSaving}
                    className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#D9B97E] hover:bg-[#E4C792] disabled:opacity-60 text-[#14110E] font-semibold text-sm cursor-pointer shrink-0"
                  >
                    {musicSaving
                      ? musicProgress !== null
                        ? `Subiendo (${musicProgress}%)…`
                        : 'Subiendo…'
                      : 'Agregar Canción'}
                  </button>
                </div>

                {musicFeedback && (
                  <p className="text-xs text-[#D9B97E]">{musicFeedback}</p>
                )}
              </form>

              <div className="bg-[#12100E] border border-white/10 rounded-2xl p-5">
                <h4 className="text-sm font-semibold text-[#F5EFE6] mb-3">
                  Lista de Reproducción ({music.length})
                </h4>
                {music.length === 0 ? (
                  <p className="text-sm text-[#9C9284] py-4">
                    No hay canciones cargadas todavía. Agrega una arriba para musicalizar el museo.
                  </p>
                ) : (
                  <div className="divide-y divide-white/10">
                    {music.map((track, idx) => (
                      <div
                        key={track.id}
                        className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[#F5EFE6] truncate">
                            {String(idx + 1).padStart(2, '0')}. {track.title}
                          </p>
                          <p className="text-xs text-[#9C9284] truncate">
                            {track.artist}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <audio
                            src={appendMediaAccessParam(track.audioUrl, null, adminToken) || track.audioUrl}
                            controls
                            className="h-9 max-w-[220px]"
                          />
                          <button
                            type="button"
                            onClick={() => handleDeleteTrack(track.id)}
                            aria-label={`Eliminar canción ${track.title}`}
                            className="min-w-[40px] min-h-[40px] rounded-xl bg-rose-950/60 hover:bg-rose-900/70 text-rose-200 flex items-center justify-center cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 4: PERMANENT VISITOR HISTORY & GENERAL LINK */}
          {activeTab === 'guests' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-7 bg-[#12100E] border border-white/10 rounded-2xl p-5 flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <History className="w-5 h-5 text-[#D9B97E]" />
                    <h3 className="font-serif text-2xl font-semibold text-[#F7F3EB]">
                      Historial Permanente ({mergedVisitors.length})
                    </h3>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="px-2.5 py-1 rounded-lg bg-emerald-950/50 border border-emerald-500/30 text-[11px] font-medium text-emerald-300 flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>Protegido · Nunca se borra</span>
                    </span>
                    <button
                      type="button"
                      onClick={fetchQrAndVisitors}
                      aria-label="Actualizar historial de invitados"
                      className="min-h-[38px] px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-xs text-[#EAE2D3] flex items-center gap-1.5 cursor-pointer"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${loadingVisitors ? 'animate-spin' : ''}`}
                      />
                      <span>Actualizar</span>
                    </button>
                  </div>
                </div>

                {/* Cloud Firestore Sync Banner (allows seeing all phones & QR scans on https://juego-salome.vercel.app/) */}
                <div className="rounded-xl bg-[#1A1713] border border-[#D9B97E]/25 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
                  <div className="min-w-0 flex items-center gap-2">
                    <Cloud className="w-4 h-4 text-[#D9B97E] shrink-0" />
                    <div className="min-w-0">
                      {isAuthorizedCloudAdmin(cloudUser) ? (
                        <p className="text-xs text-[#EAE2D3] truncate">
                          Sincronizado en la nube ({cloudUser?.email}) · {cloudVisitors.length} en Firestore
                        </p>
                      ) : (
                        <p className="text-xs text-[#B8AE9F]">
                          Conecta tu cuenta Google (<span className="text-[#D9B97E]">{ADMIN_ALLOWED_EMAIL}</span>) para ver en vivo el historial guardado desde otros celulares en HTTPS.
                        </p>
                      )}
                    </div>
                  </div>
                  {isAuthorizedCloudAdmin(cloudUser) ? (
                    <button
                      type="button"
                      onClick={() => void signOutAdminGoogle()}
                      className="min-h-[34px] px-3 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-[11px] text-[#CCC3B4] cursor-pointer shrink-0"
                    >
                      Desconectar Google
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={cloudConnecting}
                      onClick={handleConnectGoogleCloud}
                      className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-[#D9B97E] hover:bg-[#E4C792] disabled:opacity-60 text-[#14110E] text-xs font-semibold cursor-pointer shrink-0"
                    >
                      {cloudConnecting ? 'Conectando…' : 'Conectar Nube Google'}
                    </button>
                  )}
                </div>

                {cloudError && (
                  <p role="alert" className="text-xs text-rose-300 bg-rose-950/40 border border-rose-500/30 rounded-lg px-3 py-2">
                    {cloudError}
                  </p>
                )}

                {/* Search & Sort Controls */}
                <div className="flex flex-col sm:flex-row gap-2">
                  <div className="relative flex-1">
                    <Search className="w-3.5 h-3.5 text-[#9C9284] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={historySearch}
                      onChange={(e) => setHistorySearch(e.target.value)}
                      placeholder="Buscar por nombre o dispositivo…"
                      aria-label="Buscar en el historial de invitados"
                      className="w-full min-h-[38px] pl-8 pr-3 py-1.5 rounded-xl bg-[#1A1713] border border-white/10 text-xs text-[#F7F3EB] placeholder:text-[#787065] focus:outline-none focus:border-[#D9B97E]"
                    />
                  </div>
                  <select
                    aria-label="Ordenar historial"
                    value={historySort}
                    onChange={(e) =>
                      setHistorySort(e.target.value === 'entered' ? 'entered' : 'lastSeen')
                    }
                    className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#1A1713] border border-white/10 text-xs text-[#EAE2D3] focus:outline-none focus:border-[#D9B97E]"
                  >
                    <option value="lastSeen">Ordenar: Última conexión</option>
                    <option value="entered">Ordenar: Primer ingreso</option>
                  </select>
                </div>

                {mergedVisitors.length === 0 ? (
                  <div className="flex-1 flex items-center justify-center py-12 text-center text-sm text-[#9C9284]">
                    Cuando alguien escanee el QR o ingrese a tu web y escriba su nombre, quedará guardado aquí de forma permanente con fecha, dispositivo y última conexión.
                  </div>
                ) : (
                  <div className="divide-y divide-white/10 overflow-y-auto museum-scroll max-h-[460px]">
                    {mergedVisitors.map((v) => {
                      const online = isVisitorRecentlyOnline(v.lastSeenAt || v.enteredAt);
                      const lastSeenDate = new Date(v.lastSeenAt || v.enteredAt);
                      const enteredDate = new Date(v.enteredAt);
                      return (
                        <div
                          key={v.id}
                          className="py-3 flex flex-col sm:flex-row sm:items-start justify-between gap-2.5"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="text-sm font-semibold text-[#F7F3EB] truncate">
                                {v.name}
                              </p>
                              {online && (
                                <span className="px-2 py-0.5 rounded-md bg-emerald-950/70 border border-emerald-500/40 text-[10px] font-medium text-emerald-300">
                                  En línea
                                </span>
                              )}
                              <span className="px-2 py-0.5 rounded-md bg-white/5 text-[10px] font-mono text-[#CCC3B4]">
                                {v.visitCount || 1}{' '}
                                {(v.visitCount || 1) === 1 ? 'ingreso' : 'ingresos'}
                              </span>
                            </div>
                            <p className="text-xs text-[#D9B97E] truncate">
                              {v.deviceName} · {v.category}
                            </p>
                            <p className="text-xs text-[#9C9284] truncate">
                              {v.os} · {v.browser} · {v.screen}
                            </p>
                            {v.gpuRenderer && (
                              <p className="text-[11px] text-[#787065] truncate">
                                Hardware GPU: {v.gpuRenderer}
                              </p>
                            )}
                            {v.source && (
                              <p className="text-[11px] text-[#787065] truncate">
                                Origen: {v.source}
                              </p>
                            )}
                          </div>
                          <div className="text-left sm:text-right shrink-0 space-y-1">
                            <div className="text-[11px] font-mono tabular-nums text-[#D9B97E] flex sm:justify-end items-center gap-1">
                              <Clock className="w-3 h-3" />
                              <span>
                                Última:{' '}
                                {lastSeenDate.toLocaleString('es-ES', {
                                  day: '2-digit',
                                  month: 'short',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                  second: '2-digit',
                                })}
                              </span>
                            </div>
                            <div className="text-[11px] font-mono tabular-nums text-[#9C9284]">
                              Registro:{' '}
                              {enteredDate.toLocaleString('es-ES', {
                                day: '2-digit',
                                month: 'short',
                                year: 'numeric',
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="lg:col-span-5 bg-[#12100E] border border-white/10 rounded-2xl p-5 space-y-4">
                <div>
                  <h3 className="font-serif text-2xl font-semibold text-[#F7F3EB]">
                    Página General del Museo
                  </h3>
                  <p className="text-xs text-[#B8AE9F] mt-1 leading-relaxed">
                    Cualquier invitado que entre desde tu enlace HTTPS o escaneando tu QR (<span className="text-[#D9B97E]">qr.codes/5VJoI8</span>) y escriba su nombre quedará guardado permanentemente con su última hora de conexión.
                  </p>
                </div>

                <div className="bg-[#F7F4EE] rounded-2xl p-4 flex items-center justify-center">
                  {qrInfo?.qrDataUrl ? (
                    <img
                      src={qrInfo.qrDataUrl}
                      alt="Código QR de la página general del museo"
                      className="w-48 h-48 object-contain"
                    />
                  ) : (
                    <div className="w-48 h-48 flex items-center justify-center text-xs text-stone-600">
                      Generando código QR…
                    </div>
                  )}
                </div>

                {qrInfo && (
                  <div className="space-y-2.5">
                    <div className="p-2.5 rounded-xl bg-[#1A1713] border border-white/10 text-xs font-mono text-[#CCC3B4] break-all">
                      {qrInfo.guestUrl}
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={handleCopyInviteLink}
                        className="min-h-[42px] px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-[#F7F3EB] flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        {copiedLink ? (
                          <Check className="w-4 h-4 text-[#D9B97E]" />
                        ) : (
                          <Copy className="w-4 h-4" />
                        )}
                        <span>{copiedLink ? 'Copiado' : 'Copiar Link'}</span>
                      </button>
                      <a
                        href={qrInfo.qrDataUrl}
                        download="museo-lumiere-web-qr.png"
                        className="min-h-[42px] px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-[#F7F3EB] flex items-center justify-center gap-1.5"
                      >
                        <Download className="w-4 h-4" />
                        <span>Descargar QR</span>
                      </a>
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenGuestPreview(qrInfo.guestUrl)}
                      className="w-full min-h-[42px] px-4 py-2 rounded-xl bg-[#D9B97E] hover:bg-[#E4C792] text-[#14110E] text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <ExternalLink className="w-4 h-4" />
                      <span>Probar Vista de Invitado</span>
                    </button>
                  </div>
                )}

                {!authStatus?.usingEnvPasscode && (
                  <form
                    onSubmit={handleChangePasscode}
                    className="pt-4 border-t border-white/10 space-y-2"
                  >
                    <label
                      htmlFor="change-passcode-input"
                      className="block text-xs font-medium text-[#B8AE9F]"
                    >
                      Cambiar clave de administrador
                    </label>
                    <div className="flex gap-2">
                      <input
                        id="change-passcode-input"
                        type="password"
                        value={newPasscode}
                        onChange={(e) => setNewPasscode(e.target.value)}
                        placeholder="Nueva clave"
                        className="flex-1 min-h-[40px] px-3 py-1.5 rounded-xl bg-[#1A1713] border border-white/10 text-sm text-[#F7F3EB]"
                      />
                      <button
                        type="submit"
                        className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-[#F7F3EB] cursor-pointer"
                      >
                        Actualizar
                      </button>
                    </div>
                    {passcodeMessage && (
                      <p className="text-xs text-[#D9B97E]">{passcodeMessage}</p>
                    )}
                  </form>
                )}
              </div>
            </div>
          )}

          {/* TAB 5: PERSISTENT COMMENTS MODERATION */}
          {activeTab === 'comments' && (
            <div className="max-w-4xl mx-auto bg-[#12100E] border border-white/10 rounded-2xl p-5 flex flex-col">
              <div className="flex items-center justify-between gap-3 mb-4">
                <div className="flex items-center gap-2">
                  <MessageSquare className="w-5 h-5 text-[#D9B97E]" />
                  <h3 className="font-serif text-2xl font-semibold text-[#F7F3EB]">
                    Comentarios Guardados ({adminComments.length})
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={fetchQrAndVisitors}
                  className="min-h-[40px] px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-xs text-[#EAE2D3] flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingVisitors ? 'animate-spin' : ''}`} />
                  <span>Actualizar</span>
                </button>
              </div>

              {adminComments.length === 0 ? (
                <div className="py-12 text-center text-sm text-[#9C9284]">
                  Aún no hay comentarios de invitados. Todos los mensajes dejados en la galería o en los estantes se guardarán aquí permanentemente.
                </div>
              ) : (
                <div className="divide-y divide-white/10">
                  {adminComments.map((c) => {
                    const shelf =
                      c.targetType === 'shelf' && typeof c.slotIndex === 'number'
                        ? shelves[c.slotIndex]
                        : null;
                    return (
                      <div
                        key={c.id}
                        className="py-3.5 flex items-start justify-between gap-4"
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-[#F7F3EB]">
                              {c.authorName}
                            </span>
                            {c.deviceName && (
                              <span className="text-[11px] font-mono text-[#D9B97E] bg-[#1D1914] px-2 py-0.5 rounded-md border border-[#D9B97E]/25">
                                {c.deviceName}
                              </span>
                            )}
                            <span className="text-[11px] font-mono text-[#787065]">
                              {new Date(c.createdAt).toLocaleString('es-ES', {
                                day: '2-digit',
                                month: 'short',
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          </div>
                          <p className="text-sm text-[#DDD6C8] leading-relaxed break-words">
                            {c.message}
                          </p>
                          <p className="text-xs text-[#9C9284] flex items-center gap-1.5">
                            <MapPin className="w-3.5 h-3.5 text-[#D9B97E]" />
                            {shelf
                              ? `${shelf.label}: ${shelf.title}`
                              : `Punto en sala (${c.x ?? 0}, ${c.z ?? 0})`}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteComment(c.id)}
                          aria-label={`Eliminar comentario de ${c.authorName}`}
                          className="min-w-[40px] min-h-[40px] rounded-xl bg-rose-950/60 hover:bg-rose-900/70 text-rose-200 flex items-center justify-center shrink-0 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
