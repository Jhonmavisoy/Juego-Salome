import { useState } from 'react';
import { Image as ImageIcon, MessageSquare, Send, Video, X } from 'lucide-react';
import type { MuseumComment, ShelfExhibit } from '../lib/museumTypes';

interface ExhibitLightboxProps {
  shelf: ShelfExhibit;
  comments: MuseumComment[];
  defaultAuthorName: string;
  onAddComment: (payload: {
    authorName: string;
    message: string;
    targetType: 'shelf';
    slotIndex: number;
  }) => Promise<boolean>;
  onClose: () => void;
}

export function ExhibitLightbox({
  shelf,
  comments,
  defaultAuthorName,
  onAddComment,
  onClose,
}: ExhibitLightboxProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const [authorName, setAuthorName] = useState(defaultAuthorName);
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState('');

  const shelfComments = comments.filter(
    (c) => c.targetType === 'shelf' && c.slotIndex === shelf.slotIndex,
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedMsg = message.trim();
    if (!trimmedMsg) return;
    setSending(true);
    setFeedback('');
    const ok = await onAddComment({
      authorName: authorName.trim() || defaultAuthorName || 'Visitante',
      message: trimmedMsg,
      targetType: 'shelf',
      slotIndex: shelf.slotIndex,
    });
    setSending(false);
    if (ok) {
      setMessage('');
      setFeedback('Comentario guardado.');
    } else {
      setFeedback('No se pudo guardar tu comentario.');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="exhibit-lightbox-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0D0B09]/92 p-3 sm:p-6"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl max-h-[92vh] bg-[#191612] border border-[#D9B97E]/25 rounded-2xl overflow-hidden flex flex-col shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4 px-5 py-3.5 border-b border-white/10">
          <div className="flex items-center gap-2 text-xs text-[#B8AE9F] font-mono tabular-nums min-w-0">
            <span className="text-[#D9B97E]">{shelf.label.toUpperCase()}</span>
            {shelf.mediaKind && (
              <>
                <span aria-hidden="true">·</span>
                <span className="uppercase">
                  {shelf.mediaKind === 'video' ? 'Video' : 'Fotografía'}
                </span>
              </>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar obra"
            className="min-w-[44px] min-h-[44px] rounded-xl bg-white/5 hover:bg-white/15 text-[#EAE2D3] flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto museum-scroll p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 bg-[#100E0C] rounded-xl border border-white/10 overflow-hidden flex items-center justify-center min-h-[240px] sm:min-h-[340px]">
            {shelf.mediaUrl && shelf.mediaKind === 'photo' && !imgFailed ? (
              <img
                src={shelf.mediaUrl}
                alt={shelf.title}
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="w-full max-h-[60vh] object-contain"
              />
            ) : shelf.mediaUrl && shelf.mediaKind === 'video' ? (
              <video
                src={shelf.mediaUrl}
                controls
                playsInline
                autoPlay
                className="w-full max-h-[60vh] bg-black"
              />
            ) : (
              <div className="p-8 text-center text-[#9C9284] flex flex-col items-center gap-3">
                {shelf.mediaKind === 'video' ? (
                  <Video className="w-10 h-10 text-[#D9B97E]/60" />
                ) : (
                  <ImageIcon className="w-10 h-10 text-[#D9B97E]/60" />
                )}
                <p className="text-sm font-medium text-[#EAE2D3]">
                  {shelf.mediaUrl
                    ? 'No se pudo cargar este archivo.'
                    : 'Este estante se encuentra disponible.'}
                </p>
              </div>
            )}
          </div>

          <div className="lg:col-span-5 space-y-4">
            <div>
              <h2
                id="exhibit-lightbox-title"
                className="font-serif text-2xl sm:text-3xl font-semibold text-[#F7F3EB] leading-snug"
              >
                {shelf.title}
              </h2>
              {(shelf.author || shelf.year) && (
                <p className="text-sm text-[#D9B97E] mt-1.5">
                  {[shelf.author, shelf.year].filter(Boolean).join(' · ')}
                </p>
              )}
            </div>

            <div className="h-px bg-white/10" />

            <p className="text-sm sm:text-base text-[#CCC3B4] leading-relaxed">
              {shelf.description ||
                (shelf.mediaUrl
                  ? 'Pieza curatorial exhibida en la colección permanente de Museo Lumière.'
                  : 'Espacio listo para recibir una nueva fotografía o video desde el Panel de Administración.')}
            </p>

            {/* Optional Visitor Comments on this Obra */}
            <div className="pt-3 border-t border-white/10 space-y-3">
              <div className="flex items-center gap-2 text-xs font-medium text-[#D9B97E]">
                <MessageSquare className="w-3.5 h-3.5" />
                <span>Comentarios en esta obra ({shelfComments.length})</span>
              </div>

              <form onSubmit={handleSubmit} className="space-y-2">
                {!defaultAuthorName && (
                  <input
                    type="text"
                    value={authorName}
                    onChange={(e) => setAuthorName(e.target.value)}
                    placeholder="Tu nombre (opcional)"
                    maxLength={60}
                    className="w-full min-h-[38px] px-3 py-1.5 rounded-xl bg-[#12100E] border border-white/10 text-xs text-[#F7F3EB] focus:outline-none focus:border-[#D9B97E]"
                  />
                )}
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={message}
                    onChange={(e) => {
                      setMessage(e.target.value);
                      if (feedback) setFeedback('');
                    }}
                    placeholder="Deja un comentario opcional…"
                    maxLength={400}
                    className="flex-1 min-h-[40px] px-3 py-1.5 rounded-xl bg-[#12100E] border border-white/10 text-xs sm:text-sm text-[#F7F3EB] focus:outline-none focus:border-[#D9B97E]"
                  />
                  <button
                    type="submit"
                    disabled={sending || !message.trim()}
                    aria-label="Enviar comentario sobre obra"
                    className="min-w-[44px] min-h-[40px] px-3 rounded-xl bg-[#D9B97E] hover:bg-[#E4C792] disabled:opacity-50 text-[#14110E] flex items-center justify-center cursor-pointer"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </div>
                {feedback && <p className="text-xs text-[#D9B97E]">{feedback}</p>}
              </form>

              {shelfComments.length > 0 && (
                <div className="max-h-40 overflow-y-auto museum-scroll space-y-2 pr-1">
                  {shelfComments.map((c) => (
                    <div
                      key={c.id}
                      className="p-2.5 rounded-xl bg-[#12100E] border border-white/10"
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px] text-[#D9B97E]">
                        <span className="font-semibold truncate">{c.authorName}</span>
                        <span className="text-[#787065] shrink-0">
                          {new Date(c.createdAt).toLocaleDateString('es-ES', {
                            day: '2-digit',
                            month: 'short',
                          })}
                        </span>
                      </div>
                      <p className="text-xs text-[#E4DDD0] mt-1 leading-relaxed break-words">
                        {c.message}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
