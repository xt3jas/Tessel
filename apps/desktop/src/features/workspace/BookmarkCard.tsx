import type { Bookmark, Topic } from '@tessel/core';
import {
  Archive,
  BookmarkCheck,
  Clock,
  ExternalLink,
  MessageSquareText,
  Pin,
} from 'lucide-react';

import { useIdentity } from '../../theme/index.js';
import type { BookmarkTriageActions, FeedViewMode } from './types.js';

export interface BookmarkCardProps {
  bookmark: Bookmark;
  topic?: Topic;
  viewMode: FeedViewMode;
  isFocused: boolean;
  isSelected?: boolean;
  onFocus: () => void;
  actions: BookmarkTriageActions;
}

export function BookmarkCard({
  bookmark,
  topic,
  viewMode,
  isFocused,
  isSelected = false,
  onFocus,
  actions,
}: BookmarkCardProps) {
  const { activeIdentity } = useIdentity();
  const showTopicColors = activeIdentity.layout.showTopicColors;
  const anatomy = activeIdentity.layout.cardAnatomy;
  const isDense = viewMode === 'compact-list' || viewMode === 'tri-pane' || anatomy === 'dense-row';

  const primaryMedia = bookmark.media[0];
  const primaryLink = bookmark.links[0];
  const threadCount = bookmark.threadTweets.length;

  const handleRowClick = () => {
    onFocus();
    actions.onOpenBookmark(bookmark);
  };

  if (isDense) {
    return (
      <div
        role="button"
        tabIndex={0}
        data-bookmark-id={bookmark.id}
        data-focused={isFocused ? 'true' : 'false'}
        onClick={handleRowClick}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleRowClick();
          }
        }}
        className="group relative flex items-center justify-between gap-3 px-3.5 py-2.5 border-b cursor-pointer outline-none"
        style={{
          borderColor: 'var(--tessel-border-color)',
          backgroundColor:
            isSelected || isFocused ? 'var(--tessel-accent-soft)' : 'var(--tessel-bg-card)',
        }}
      >
        {isFocused ? (
          <span
            aria-hidden="true"
            className="absolute left-0 top-1 bottom-1 w-0.5 rounded-r"
            style={{ backgroundColor: 'var(--tessel-accent)' }}
          />
        ) : null}

        <div className="min-w-0 flex-1 flex items-center gap-2.5">
          {bookmark.isPinned ? (
            <Pin className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--tessel-accent)' }} />
          ) : null}

          <span
            className="tessel-mono text-xs shrink-0 w-28 truncate"
            style={{ color: 'var(--tessel-text-muted)' }}
          >
            @{bookmark.authorHandle}
          </span>

          <span
            className="text-xs truncate flex-1"
            style={{ color: 'var(--tessel-text-primary)' }}
          >
            {bookmark.summary ?? bookmark.text}
          </span>
        </div>

        <div className="shrink-0 flex items-center gap-2">
          {topic && showTopicColors ? (
            <span
              className="hidden sm:inline-block tessel-pill px-2 py-0.5 text-[10px] font-medium"
              style={{
                backgroundColor: `${topic.color}1a`,
                color: topic.color,
              }}
            >
              {topic.name}
            </span>
          ) : null}

          <span
            className="tessel-mono hidden md:inline-block text-[10px] px-1.5 py-0.5 tessel-control"
            style={{ color: 'var(--tessel-text-muted)' }}
          >
            {bookmark.contentType}
          </span>

          <div className="flex items-center gap-1 opacity-80 group-hover:opacity-100">
            <button
              type="button"
              aria-label={bookmark.isPinned ? 'Unpin bookmark' : 'Pin bookmark'}
              onClick={(e) => {
                e.stopPropagation();
                actions.onTogglePin(bookmark.id);
              }}
              className="tessel-pressable p-1 rounded cursor-pointer"
              style={{
                color: bookmark.isPinned ? 'var(--tessel-accent)' : 'var(--tessel-text-muted)',
              }}
            >
              <Pin className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              aria-label={bookmark.readState === 'later' ? 'Move to Inbox' : 'Read later'}
              onClick={(e) => {
                e.stopPropagation();
                actions.onSetReadState(
                  bookmark.id,
                  bookmark.readState === 'later' ? 'inbox' : 'later',
                );
              }}
              className="tessel-pressable p-1 rounded cursor-pointer"
              style={{
                color:
                  bookmark.readState === 'later'
                    ? 'var(--tessel-accent)'
                    : 'var(--tessel-text-muted)',
              }}
            >
              <Clock className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              aria-label={bookmark.readState === 'archived' ? 'Unarchive bookmark' : 'Archive bookmark'}
              onClick={(e) => {
                e.stopPropagation();
                actions.onSetReadState(
                  bookmark.id,
                  bookmark.readState === 'archived' ? 'inbox' : 'archived',
                );
              }}
              className="tessel-pressable p-1 rounded cursor-pointer"
              style={{
                color:
                  bookmark.readState === 'archived'
                    ? 'var(--tessel-accent)'
                    : 'var(--tessel-text-muted)',
              }}
            >
              <Archive className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <article
      data-bookmark-id={bookmark.id}
      data-focused={isFocused ? 'true' : 'false'}
      onClick={handleRowClick}
      className={`tessel-card tessel-card-interactive flex flex-col justify-between gap-3 cursor-pointer ${
        viewMode === 'masonry' ? 'break-inside-avoid mb-4' : ''
      }`}
      style={{
        borderColor: isFocused ? 'var(--tessel-accent)' : 'var(--tessel-border-color)',
        boxShadow: isFocused
          ? '0 0 0 1.5px var(--tessel-accent), var(--tessel-shadow-card)'
          : 'var(--tessel-shadow-card)',
      }}
    >
      <div className="space-y-3">
        {anatomy === 'media-hero' && primaryMedia ? (
          <div
            className="overflow-hidden -mx-1 -mt-1"
            style={{ borderRadius: 'calc(var(--tessel-radius-card) - 4px)' }}
          >
            <img
              src={primaryMedia.previewUrl ?? primaryMedia.url}
              alt={primaryMedia.altText ?? `Media from @${bookmark.authorHandle}`}
              loading="lazy"
              className="w-full max-h-56 object-cover"
            />
          </div>
        ) : null}

        <div className="flex items-start justify-between gap-2 text-xs">
          <div className="min-w-0">
            <span className="tessel-heading truncate block" style={{ color: 'var(--tessel-text-primary)' }}>
              {bookmark.authorName}
            </span>
            <span className="tessel-mono text-[11px]" style={{ color: 'var(--tessel-text-muted)' }}>
              @{bookmark.authorHandle}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {bookmark.isPinned ? (
              <Pin className="h-3.5 w-3.5" style={{ color: 'var(--tessel-accent)' }} />
            ) : null}
            {topic && showTopicColors ? (
              <span
                className="tessel-pill px-2 py-0.5 text-[11px] font-medium"
                style={{
                  backgroundColor: `${topic.color}1a`,
                  color: topic.color,
                }}
              >
                {topic.name}
              </span>
            ) : null}
          </div>
        </div>

        <p
          className="text-sm leading-relaxed"
          style={{
            color:
              anatomy === 'editorial-quote'
                ? 'var(--tessel-text-primary)'
                : 'var(--tessel-text-secondary)',
          }}
        >
          {bookmark.text}
        </p>

        {anatomy !== 'media-hero' && primaryMedia ? (
          <div
            className="overflow-hidden border"
            style={{
              borderRadius: 'var(--tessel-radius-control)',
              borderColor: 'var(--tessel-border-color)',
            }}
          >
            <img
              src={primaryMedia.previewUrl ?? primaryMedia.url}
              alt={primaryMedia.altText ?? `Media from @${bookmark.authorHandle}`}
              loading="lazy"
              className="w-full max-h-44 object-cover"
            />
          </div>
        ) : null}

        {bookmark.quote ? (
          <div
            className="p-2.5 text-xs space-y-1 border"
            style={{
              borderRadius: 'var(--tessel-radius-control)',
              borderColor: 'var(--tessel-border-color)',
              backgroundColor: 'var(--tessel-bg-canvas)',
            }}
          >
            <span className="font-medium block" style={{ color: 'var(--tessel-text-primary)' }}>
              {bookmark.quote.authorName}{' '}
              <span className="tessel-mono font-normal" style={{ color: 'var(--tessel-text-muted)' }}>
                @{bookmark.quote.authorHandle}
              </span>
            </span>
            <p className="line-clamp-3" style={{ color: 'var(--tessel-text-secondary)' }}>
              {bookmark.quote.text}
            </p>
          </div>
        ) : null}

        {primaryLink ? (
          <div
            className="inline-flex items-center gap-1.5 text-[11px] tessel-mono px-2 py-1 border max-w-full"
            style={{
              borderRadius: 'var(--tessel-radius-control)',
              borderColor: 'var(--tessel-border-color)',
              color: 'var(--tessel-text-secondary)',
            }}
          >
            <ExternalLink className="h-3 w-3 shrink-0" />
            <span className="truncate">{primaryLink.domain}</span>
          </div>
        ) : null}
      </div>

      <footer
        className="pt-2 border-t flex items-center justify-between gap-2 text-[11px]"
        style={{ borderColor: 'var(--tessel-border-color)', color: 'var(--tessel-text-muted)' }}
      >
        <div className="tessel-mono flex items-center gap-2">
          <span>{bookmark.contentType}</span>
          {threadCount > 0 ? (
            <span className="inline-flex items-center gap-1">
              <MessageSquareText className="h-3 w-3" />+{threadCount}
            </span>
          ) : null}
          {bookmark.readState !== 'inbox' ? (
            <span className="inline-flex items-center gap-1" style={{ color: 'var(--tessel-accent)' }}>
              <BookmarkCheck className="h-3 w-3" />
              {bookmark.readState}
            </span>
          ) : null}
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label={bookmark.isPinned ? 'Unpin bookmark' : 'Pin bookmark'}
            onClick={(e) => {
              e.stopPropagation();
              actions.onTogglePin(bookmark.id);
            }}
            className="tessel-pressable p-1.5 tessel-control cursor-pointer"
            style={{
              color: bookmark.isPinned ? 'var(--tessel-accent)' : 'var(--tessel-text-muted)',
              backgroundColor: bookmark.isPinned ? 'var(--tessel-accent-soft)' : 'transparent',
            }}
          >
            <Pin className="h-3 w-3" />
          </button>
          <button
            type="button"
            aria-label={bookmark.readState === 'later' ? 'Move to Inbox' : 'Read later'}
            onClick={(e) => {
              e.stopPropagation();
              actions.onSetReadState(
                bookmark.id,
                bookmark.readState === 'later' ? 'inbox' : 'later',
              );
            }}
            className="tessel-pressable p-1.5 tessel-control cursor-pointer"
            style={{
              color:
                bookmark.readState === 'later' ? 'var(--tessel-accent)' : 'var(--tessel-text-muted)',
              backgroundColor:
                bookmark.readState === 'later' ? 'var(--tessel-accent-soft)' : 'transparent',
            }}
          >
            <Clock className="h-3 w-3" />
          </button>
          <button
            type="button"
            aria-label={bookmark.readState === 'archived' ? 'Unarchive bookmark' : 'Archive bookmark'}
            onClick={(e) => {
              e.stopPropagation();
              actions.onSetReadState(
                bookmark.id,
                bookmark.readState === 'archived' ? 'inbox' : 'archived',
              );
            }}
            className="tessel-pressable p-1.5 tessel-control cursor-pointer"
            style={{
              color:
                bookmark.readState === 'archived'
                  ? 'var(--tessel-accent)'
                  : 'var(--tessel-text-muted)',
              backgroundColor:
                bookmark.readState === 'archived' ? 'var(--tessel-accent-soft)' : 'transparent',
            }}
          >
            <Archive className="h-3 w-3" />
          </button>
        </div>
      </footer>
    </article>
  );
}
