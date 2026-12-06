import { useEffect, useMemo, useState } from 'react';
import { createDemoDataset } from '@tessel/core';
import { motion } from 'motion/react';
import { Layers, Sparkles } from 'lucide-react';

import { getTesselBridge, type AppInfo } from './bridge/index.js';
import { IdentityProvider, useIdentity } from './theme/index.js';

function IdentityFoundationStage() {
  const bridge = useMemo(() => getTesselBridge(), []);
  const { activeIdentity, allIdentities, selectIdentity } = useIdentity();
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null);

  const demo = useMemo(() => createDemoDataset(), []);
  const previewBookmarks = useMemo(() => demo.bookmarks.slice(0, 4), [demo.bookmarks]);
  const topicLookup = useMemo(
    () => new Map(demo.topics.map((t) => [t.id, t])),
    [demo.topics],
  );

  useEffect(() => {
    let active = true;
    void bridge.getAppInfo().then((info) => {
      if (active) setAppInfo(info);
    });
    return () => {
      active = false;
    };
  }, [bridge]);

  return (
    <div className="tessel-canvas min-h-screen flex flex-col">
      <header className="tessel-sidebar tessel-drag-region border-b px-6 py-3 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3 tessel-no-drag">
          <span
            className="inline-flex h-8 w-8 items-center justify-center tessel-control"
            style={{
              backgroundColor: 'var(--tessel-accent-soft)',
              color: 'var(--tessel-accent)',
            }}
          >
            <Layers className="h-4 w-4" />
          </span>
          <div>
            <h1 className="tessel-heading text-base leading-tight">Tessel</h1>
            <p className="tessel-mono text-xs" style={{ color: 'var(--tessel-text-muted)' }}>
              {bridge.isNativeTauri ? 'Tauri Native' : 'Browser Preview'}
              {appInfo ? ` · v${appInfo.version} (${appInfo.platform})` : ''}
            </p>
          </div>
        </div>

        <nav
          aria-label="Visual Identity Switcher"
          className="tessel-no-drag flex flex-wrap items-center gap-2"
        >
          {allIdentities.map((identity) => {
            const isSelected = identity.id === activeIdentity.id;
            return (
              <button
                key={identity.id}
                type="button"
                onClick={() => void selectIdentity(identity.id)}
                className="tessel-pressable tessel-pill px-3.5 py-1.5 text-xs font-medium cursor-pointer"
                style={{
                  backgroundColor: isSelected ? 'var(--tessel-accent)' : 'var(--tessel-bg-card)',
                  color: isSelected ? '#ffffff' : 'var(--tessel-text-secondary)',
                  border: `1px solid ${isSelected ? 'var(--tessel-accent)' : 'var(--tessel-border-color)'}`,
                }}
              >
                {identity.name}
              </button>
            );
          })}
        </nav>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-6 py-8">
        <motion.section
          key={activeIdentity.id}
          initial={{ opacity: 0.72, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          className="mb-6 flex flex-wrap items-center justify-between gap-3"
        >
          <div>
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4" style={{ color: 'var(--tessel-accent)' }} />
              <h2 className="tessel-heading text-xl">{activeIdentity.name}</h2>
            </div>
            <p className="mt-1 text-sm" style={{ color: 'var(--tessel-text-secondary)' }}>
              {activeIdentity.description}
            </p>
          </div>
          <div className="tessel-mono text-xs flex flex-wrap gap-2" style={{ color: 'var(--tessel-text-muted)' }}>
            <span className="tessel-pill px-2.5 py-1" style={{ backgroundColor: 'var(--tessel-accent-soft)', color: 'var(--tessel-accent)' }}>
              {activeIdentity.layout.chromeStyle}
            </span>
            <span className="tessel-pill px-2.5 py-1" style={{ border: '1px solid var(--tessel-border-color)' }}>
              {activeIdentity.geometry.density}
            </span>
            <span className="tessel-pill px-2.5 py-1" style={{ border: '1px solid var(--tessel-border-color)' }}>
              {activeIdentity.motion.preset}
            </span>
          </div>
        </motion.section>

        <section
          className="grid grid-cols-1 md:grid-cols-2"
          style={{ gap: 'var(--tessel-grid-gap)' }}
        >
          {previewBookmarks.map((bookmark) => {
            const topic = bookmark.topicId ? topicLookup.get(bookmark.topicId) : undefined;
            return (
              <motion.article
                key={bookmark.id}
                layout
                className="tessel-card tessel-card-interactive flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold" style={{ color: 'var(--tessel-text-primary)' }}>
                      {bookmark.authorName}{' '}
                      <span className="tessel-mono font-normal" style={{ color: 'var(--tessel-text-muted)' }}>
                        @{bookmark.authorHandle}
                      </span>
                    </span>
                    {topic && activeIdentity.layout.showTopicColors ? (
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
                  <p className="mt-2.5 text-sm leading-relaxed" style={{ color: 'var(--tessel-text-secondary)' }}>
                    {bookmark.text}
                  </p>
                </div>

                <div className="tessel-mono flex items-center justify-between text-[11px]" style={{ color: 'var(--tessel-text-muted)' }}>
                  <span>{bookmark.contentType}</span>
                  <span>{bookmark.likeCount ?? 0} likes</span>
                </div>
              </motion.article>
            );
          })}
        </section>
      </main>
    </div>
  );
}

export function App() {
  return (
    <IdentityProvider>
      <IdentityFoundationStage />
    </IdentityProvider>
  );
}

export default App;
