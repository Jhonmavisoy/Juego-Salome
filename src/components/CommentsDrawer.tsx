import { useState } from 'react';
import { MapPin, MessageSquare, Navigation, Send, X } from 'lucide-react';
import type { MuseumComment, ShelfExhibit } from '../lib/museumTypes';

interface CommentsDrawerProps {
  comments: MuseumComment[];
  shelves: ShelfExhibit[];
  defaultAuthorName: string;
  focusedComment: MuseumComment | null;
  currentPose: { x: number; z: number; yaw: number };
  onAddComment: (payload: {
    authorName: string;
    message: string;
    targetType: 'space' | 'shelf';
    slotIndex: number | null;
    x: number | null;
    z: number | null;
  }) => Promise<boolean>;
  onTeleportToComment: (x: number, z: number) => void;
  onClose: () => void;
}

export function CommentsDrawer({
  comments,
  shelves,
  defaultAuthorName,
  focusedComment,
  currentPose,
  onAddComment,
  onTeleportToComment,
  onClose,
}: CommentsDrawerProps) {
  const [authorName, setAuthorName] = useState(defaultAuthorName);
  const [message, setMessage] = useState('');
  const [targetChoice, setTargetChoice] = useState<string>('here');
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = message.trim();
    if (!trimmed) {
      setFeedback('Escribe tu comentario primero.');
      return;
    }
    setSending(true);
    setFeedback('');

    const isShelf = targetChoice.startsWith('shelf:');
    const slotIndex = isShelf ? Number(targetChoice.slice(6)) : null;

    const ok = await onAddComment({
      authorName: authorName.trim() || defaultAuthorName || 'Visitante',
      message: trimmed,
      targetType: isShelf ? 'shelf' : 'space',
      slotIndex,
      x: isShelf ? null : currentPose.x,
      z: isShelf ? null : currentPose.z,
    });
    setSending(false);
    if (ok) {
      setMessage('');
      setFeedback(
        isShelf
          ? 'Comentario guardado en el estante.'
          : 'Comentario fijado en este punto de la sala.',
      );
    } else {
      setFeedback('No se pudo guardar el comentario.');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="comments-drawer-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0D0B09]/90 p-3 sm:p-6"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl max-h-[90vh] bg-[#191612] border border-[#D9B97E]/25 rounded-2xl flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <MessageSquare className="w-5 h-5 text-[#D9B97E]" />
            <div>
              <h2
                id="comments-drawer-title"
                className="font-serif text-xl sm:text-2xl font-semibold text-[#F7F3EB]"
              >
                Comentarios del Museo
              </h2>
              <p className="text-xs text-[#9C9284]">
                Deja una nota en tu ubicación actual o sobre cualquier estante
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar comentarios"
            className="min-w-[44px] min-h-[44px] rounded-xl bg-white/5 hover:bg-white/15 text-[#EAE2D3] flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          className="p-4 sm:p-5 border-b border-white/10 bg-[#14110E] space-y-3"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label htmlFor="comment-author-input" className="block text-xs text-[#B8AE9F] mb-1">
                Tu nombre
              </label>
              <input
                id="comment-author-input"
                type="text"
                value={authorName}
                onChange={(e) => setAuthorName(e.target.value)}
                placeholder="Visitante"
                maxLength={60}
                className="w-full min-h-[40px] px-3 py-1.5 rounded-xl bg-[#1A1713] border border-white/10 text-sm text-[#F7F3EB] focus:outline-none focus:border-[#D9B97E]"
              />
            </div>
            <div>
              <label htmlFor="comment-target-select" className="block text-xs text-[#B8AE9F] mb-1">
                Dónde dejar comentario
              </label>
              <select
                id="comment-target-select"
                value={targetChoice}
                onChange={(e) => setTargetChoice(e.target.value)}
                className="w-full min-h-[40px] px-3 py-1.5 rounded-xl bg-[#1A1713] border border-white/10 text-sm text-[#F7F3EB] focus:outline-none focus:border-[#D9B97E]"
              >
                <option value="here">En este punto de la sala</option>
                {shelves.map((s) => (
                  <option key={s.id} value={`shelf:${s.slotIndex}`}>
                    {s.label}: {s.mediaUrl ? s.title : 'Disponible'}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="comment-message-input" className="block text-xs text-[#B8AE9F] mb-1">
              Comentario
            </label>
            <div className="flex gap-2">
              <textarea
                id="comment-message-input"
                rows={2}
                value={message}
                onChange={(e) => {
                  setMessage(e.target.value);
                  if (feedback) setFeedback('');
                }}
                placeholder="Escribe tu impresión, dedicatoria o comentario aquí…"
                maxLength={400}
                className="flex-1 px-3 py-2 rounded-xl bg-[#1A1713] border border-white/10 text-sm text-[#F7F3EB] focus:outline-none focus:border-[#D9B97E]"
              />
              <button
                type="submit"
                disabled={sending}
                className="min-w-[52px] px-4 rounded-xl bg-[#D9B97E] hover:bg-[#E4C792] disabled:opacity-60 text-[#14110E] font-semibold flex items-center justify-center cursor-pointer"
                aria-label="Publicar comentario"
              >
                <Send className="w-4 h-4" />
              </button>
            </div>
          </div>

          {feedback && <p className="text-xs text-[#D9B97E]">{feedback}</p>}
        </form>

        <div className="flex-1 overflow-y-auto museum-scroll p-4 sm:p-5 space-y-3">
          {comments.length === 0 ? (
            <p className="text-sm text-[#9C9284] text-center py-8">
              Aún no hay comentarios. Sé el primero en dejar una nota en la galería.
            </p>
          ) : (
            comments.map((c) => {
              const isFocused = focusedComment?.id === c.id;
              const shelfTarget =
                c.targetType === 'shelf' && typeof c.slotIndex === 'number'
                  ? shelves[c.slotIndex]
                  : null;
              return (
                <div
                  key={c.id}
                  className={`p-3.5 rounded-xl border ${
                    isFocused
                      ? 'bg-[#262018] border-[#D9B97E]'
                      : 'bg-[#12100E] border-white/10'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-[#F7F3EB] truncate">
                      {c.authorName}
                    </span>
                    <span className="text-[11px] font-mono text-[#9C9284] shrink-0">
                      {new Date(c.createdAt).toLocaleString('es-ES', {
                        day: '2-digit',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>

                  <p className="text-sm text-[#DDD6C8] mt-1.5 leading-relaxed break-words">
                    {c.message}
                  </p>

                  <div className="mt-2 flex items-center justify-between gap-2 text-xs text-[#D9B97E]">
                    <span className="flex items-center gap-1.5 truncate">
                      <MapPin className="w-3.5 h-3.5 shrink-0" />
                      {shelfTarget
                        ? `${shelfTarget.label} · ${shelfTarget.title}`
                        : `Ubicación en sala (${c.x ?? 0}, ${c.z ?? 0})`}
                    </span>
                    {c.targetType === 'space' &&
                      typeof c.x === 'number' &&
                      typeof c.z === 'number' && (
                        <button
                          type="button"
                          onClick={() => {
                            onTeleportToComment(c.x as number, c.z as number);
                            onClose();
                          }}
                          className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-[#F7F3EB] flex items-center gap-1 cursor-pointer shrink-0"
                        >
                          <Navigation className="w-3 h-3" />
                          <span>Ir al lugar</span>
                        </button>
                      )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
