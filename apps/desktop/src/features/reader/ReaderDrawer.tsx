import { useEffect, useState } from 'react';
import {
  renderBookmarkMarkdown,
  type ArticleCache,
  type Bookmark,
  type Highlight,
  type ReadState,
} from '@tessel/core';
import { motion } from 'motion/react';
import {
  Archive,
  BookOpen,
  Check,
  Clock,
  Copy,
  ExternalLink,
  Loader2,
  Pin,
  RefreshCw,
  X,
} from 'lucide-react';

import type { TesselBridge } from '../../bridge/index.js';
import { useIdentity } from '../../theme/index.js';
import { HighlightPanel } from './HighlightPanel.js';
import { MediaLightbox } from './MediaLightbox.js';

export interface ReaderDrawerProps {
  bookmark: Bookmark;
  bridge: TesselBridge;
  highlights: readonly Highlight[];
  topicName?: string | null;
  tagNames?: readonly string[];
  collectionNames?: readonly string[];
  onClose: () => void;
  onTogglePin: (bookmarkId: string) => void;
  onSetReadState: (bookmarkId: string, readState: ReadState) => void;
  onUpsertHighlight: (highlight: Highlight) => void;
  onDeleteHighlight: (highlightId: string) => void;
}

function ReadableArticleBlocks({ markdown }: { markdown: string }) {
  const blocks = markdown
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);

  return (
    <div className="space-y-3 text-sm leading-relaxed" style={{ color: 'var(--tessel-text-primary)' }}>
      {blocks.map((block, idx) => {
        if (block.startsWith('# ')) {
          return (
            <h4 key={idx} className="tessel-heading text-lg pt-1">
              {block.slice(2)}
            </h4>
          );
        }
        if (block.startsWith('## ')) {
          return (
            <h5 key={idx} className="tessel-heading text-base pt-1">
              {block.slice(3)}
            </h5>
          );
        }
        if (block.startsWith('### ') || block.startsWith('#### ')) {
          const text = block.replace(/^#{3,4}\s+/, '');
          return (
            <h6 key={idx} className="tessel-heading text-sm pt-1">
              {text}
            </h6>
          );
        }
        if (block.startsWith('> ')) {
          return (
            <blockquote
              key={idx}
              className="border-l-2 pl-3 italic text-xs"
              style={{
                borderColor: 'var(--tessel-accent)',
                color: 'var(--tessel-text-secondary)',
              }}
            >
              {block.slice(2)}
            </blockquote>
          );
        }
        if (block.startsWith('```')) {
          const code = block.replace(/^```\s*/, '').replace(/\s*```$/, '');
          return (
            <pre
              key={idx}
              className="tessel-mono text-xs p-3 overflow-x-auto border"
              style={{
                borderRadius: 'var(--tessel-radius-control)',
                borderColor: 'var(--tessel-border-color)',
                backgroundColor: 'var(--tessel-bg-canvas)',
              }}
            >
              <code>{code}</code>
            </pre>
          );
        }
        if (block.startsWith('- ')) {
          const listItems = block
            .split('\n')
            .map((line) => line.replace(/^- /, '').trim())
            .filter(Boolean);
          return (
            <ul key={idx} className="list-disc pl-5 space-y-1 text-xs" style={{ color: 'var(--tessel-text-secondary)' }}>
              {listItems.map((li, liIdx) => (
                <li key={liIdx}>{li}</li>
              ))}
            </ul>
          );
        }
        return (
          <p key={idx} className="text-sm leading-relaxed" style={{ color: 'var(--tessel-text-secondary)' }}>
            {block}
          </p>
        );
      })}
    </div>
  );
}

/**
 * Full progressive-disclosure Reader presenting stitched threads, quote snapshots,
 * media lightbox, on-demand external article Reader Mode, copy-to-Obsidian-Markdown,
 * and interactive text Highlights & Margin Notes.
 */
export function ReaderDrawer({
  bookmark,
  bridge,
  highlights,
  topicName,
  tagNames = [],
  collectionNames = [],
  onClose,
  onTogglePin,
  onSetReadState,
  onUpsertHighlight,
  onDeleteHighlight,
}: ReaderDrawerProps) {
  const { activeIdentity } = useIdentity();
  const presentation = activeIdentity.layout.readerPresentation;

  const [cachedArticle, setCachedArticle] = useState<ArticleCache | null>(null);
  const [showReaderView, setShowReaderView] = useState(false);
  const [unfurlBusy, setUnfurlBusy] = useState(false);
  const [unfurlError, setUnfurlError] = useState<string | null>(null);
  const [copiedMarkdown, setCopiedMarkdown] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [selectionExcerpt, setSelectionExcerpt] = useState('');

  useEffect(() => {
    let active = true;
    setCachedArticle(null);
    setShowReaderView(false);
    setUnfurlError(null);
    setSelectionExcerpt('');

    void bridge
      .getCachedArticle(bookmark.id)
      .then((cached) => {
        if (!active || !cached) return;
        setCachedArticle(cached);
      })
      .catch(() => {
        // Non-fatal if cache lookup fails.
      });

    return () => {
      active = false;
    };
  }, [bookmark.id, bridge]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && lightboxIndex === null) {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxIndex, onClose]);

  const handleUnfurlUrl = async (url: string, forceRefresh = false) => {
    setUnfurlBusy(true);
    setUnfurlError(null);
    try {
      const article = await bridge.unfurlArticle(bookmark.id, url, forceRefresh);
      setCachedArticle(article);
      setShowReaderView(true);
    } catch (err) {
      setUnfurlError(err instanceof Error ? err.message : 'Unable to unfurl external article.');
    } finally {
      setUnfurlBusy(false);
    }
  };

  const handleCopyMarkdown = async () => {
    const markdown = renderBookmarkMarkdown(bookmark, {
      topicName,
      tagNames,
      collectionNames,
      highlights,
    });
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(markdown);
    }
    setCopiedMarkdown(true);
    setTimeout(() => setCopiedMarkdown(false), 1800);
  };

  const handleCaptureSelection = () => {
    if (typeof window === 'undefined' || typeof window.getSelection !== 'function') return;
    const raw = window.getSelection()?.toString()?.trim() ?? '';
    if (raw.length >= 3) {
      setSelectionExcerpt(raw);
    }
  };

  const isCenteredModal = presentation === 'centered-modal';
  const sortedThread = [...bookmark.threadTweets].sort((a, b) => a.position - b.position);
  const primaryLink = bookmark.links[0];

  return (
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Bookmark by @${bookmark.authorHandle}`}
        data-reader-presentation={presentation}
        className={`fixed inset-0 z-40 flex bg-black/40 ${
          isCenteredModal ? 'items-center justify-center p-4 sm:p-6' : 'justify-end'
        }`}
        onClick={onClose}
      >
        <motion.aside
          initial={isCenteredModal ? { opacity: 0, scale: 0.96 } : { opacity: 0.7, x: 28 }}
          animate={isCenteredModal ? { opacity: 1, scale: 1 } : { opacity: 1, x: 0 }}
          onClick={(e) => e.stopPropagation()}
          className={`tessel-elevated flex flex-col overflow-hidden ${
            isCenteredModal
              ? 'w-full max-w-3xl max-h-[88vh] border'
              : 'w-full max-w-2xl h-full border-l'
          }`}
          style={{
            borderRadius: isCenteredModal ? 'var(--tessel-radius-card)' : '0px',
            borderColor: 'var(--tessel-border-color)',
          }}
        >
          {/* Sticky top bar */}
          <header
            className="px-6 py-3.5 border-b flex flex-wrap items-center justify-between gap-3 shrink-0"
            style={{ borderColor: 'var(--tessel-border-color)' }}
          >
            <div className="min-w-0">
              <h2 className="tessel-heading text-base truncate">{bookmark.authorName}</h2>
              <p className="tessel-mono text-xs truncate" style={{ color: 'var(--tessel-text-muted)' }}>
                @{bookmark.authorHandle} · {bookmark.contentType}
                {topicName ? ` · ${topicName}` : ''}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                aria-label={bookmark.isPinned ? 'Unpin bookmark' : 'Pin bookmark'}
                onClick={() => onTogglePin(bookmark.id)}
                className="tessel-pressable tessel-control px-2.5 py-1.5 text-xs inline-flex items-center gap-1 cursor-pointer"
                style={{
                  backgroundColor: bookmark.isPinned ? 'var(--tessel-accent-soft)' : 'var(--tessel-bg-card)',
                  color: bookmark.isPinned ? 'var(--tessel-accent)' : 'var(--tessel-text-secondary)',
                }}
              >
                <Pin className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{bookmark.isPinned ? 'Pinned' : 'Pin'}</span>
              </button>

              <button
                type="button"
                aria-label={bookmark.readState === 'later' ? 'Move to Inbox' : 'Read later'}
                onClick={() =>
                  onSetReadState(bookmark.id, bookmark.readState === 'later' ? 'inbox' : 'later')
                }
                className="tessel-pressable tessel-control px-2.5 py-1.5 text-xs inline-flex items-center gap-1 cursor-pointer"
                style={{
                  backgroundColor:
                    bookmark.readState === 'later' ? 'var(--tessel-accent-soft)' : 'var(--tessel-bg-card)',
                  color:
                    bookmark.readState === 'later' ? 'var(--tessel-accent)' : 'var(--tessel-text-secondary)',
                }}
              >
                <Clock className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Later</span>
              </button>

              <button
                type="button"
                aria-label={bookmark.readState === 'archived' ? 'Unarchive bookmark' : 'Archive bookmark'}
                onClick={() =>
                  onSetReadState(
                    bookmark.id,
                    bookmark.readState === 'archived' ? 'inbox' : 'archived',
                  )
                }
                className="tessel-pressable tessel-control px-2.5 py-1.5 text-xs inline-flex items-center gap-1 cursor-pointer"
                style={{
                  backgroundColor:
                    bookmark.readState === 'archived'
                      ? 'var(--tessel-accent-soft)'
                      : 'var(--tessel-bg-card)',
                  color:
                    bookmark.readState === 'archived'
                      ? 'var(--tessel-accent)'
                      : 'var(--tessel-text-secondary)',
                }}
              >
                <Archive className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Archive</span>
              </button>

              <button
                type="button"
                onClick={() => void handleCopyMarkdown()}
                className="tessel-pressable tessel-control px-2.5 py-1.5 text-xs inline-flex items-center gap-1 cursor-pointer"
                style={{
                  backgroundColor: 'var(--tessel-bg-card)',
                  color: 'var(--tessel-text-secondary)',
                }}
              >
                {copiedMarkdown ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedMarkdown ? 'Copied!' : 'Markdown'}</span>
              </button>

              <a
                href={bookmark.url}
                target="_blank"
                rel="noreferrer"
                className="tessel-control px-2.5 py-1.5 text-xs inline-flex items-center gap-1"
                style={{
                  backgroundColor: 'var(--tessel-bg-card)',
                  color: 'var(--tessel-accent)',
                }}
              >
                <span>X</span>
                <ExternalLink className="h-3 w-3" />
              </a>

              <button
                type="button"
                aria-label="Close preview"
                onClick={onClose}
                className="tessel-pressable tessel-control p-1.5 cursor-pointer"
                style={{ backgroundColor: 'var(--tessel-bg-card)' }}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </header>

          {/* Scrollable content body */}
          <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6" onMouseUp={handleCaptureSelection}>
            {/* Original Post Body */}
            <article className="space-y-4">
              <p className="text-base leading-relaxed whitespace-pre-line" style={{ color: 'var(--tessel-text-primary)' }}>
                {bookmark.text}
              </p>

              {/* Clickable Media Gallery */}
              {bookmark.media.length > 0 ? (
                <div
                  className={`grid gap-2.5 ${
                    bookmark.media.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
                  }`}
                >
                  {bookmark.media.map((item, idx) => (
                    <button
                      key={item.id}
                      type="button"
                      aria-label={`Open media ${idx + 1} in lightbox`}
                      onClick={() => setLightboxIndex(idx)}
                      className="overflow-hidden border text-left cursor-pointer"
                      style={{
                        borderRadius: 'var(--tessel-radius-control)',
                        borderColor: 'var(--tessel-border-color)',
                      }}
                    >
                      <img
                        src={item.previewUrl ?? item.url}
                        alt={item.altText ?? `Media ${idx + 1} from @${bookmark.authorHandle}`}
                        className="w-full max-h-72 object-cover"
                      />
                    </button>
                  ))}
                </div>
              ) : null}

              {/* Quoted Tweet */}
              {bookmark.quote ? (
                <div
                  className="p-3.5 border space-y-1.5 text-xs"
                  style={{
                    borderRadius: 'var(--tessel-radius-control)',
                    borderColor: 'var(--tessel-border-color)',
                    backgroundColor: 'var(--tessel-bg-canvas)',
                  }}
                >
                  <span className="font-semibold block" style={{ color: 'var(--tessel-text-primary)' }}>
                    {bookmark.quote.authorName}{' '}
                    <span className="tessel-mono font-normal" style={{ color: 'var(--tessel-text-muted)' }}>
                      @{bookmark.quote.authorHandle}
                    </span>
                  </span>
                  <p className="leading-relaxed" style={{ color: 'var(--tessel-text-secondary)' }}>
                    {bookmark.quote.text}
                  </p>
                </div>
              ) : null}
            </article>

            {/* Stitched Thread Replies */}
            {sortedThread.length > 0 ? (
              <section aria-label="Stitched Thread" className="space-y-3 border-t pt-4" style={{ borderColor: 'var(--tessel-border-color)' }}>
                <p className="tessel-mono text-[11px]" style={{ color: 'var(--tessel-text-muted)' }}>
                  Stitched Thread ({sortedThread.length} replies)
                </p>
                <div className="space-y-2.5 border-l-2 pl-4" style={{ borderColor: 'var(--tessel-accent-soft)' }}>
                  {sortedThread.map((reply, idx) => (
                    <div
                      key={reply.id}
                      className="p-3 border space-y-1"
                      style={{
                        borderRadius: 'var(--tessel-radius-control)',
                        borderColor: 'var(--tessel-border-color)',
                        backgroundColor: 'var(--tessel-bg-canvas)',
                      }}
                    >
                      <span className="tessel-mono text-[10px]" style={{ color: 'var(--tessel-text-muted)' }}>
                        {idx + 2}/{sortedThread.length + 1} · @{bookmark.authorHandle}
                      </span>
                      <p className="text-sm leading-relaxed" style={{ color: 'var(--tessel-text-primary)' }}>
                        {reply.text}
                      </p>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}

            {/* External Article Link & On-Demand Reader Mode */}
            {bookmark.links.length > 0 && primaryLink ? (
              <section aria-label="External Article Reader" className="space-y-3 border-t pt-4" style={{ borderColor: 'var(--tessel-border-color)' }}>
                <div
                  className="p-3.5 border flex flex-wrap items-center justify-between gap-3"
                  style={{
                    borderRadius: 'var(--tessel-radius-control)',
                    borderColor: 'var(--tessel-border-color)',
                    backgroundColor: 'var(--tessel-bg-canvas)',
                  }}
                >
                  <div className="min-w-0 flex-1">
                    <p className="tessel-heading text-xs truncate">
                      {primaryLink.title ?? primaryLink.domain}
                    </p>
                    <p className="tessel-mono text-[11px] truncate" style={{ color: 'var(--tessel-text-muted)' }}>
                      {primaryLink.expandedUrl}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {cachedArticle && showReaderView ? (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleUnfurlUrl(primaryLink.expandedUrl, true)}
                          disabled={unfurlBusy}
                          aria-label="Refresh article reader"
                          className="tessel-pressable tessel-control px-2.5 py-1.5 text-xs inline-flex items-center gap-1 cursor-pointer"
                          style={{ backgroundColor: 'var(--tessel-bg-card)' }}
                        >
                          <RefreshCw className={`h-3 w-3 ${unfurlBusy ? 'animate-spin' : ''}`} />
                          Refresh
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowReaderView(false)}
                          className="tessel-pressable tessel-control px-2.5 py-1.5 text-xs cursor-pointer"
                          style={{ backgroundColor: 'var(--tessel-bg-card)' }}
                        >
                          Hide Reader
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        disabled={unfurlBusy}
                        onClick={() =>
                          cachedArticle
                            ? setShowReaderView(true)
                            : void handleUnfurlUrl(primaryLink.expandedUrl, false)
                        }
                        className="tessel-pressable tessel-control px-3 py-1.5 text-xs font-medium text-white inline-flex items-center gap-1.5 cursor-pointer"
                        style={{ backgroundColor: 'var(--tessel-accent)' }}
                      >
                        {unfurlBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <BookOpen className="h-3.5 w-3.5" />
                        )}
                        {unfurlBusy ? 'Unfurling…' : 'Reader Mode'}
                      </button>
                    )}
                  </div>
                </div>

                {unfurlError ? (
                  <p className="text-xs text-red-500">{unfurlError}</p>
                ) : null}

                {showReaderView && cachedArticle ? (
                  <article
                    data-testid="unfurled-article-view"
                    className="p-5 border space-y-4"
                    style={{
                      borderRadius: 'var(--tessel-radius-card)',
                      borderColor: 'var(--tessel-border-color)',
                      backgroundColor: 'var(--tessel-bg-card)',
                    }}
                  >
                    <div className="border-b pb-3 space-y-1" style={{ borderColor: 'var(--tessel-border-color)' }}>
                      <p className="tessel-mono text-[11px]" style={{ color: 'var(--tessel-accent)' }}>
                        {cachedArticle.siteName ?? primaryLink.domain} · {cachedArticle.readingTimeMin} min read
                      </p>
                      <h3 className="tessel-heading text-lg">{cachedArticle.title}</h3>
                      {cachedArticle.byline ? (
                        <p className="text-xs" style={{ color: 'var(--tessel-text-muted)' }}>
                          By {cachedArticle.byline}
                        </p>
                      ) : null}
                    </div>

                    {cachedArticle.heroImageUrl ? (
                      <img
                        src={cachedArticle.heroImageUrl}
                        alt={cachedArticle.title}
                        className="w-full max-h-60 object-cover rounded-lg"
                      />
                    ) : null}

                    <ReadableArticleBlocks markdown={cachedArticle.markdownContent} />
                  </article>
                ) : null}
              </section>
            ) : null}

            {/* Text Highlights & Margin Notes */}
            <div className="border-t pt-5" style={{ borderColor: 'var(--tessel-border-color)' }}>
              <HighlightPanel
                bookmarkId={bookmark.id}
                highlights={highlights}
                prefilledSelection={selectionExcerpt}
                defaultScope={
                  showReaderView ? 'article' : sortedThread.length > 0 ? 'thread' : 'tweet'
                }
                onClearPrefill={() => setSelectionExcerpt('')}
                onSaveHighlight={onUpsertHighlight}
                onDeleteHighlight={onDeleteHighlight}
              />
            </div>
          </div>
        </motion.aside>
      </div>

      {lightboxIndex !== null ? (
        <MediaLightbox
          items={bookmark.media}
          activeIndex={lightboxIndex}
          onChangeIndex={setLightboxIndex}
          onClose={() => setLightboxIndex(null)}
        />
      ) : null}
    </>
  );
}
