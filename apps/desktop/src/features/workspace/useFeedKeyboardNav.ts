import { useEffect, useState } from 'react';
import type { Bookmark } from '@tessel/core';

import type { BookmarkTriageActions } from './types.js';

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  return false;
}

export interface UseFeedKeyboardNavOptions {
  bookmarks: readonly Bookmark[];
  actions: BookmarkTriageActions;
  enabled?: boolean;
}

/**
 * Keyboard-first feed triage hook (`J`/`K`/Arrow navigation, `E` archive toggle,
 * `L` read-later toggle, `P` pin toggle, `Enter` open, `Escape` clear selection).
 * Strictly no-ops inside editable fields or with modifier keys.
 */
export function useFeedKeyboardNav({
  bookmarks,
  actions,
  enabled = true,
}: UseFeedKeyboardNavOptions) {
  const [focusedIndex, setFocusedIndex] = useState<number>(bookmarks.length > 0 ? 0 : -1);

  useEffect(() => {
    setFocusedIndex((prev) => {
      if (bookmarks.length === 0) return -1;
      if (prev < 0) return 0;
      if (prev >= bookmarks.length) return bookmarks.length - 1;
      return prev;
    });
  }, [bookmarks.length]);

  useEffect(() => {
    if (!enabled) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (isEditableTarget(event.target)) return;
      if (bookmarks.length === 0) return;

      const key = event.key;
      const lower = key.toLowerCase();

      if (lower === 'j' || key === 'ArrowDown') {
        event.preventDefault();
        setFocusedIndex((prev) => {
          if (prev < 0) return 0;
          return Math.min(bookmarks.length - 1, prev + 1);
        });
        return;
      }

      if (lower === 'k' || key === 'ArrowUp') {
        event.preventDefault();
        setFocusedIndex((prev) => {
          if (prev <= 0) return 0;
          return prev - 1;
        });
        return;
      }

      if (key === 'Escape') {
        setFocusedIndex(-1);
        return;
      }

      const activeIdx = focusedIndex >= 0 && focusedIndex < bookmarks.length ? focusedIndex : 0;
      const focusedBookmark = bookmarks[activeIdx];
      if (!focusedBookmark) return;

      if (lower === 'e') {
        event.preventDefault();
        const nextState = focusedBookmark.readState === 'archived' ? 'inbox' : 'archived';
        actions.onSetReadState(focusedBookmark.id, nextState);
        return;
      }

      if (lower === 'l') {
        event.preventDefault();
        const nextState = focusedBookmark.readState === 'later' ? 'inbox' : 'later';
        actions.onSetReadState(focusedBookmark.id, nextState);
        return;
      }

      if (lower === 'p') {
        event.preventDefault();
        actions.onTogglePin(focusedBookmark.id);
        return;
      }

      if (key === 'Enter') {
        if (event.target instanceof HTMLElement && event.target.tagName === 'BUTTON') {
          return;
        }
        event.preventDefault();
        actions.onOpenBookmark(focusedBookmark);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [actions, bookmarks, enabled, focusedIndex]);

  const focusedBookmark =
    focusedIndex >= 0 && focusedIndex < bookmarks.length ? bookmarks[focusedIndex] ?? null : null;

  return {
    focusedIndex,
    focusedBookmark,
    setFocusedIndex,
  };
}
