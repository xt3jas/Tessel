import type { Bookmark, Topic } from '@tessel/core';
import { Archive, BookmarkX, Clock, ExternalLink, Pin } from 'lucide-react';

import { BookmarkCard } from './BookmarkCard.js';
import type { BookmarkTriageActions, FeedViewMode } from './types.js';

export interface BookmarkFeedProps {
  bookmarks: readonly Bookmark[];
  topicLookup: ReadonlyMap<string, Topic>;
  viewMode: FeedViewMode;
  focusedIndex: number;
  onFocusIndex: (index: number) => void;
  actions: BookmarkTriageActions;
  onResetFilters?: () => void;
}

export function BookmarkFeed({
  bookmarks,
  topicLookup,
  viewMode,
  focusedIndex,
  onFocusIndex,
  actions,
  onResetFilters,
}: BookmarkFeedProps) {
  if (bookmarks.length === 0) {
    return (
      <div data-feed-view={viewMode} className="tessel-card text-center py-12 space-y-3">
        <BookmarkX className="h-6 w-6 mx-auto" style={{ color: 'var(--tessel-text-muted)' }} />
        <p className="tessel-heading text-sm" style={{ color: 'var(--tessel-text-primary)' }}>
          No bookmarks match this view
        </p>
        <p className="text-xs" style={{ color: 'var(--tessel-text-secondary)' }}>
          Clear your search text or switch back to All Bookmarks.
        </p>
        {onResetFilters ? (
          <button
            type="button"
            onClick={onResetFilters}
            className="tessel-pressable tessel-control px-3.5 py-1.5 text-xs font-medium cursor-pointer"
            style={{
              backgroundColor: 'var(--tessel-accent)',
              color: '#ffffff',
            }}
          >
            Reset Filters
          </button>
        ) : null}
      </div>
    );
  }

  if (viewMode === 'compact-list') {
    return (
      <div data-feed-view="compact-list" className="space-y-3">
        <div
          className="overflow-hidden border"
          style={{
            borderRadius: 'var(--tessel-radius-card)',
            borderColor: 'var(--tessel-border-color)',
            backgroundColor: 'var(--tessel-bg-card)',
          }}
        >
          {bookmarks.map((bm, idx) => (
            <BookmarkCard
              key={bm.id}
              bookmark={bm}
              topic={bm.topicId ? topicLookup.get(bm.topicId) : undefined}
              viewMode="compact-list"
              isFocused={idx === focusedIndex}
              onFocus={() => onFocusIndex(idx)}
              actions={actions}
            />
          ))}
        </div>

        <p
          className="tessel-mono text-[11px] flex flex-wrap items-center gap-3 px-1"
          style={{ color: 'var(--tessel-text-muted)' }}
        >
          <span>J/K Navigate</span>
          <span>·</span>
          <span>E Archive</span>
          <span>·</span>
          <span>L Read Later</span>
          <span>·</span>
          <span>P Pin</span>
          <span>·</span>
          <span>Enter Open</span>
        </p>
      </div>
    );
  }

  if (viewMode === 'tri-pane') {
    const selectedIdx = focusedIndex >= 0 && focusedIndex < bookmarks.length ? focusedIndex : 0;
    const selected = bookmarks[selectedIdx] ?? null;
    const selectedTopic = selected?.topicId ? topicLookup.get(selected.topicId) : undefined;

    return (
      <div
        data-feed-view="tri-pane"
        className="grid grid-cols-1 lg:grid-cols-12"
        style={{ gap: 'var(--tessel-grid-gap)' }}
      >
        <div
          className="lg:col-span-5 overflow-hidden border self-start"
          style={{
            borderRadius: 'var(--tessel-radius-card)',
            borderColor: 'var(--tessel-border-color)',
            backgroundColor: 'var(--tessel-bg-card)',
          }}
        >
          {bookmarks.map((bm, idx) => (
            <BookmarkCard
              key={bm.id}
              bookmark={bm}
              topic={bm.topicId ? topicLookup.get(bm.topicId) : undefined}
              viewMode="tri-pane"
              isFocused={idx === selectedIdx}
              isSelected={idx === selectedIdx}
              onFocus={() => onFocusIndex(idx)}
              actions={actions}
            />
          ))}
        </div>

        <section
          aria-label="Reading Preview Pane"
          className="lg:col-span-7 tessel-card space-y-4 self-start"
        >
          {selected ? (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 border-b pb-3" style={{ borderColor: 'var(--tessel-border-color)' }}>
                <div>
                  <h3 className="tessel-heading text-base" style={{ color: 'var(--tessel-text-primary)' }}>
                    {selected.authorName}
                  </h3>
                  <p className="tessel-mono text-xs" style={{ color: 'var(--tessel-text-muted)' }}>
                    @{selected.authorHandle} · {selected.contentType}
                  </p>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => actions.onTogglePin(selected.id)}
                    className="tessel-pressable tessel-control px-2.5 py-1 text-xs inline-flex items-center gap-1 cursor-pointer"
                    style={{
                      color: selected.isPinned ? 'var(--tessel-accent)' : 'var(--tessel-text-secondary)',
                      backgroundColor: selected.isPinned ? 'var(--tessel-accent-soft)' : 'var(--tessel-bg-canvas)',
                    }}
                  >
                    <Pin className="h-3 w-3" />
                    {selected.isPinned ? 'Pinned' : 'Pin'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      actions.onSetReadState(
                        selected.id,
                        selected.readState === 'later' ? 'inbox' : 'later',
                      )
                    }
                    className="tessel-pressable tessel-control px-2.5 py-1 text-xs inline-flex items-center gap-1 cursor-pointer"
                    style={{ backgroundColor: 'var(--tessel-bg-canvas)', color: 'var(--tessel-text-secondary)' }}
                  >
                    <Clock className="h-3 w-3" />
                    {selected.readState === 'later' ? 'In Queue' : 'Later'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      actions.onSetReadState(
                        selected.id,
                        selected.readState === 'archived' ? 'inbox' : 'archived',
                      )
                    }
                    className="tessel-pressable tessel-control px-2.5 py-1 text-xs inline-flex items-center gap-1 cursor-pointer"
                    style={{ backgroundColor: 'var(--tessel-bg-canvas)', color: 'var(--tessel-text-secondary)' }}
                  >
                    <Archive className="h-3 w-3" />
                    {selected.readState === 'archived' ? 'Unarchive' : 'Archive'}
                  </button>
                </div>
              </div>

              {selectedTopic ? (
                <span
                  className="inline-block tessel-pill px-2.5 py-0.5 text-[11px] font-medium"
                  style={{
                    backgroundColor: `${selectedTopic.color}1a`,
                    color: selectedTopic.color,
                  }}
                >
                  {selectedTopic.name}
                </span>
              ) : null}

              <p className="text-sm leading-relaxed whitespace-pre-line" style={{ color: 'var(--tessel-text-primary)' }}>
                {selected.text}
              </p>

              {selected.threadTweets.length > 0 ? (
                <div className="space-y-2.5 pt-2 border-t" style={{ borderColor: 'var(--tessel-border-color)' }}>
                  <p className="tessel-mono text-[11px]" style={{ color: 'var(--tessel-text-muted)' }}>
                    Stitched Thread ({selected.threadTweets.length} replies)
                  </p>
                  {selected.threadTweets.map((reply) => (
                    <div
                      key={reply.id}
                      className="p-3 border text-xs leading-relaxed"
                      style={{
                        borderRadius: 'var(--tessel-radius-control)',
                        borderColor: 'var(--tessel-border-color)',
                        backgroundColor: 'var(--tessel-bg-canvas)',
                        color: 'var(--tessel-text-secondary)',
                      }}
                    >
                      {reply.text}
                    </div>
                  ))}
                </div>
              ) : null}

              {selected.quote ? (
                <div
                  className="p-3 border space-y-1 text-xs"
                  style={{
                    borderRadius: 'var(--tessel-radius-control)',
                    borderColor: 'var(--tessel-border-color)',
                    backgroundColor: 'var(--tessel-bg-canvas)',
                  }}
                >
                  <span className="font-semibold block">
                    {selected.quote.authorName} @{selected.quote.authorHandle}
                  </span>
                  <p style={{ color: 'var(--tessel-text-secondary)' }}>{selected.quote.text}</p>
                </div>
              ) : null}

              <div className="pt-2 border-t flex items-center justify-between text-xs" style={{ borderColor: 'var(--tessel-border-color)' }}>
                <span className="tessel-mono" style={{ color: 'var(--tessel-text-muted)' }}>
                  {selected.likeCount ?? 0} likes · {selected.repostCount ?? 0} reposts
                </span>
                <a
                  href={selected.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-medium"
                  style={{ color: 'var(--tessel-accent)' }}
                >
                  View on X <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </>
          ) : null}
        </section>
      </div>
    );
  }

  if (viewMode === 'masonry') {
    return (
      <div
        data-feed-view="masonry"
        className="columns-1 md:columns-2 xl:columns-3"
        style={{ columnGap: 'var(--tessel-grid-gap)' }}
      >
        {bookmarks.map((bm, idx) => (
          <BookmarkCard
            key={bm.id}
            bookmark={bm}
            topic={bm.topicId ? topicLookup.get(bm.topicId) : undefined}
            viewMode="masonry"
            isFocused={idx === focusedIndex}
            onFocus={() => onFocusIndex(idx)}
            actions={actions}
          />
        ))}
      </div>
    );
  }

  return (
    <div
      data-feed-view="cards"
      className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3"
      style={{ gap: 'var(--tessel-grid-gap)' }}
    >
      {bookmarks.map((bm, idx) => (
        <BookmarkCard
          key={bm.id}
          bookmark={bm}
          topic={bm.topicId ? topicLookup.get(bm.topicId) : undefined}
          viewMode="cards"
          isFocused={idx === focusedIndex}
          onFocus={() => onFocusIndex(idx)}
          actions={actions}
        />
      ))}
    </div>
  );
}
