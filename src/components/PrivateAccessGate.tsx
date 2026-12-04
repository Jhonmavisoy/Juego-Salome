import { useState } from 'react';
import { KeyRound, Lock, QrCode } from 'lucide-react';
import type { AdminAuthStatus } from '../lib/museumTypes';

interface PrivateAccessGateProps {
  isGuestAttempt: boolean;
  authStatus: AdminAuthStatus | null;
  onAdminAuthenticated: (token: string) => void;
}

export function PrivateAccessGate({
  isGuestAttempt,
  authStatus,
  onAdminAuthenticated,
}: PrivateAccessGateProps) {
  const [showAdminForm, setShowAdminForm] = useState(!isGuestAttempt);
  const [passcode, setPasscode] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const isSetup = Boolean(authStatus?.needsFirstRunSetup);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = passcode.trim();
    if (!code) {
      setError('Ingresa tu clave de administrador.');
      return;
    }
    setError('');
    setLoading(true);
    try {
      const endpoint = isSetup ? '/api/admin/setup' : '/api/admin/login';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: code }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Clave incorrecta.');
        setLoading(false);
        return;
      }
      setPasscode('');
      onAdminAuthenticated(data.token as string);
    } catch {
      setError('Error de conexión con el servidor.');
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0E0C0A] p-4">
      <div className="w-full max-w-md bg-[#191612] border border-[#D9B97E]/30 rounded-2xl p-6 sm:p-8 shadow-2xl space-y-5">
        <div className="flex items-center gap-2.5 text-[#D9B97E]">
          {isGuestAttempt && !showAdminForm ? (
            <QrCode className="w-5 h-5" />
          ) : (
            <Lock className="w-5 h-5" />
          )}
          <span className="text-xs font-mono uppercase tracking-widest">
            Museo Privado
          </span>
        </div>

        <div>
          <h1 className="font-serif text-3xl font-semibold text-[#F7F3EB]">
            Museo Lumière
          </h1>
          <p className="text-sm text-[#B8AE9F] mt-2 leading-relaxed">
            {isGuestAttempt && !showAdminForm
              ? 'Este museo es privado. Necesitas el código QR o el enlace de invitación vigente para ingresar al recorrido.'
              : 'Ingresa la clave de administrador para gestionar el museo, o accede como invitado escaneando el código QR.'}
          </p>
        </div>

        {showAdminForm ? (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="gate-passcode-input"
                className="block text-xs font-medium text-[#EAE2D3] mb-1.5"
              >
                {isSetup ? 'Define clave de administrador (ej. 1234)' : 'Clave de administrador'}
              </label>
              <input
                id="gate-passcode-input"
                type="password"
                inputMode="numeric"
                value={passcode}
                onChange={(e) => {
                  setPasscode(e.target.value);
                  if (error) setError('');
                }}
                placeholder="••••"
                autoFocus
                className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-[#110F0D] border border-white/15 text-[#F7F3EB] text-lg tracking-widest focus:outline-none focus:border-[#D9B97E]"
              />
              {error && (
                <p role="alert" className="text-xs text-rose-400 mt-1.5">
                  {error}
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-[#D9B97E] hover:bg-[#E4C792] disabled:opacity-60 text-[#14110E] font-semibold text-sm transition-colors cursor-pointer"
            >
              {loading
                ? 'Verificando…'
                : isSetup
                  ? 'Activar Clave y Entrar'
                  : 'Entrar al Museo'}
            </button>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => setShowAdminForm(true)}
            className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-[#EAE2D3] flex items-center justify-center gap-2 cursor-pointer"
          >
            <KeyRound className="w-4 h-4 text-[#D9B97E]" />
            <span>Soy el Administrador</span>
          </button>
        )}
      </div>
    </div>
  );
}
