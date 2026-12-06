import { useEffect } from 'react';
import type { MediaItem } from '@tessel/core';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';

export interface MediaLightboxProps {
  items: readonly MediaItem[];
  activeIndex: number;
  onChangeIndex: (index: number) => void;
  onClose: () => void;
}

/** Fullscreen keyboard-navigable media lightbox (`Esc` closes, `Left`/`Right` cycles items). */
export function MediaLightbox({
  items,
  activeIndex,
  onChangeIndex,
  onClose,
}: MediaLightboxProps) {
  const safeIndex = Math.max(0, Math.min(activeIndex, Math.max(0, items.length - 1)));
  const current = items[safeIndex];

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      } else if (event.key === 'ArrowRight' && items.length > 1) {
        event.preventDefault();
        onChangeIndex((safeIndex + 1) % items.length);
      } else if (event.key === 'ArrowLeft' && items.length > 1) {
        event.preventDefault();
        onChangeIndex((safeIndex - 1 + items.length) % items.length);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [items.length, onChangeIndex, onClose, safeIndex]);

  if (!current) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Media Lightbox"
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/85 p-6"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl flex items-center justify-between text-white/80 mb-4"
        onClick={(e) => e.stopPropagation()}
      >
        <span className="tessel-mono text-xs">
          {safeIndex + 1} / {items.length}
        </span>
        <button
          type="button"
          aria-label="Close lightbox"
          onClick={onClose}
          className="tessel-pressable p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div
        className="relative flex items-center justify-center max-w-5xl w-full max-h-[78vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {items.length > 1 ? (
          <button
            type="button"
            aria-label="Previous media"
            onClick={() => onChangeIndex((safeIndex - 1 + items.length) % items.length)}
            className="tessel-pressable mr-3 p-2 rounded-full bg-white/10 hover:bg-white/20 text-white cursor-pointer"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
        ) : null}

        {current.type === 'video' ? (
          <video
            src={current.url}
            poster={current.previewUrl}
            controls
            className="max-h-[75vh] max-w-full rounded-lg shadow-2xl"
          />
        ) : (
          <img
            src={current.url}
            alt={current.altText ?? 'Bookmark media'}
            className="max-h-[75vh] max-w-full rounded-lg object-contain shadow-2xl"
          />
        )}

        {items.length > 1 ? (
          <button
            type="button"
            aria-label="Next media"
            onClick={() => onChangeIndex((safeIndex + 1) % items.length)}
            className="tessel-pressable ml-3 p-2 rounded-full bg-white/10 hover:bg-white/20 text-white cursor-pointer"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        ) : null}
      </div>

      {current.altText ? (
        <p
          className="mt-4 max-w-2xl text-center text-xs text-white/75"
          onClick={(e) => e.stopPropagation()}
        >
          {current.altText}
        </p>
      ) : null}
    </div>
  );
}
