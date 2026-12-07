import { useEffect, useState } from 'react';
import {
  parseIdentityPackJson,
  serializeIdentityPack,
  validateCustomCss,
  type IdentityPack,
} from '@tessel/core';

export interface RawCodeTabProps {
  pack: IdentityPack;
  onApplyPack: (nextPack: IdentityPack) => void;
}

export function RawCodeTab({ pack, onApplyPack }: RawCodeTabProps) {
  const [jsonText, setJsonText] = useState(() => serializeIdentityPack(pack));
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [cssText, setCssText] = useState(() => pack.customCss ?? '');
  const [cssError, setCssError] = useState<string | null>(null);

  useEffect(() => {
    setJsonText(serializeIdentityPack(pack));
    setJsonError(null);
    setCssText(pack.customCss ?? '');
    setCssError(null);
  }, [pack]);

  const handleApplyJson = () => {
    try {
      const parsed = parseIdentityPackJson(jsonText);
      setJsonError(null);
      onApplyPack(parsed);
    } catch (err) {
      setJsonError(err instanceof Error ? err.message : 'Invalid IdentityPack JSON');
    }
  };

  const handleCssChange = (nextCss: string) => {
    setCssText(nextCss);
    if (!nextCss.trim()) {
      setCssError(null);
      const { customCss: _removed, ...rest } = pack;
      onApplyPack(rest);
      return;
    }

    const check = validateCustomCss(nextCss);
    if (!check.ok) {
      setCssError(check.reason);
      return;
    }

    setCssError(null);
    onApplyPack({ ...pack, customCss: check.css });
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Scoped CSS override */}
      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="theme-custom-css-editor"
            className="text-xs font-medium"
            style={{ color: 'var(--tessel-text-primary)' }}
          >
            Scoped Custom CSS
          </label>
          <span className="tessel-mono text-[10px]" style={{ color: 'var(--tessel-text-muted)' }}>
            Applied live to document · blocks @import / url()
          </span>
        </div>
        <textarea
          id="theme-custom-css-editor"
          rows={5}
          spellCheck={false}
          placeholder={`.tessel-card {\n  letter-spacing: 0.01em;\n}`}
          value={cssText}
          onChange={(e) => handleCssChange(e.target.value)}
          className="tessel-control w-full p-2.5 tessel-mono text-[11px] outline-none resize-y"
          style={{
            backgroundColor: 'var(--tessel-bg-card)',
            color: 'var(--tessel-text-primary)',
            borderColor: cssError ? '#ef4444' : 'var(--tessel-border-color)',
          }}
        />
        {cssError ? (
          <p role="alert" className="text-xs" style={{ color: '#ef4444' }}>
            {cssError}
          </p>
        ) : null}
      </section>

      {/* Full IdentityPack JSON manifest */}
      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="theme-pack-json-editor"
            className="text-xs font-medium"
            style={{ color: 'var(--tessel-text-primary)' }}
          >
            IdentityPack JSON Manifest
          </label>
          <button
            type="button"
            onClick={handleApplyJson}
            className="tessel-pressable tessel-control px-2.5 py-1 text-[11px] font-medium cursor-pointer"
            style={{
              backgroundColor: 'var(--tessel-accent-soft)',
              color: 'var(--tessel-accent)',
            }}
          >
            Apply JSON
          </button>
        </div>
        <textarea
          id="theme-pack-json-editor"
          rows={12}
          spellCheck={false}
          value={jsonText}
          onChange={(e) => setJsonText(e.target.value)}
          className="tessel-control w-full p-2.5 tessel-mono text-[11px] outline-none resize-y"
          style={{
            backgroundColor: 'var(--tessel-bg-card)',
            color: 'var(--tessel-text-primary)',
            borderColor: jsonError ? '#ef4444' : 'var(--tessel-border-color)',
          }}
        />
        {jsonError ? (
          <p role="alert" className="text-xs" style={{ color: '#ef4444' }}>
            {jsonError}
          </p>
        ) : null}
      </section>
    </div>
  );
}
