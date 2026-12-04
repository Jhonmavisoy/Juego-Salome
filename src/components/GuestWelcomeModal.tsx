import { useState } from 'react';
import { Lock, UserCheck } from 'lucide-react';
import { collectExactDeviceHints } from '../lib/deviceDetect';
import {
  createCloudVisitEntry,
  detectEntrySourceLabel,
  getSavedGuestSession,
  refreshCloudVisitHeartbeat,
  saveGuestSession,
  type StoredGuestSession,
} from '../lib/firebaseHistory';
import { parseDeviceInfo } from '../lib/museumLogic';
import {
  fetchWithTimeout,
  isJsonContent,
  isServerlessHostDetected,
  registerVisitorLocally,
  updateLocalVisitorLastSeen,
} from '../lib/offlineBridge';
import type { VisitorRecord } from '../lib/museumTypes';

interface GuestWelcomeModalProps {
  museumName: string;
  accessKey: string;
  isRootEntry?: boolean;
  showAdminOption?: boolean;
  onAdminClick?: () => void;
  onRegistered: (visitor: VisitorRecord) => void;
}

export function GuestWelcomeModal({
  museumName,
  accessKey,
  isRootEntry = false,
  showAdminOption = false,
  onAdminClick,
  onRegistered,
}: GuestWelcomeModalProps) {
  const [savedSession] = useState<StoredGuestSession | null>(() =>
    getSavedGuestSession(),
  );
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleResumeSaved = async () => {
    if (!savedSession) return;
    setSubmitting(true);
    const source = detectEntrySourceLabel();
    try {
      updateLocalVisitorLastSeen(savedSession.visitId, false, source);
      void refreshCloudVisitHeartbeat(
        savedSession.visitId,
        savedSession.sessionToken,
        false,
        source,
      );
      if (!isServerlessHostDetected()) {
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
        };
        if (accessKey) headers['x-guest-access'] = accessKey;
        else headers['x-root-public-entry'] = '1';

        void fetchWithTimeout(
          '/api/visitors/heartbeat',
          {
            method: 'POST',
            headers,
            body: JSON.stringify({
              visitorId: savedSession.visitId,
              sessionToken: savedSession.sessionToken,
              isReconnect: false,
              source,
            }),
          },
          2500,
        ).catch(() => {});
      }
      onRegistered({
        id: savedSession.visitId,
        name: savedSession.name,
        deviceName: '',
        category: 'Móvil',
        os: '',
        browser: '',
        screen: '',
        enteredAt: savedSession.enteredAt,
        lastSeenAt: new Date().toISOString(),
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Por favor escribe tu nombre para iniciar el recorrido.');
      return;
    }
    setError('');
    setSubmitting(true);

    let clientHints = {};
    const source = detectEntrySourceLabel();
    try {
      // Collect hardware hints silently for Admin registry ONLY — never displayed on Guest UI
      clientHints = await collectExactDeviceHints();
      const parsedDevice = parseDeviceInfo(
        navigator.userAgent || '',
        navigator.maxTouchPoints || 0,
        window.screen?.width || window.innerWidth,
        window.screen?.height || window.innerHeight,
        clientHints,
      );

      // Persist permanently in Cloud Firestore (visit_history) so it works across all phones & Vercel HTTPS
      const cloudResult = await createCloudVisitEntry({
        name: trimmed,
        deviceInfo: parsedDevice,
        source,
      });

      const visitId =
        cloudResult?.visitId ||
        `vis_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
      const sessionToken =
        cloudResult?.sessionToken ||
        `tok_${Date.now()}_${Math.random().toString(36).slice(2, 16)}`;

      saveGuestSession({
        visitId,
        sessionToken,
        name: trimmed,
        enteredAt: new Date().toISOString(),
      });

      const localRecord = registerVisitorLocally(trimmed, clientHints, {
        id: visitId,
        source,
      });

      if (isServerlessHostDetected()) {
        onRegistered(localRecord);
        return;
      }

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (accessKey) {
        headers['x-guest-access'] = accessKey;
      } else {
        headers['x-root-public-entry'] = '1';
      }

      const res = await fetchWithTimeout(
        '/api/visitors',
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            name: trimmed,
            visitId,
            sessionToken,
            source,
            accessKey: accessKey || undefined,
            maxTouchPoints: navigator.maxTouchPoints || 0,
            screenWidth: window.screen?.width || window.innerWidth,
            screenHeight: window.screen?.height || window.innerHeight,
            clientHints,
          }),
        },
        3000,
      );
      if (isJsonContent(res)) {
        const data = await res.json();
        if (!res.ok) {
          setError(data.error || 'No pudimos registrar tu ingreso.');
          setSubmitting(false);
          return;
        }
        onRegistered(data.visitor as VisitorRecord);
        return;
      }
      onRegistered(localRecord);
    } catch {
      onRegistered(registerVisitorLocally(trimmed, clientHints, { source }));
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="guest-welcome-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#12100E]/95 p-4 overflow-y-auto"
    >
      <div className="w-full max-w-md bg-[#1B1814] border border-[#D9B97E]/25 rounded-2xl p-6 sm:p-8 shadow-2xl">
        <p className="text-xs tracking-widest uppercase text-[#D9B97E] font-medium mb-2">
          {isRootEntry ? 'Museo Interactivo 3D · Invitado' : 'Recorrido de Invitado'}
        </p>
        <h1
          id="guest-welcome-title"
          className="font-serif text-3xl sm:text-4xl font-semibold text-[#F7F3EB] leading-tight"
        >
          {museumName}
        </h1>
        <p className="text-sm text-[#B8AE9F] mt-2 leading-relaxed">
          Explora la galería de fotografía y video en primera persona, deja comentarios si lo deseas y visita la Sala Negra al fondo del recorrido.
        </p>

        {savedSession && (
          <div className="mt-5 p-3.5 rounded-xl bg-[#14110E] border border-[#D9B97E]/30 space-y-2.5">
            <p className="text-xs text-[#CCC3B4]">
              Último registro en este dispositivo:{' '}
              <span className="font-semibold text-[#F7F3EB]">{savedSession.name}</span>
            </p>
            <button
              type="button"
              disabled={submitting}
              onClick={handleResumeSaved}
              className="w-full min-h-[44px] px-4 py-2 rounded-xl bg-[#D9B97E]/20 hover:bg-[#D9B97E]/30 border border-[#D9B97E]/45 text-sm font-semibold text-[#F7F3EB] flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <UserCheck className="w-4 h-4 text-[#D9B97E]" />
              <span>Continuar como {savedSession.name}</span>
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label
              htmlFor="guest-name-input"
              className="block text-sm font-medium text-[#EAE2D3] mb-1.5"
            >
              {savedSession
                ? 'O registra otro nombre para iniciar'
                : 'Ingresa tu nombre para registrarte e iniciar'}
            </label>
            <input
              id="guest-name-input"
              type="text"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (error) setError('');
              }}
              placeholder="Ej. Sofía Martínez"
              maxLength={60}
              autoFocus={!savedSession}
              className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-[#12100E] border border-white/15 text-[#F7F3EB] placeholder:text-[#787065] text-base focus:outline-none focus:border-[#D9B97E]"
            />
            {error && (
              <p role="alert" className="text-xs text-rose-400 mt-1.5">
                {error}
              </p>
            )}
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-[#D9B97E] hover:bg-[#E4C792] disabled:opacity-60 text-[#14110E] font-semibold text-base transition-colors cursor-pointer"
          >
            {submitting ? 'Ingresando al museo…' : 'Iniciar Recorrido'}
          </button>
        </form>

        {showAdminOption && onAdminClick && (
          <div className="mt-5 pt-4 border-t border-white/10">
            <button
              type="button"
              onClick={onAdminClick}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-[#D9B97E]/30 text-sm font-medium text-[#EAE2D3] flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <Lock className="w-4 h-4 text-[#D9B97E]" />
              <span>Ingresar como Admin</span>
            </button>
          </div>
        )}

        <div className="mt-4 pt-3 border-t border-white/10 text-xs text-[#9C9284] space-y-1">
          <p>Móvil: usa el joystick izquierdo para caminar y desliza la pantalla para mirar.</p>
          <p>Laptop: teclas WASD o flechas para caminar y arrastra el mouse para mirar.</p>
        </div>
      </div>
    </div>
  );
}
