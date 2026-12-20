import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { ExternalLink, X } from 'lucide-react';
import { STELLAR_ASSET_MANIFEST } from '../astronomy/assetManifest';
import { UNIFIED_CREDITS_REGISTRY } from '../astronomy/creditsRegistry';
import { ESCAPE_PRIORITY, registerEscapeHandler } from '../hooks/escapeStack';
import { MODAL_BACKDROP_MOTION, MODAL_PANEL_MOTION } from '../utils/panelMotion';

interface CreditsModalProps {
  open: boolean;
  onClose: () => void;
}

export const CreditsModal: React.FC<CreditsModalProps> = ({ open, onClose }) => {
  const [tab, setTab] = useState<'assets' | 'catalogs'>('assets');
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const prevFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusableSelector =
      'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
    const root = dialogRef.current;
    const initialList = root ? Array.from(root.querySelectorAll<HTMLElement>(focusableSelector)) : [];
    initialList[0]?.focus({ preventScroll: true });

    const offEsc = registerEscapeHandler('credits-modal', ESCAPE_PRIORITY.MODAL, () => {
      onClose();
      return true;
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Tab' && root) {
        const items = Array.from(root.querySelectorAll<HTMLElement>(focusableSelector));
        if (items.length === 0) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      offEsc();
      window.removeEventListener('keydown', onKeyDown, true);
      prevFocused?.focus({ preventScroll: true });
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <motion.div
      {...MODAL_BACKDROP_MOTION}
      role="dialog"
      aria-modal="true"
      aria-labelledby="credits-modal-title"
      data-testid="credits-modal"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/35 backdrop-blur-md"
      onClick={onClose}
    >
      <motion.div
        ref={dialogRef}
        {...MODAL_PANEL_MOTION}
        className="w-full max-w-2xl rounded-2xl glass-panel-elevated overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
          <div>
            <h2
              id="credits-modal-title"
              className="font-display text-base font-semibold text-slate-100"
            >
              Mission Data, 3D Models &amp; Asset Credits
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Verified CC0, CC BY 4.0, CC BY-SA 4.0 (HYG), and public-domain models, textures, and observational references.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close credits"
            data-testid="credits-close-btn"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/80 transition-colors focus-visible:outline-2 focus-visible:outline-sky-400"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex items-center gap-2 px-5 py-2.5 border-b border-slate-800 bg-[#070B14]">
          <button
            type="button"
            onClick={() => setTab('assets')}
            className={`px-3 py-1 rounded-md text-xs font-mono border transition-colors ${
              tab === 'assets'
                ? 'bg-sky-500/20 text-sky-200 border-sky-400/50'
                : 'bg-[#0B1220] text-slate-400 border-slate-800 hover:text-slate-200'
            }`}
          >
            Stellar Asset Manifest ({STELLAR_ASSET_MANIFEST.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('catalogs')}
            className={`px-3 py-1 rounded-md text-xs font-mono border transition-colors ${
              tab === 'catalogs'
                ? 'bg-sky-500/20 text-sky-200 border-sky-400/50'
                : 'bg-[#0B1220] text-slate-400 border-slate-800 hover:text-slate-200'
            }`}
          >
            Unified Credits &amp; DOIs ({UNIFIED_CREDITS_REGISTRY.length})
          </button>
        </div>

        <div className="divide-y divide-slate-800/80 max-h-[64vh] overflow-y-auto px-5 py-2 helios-scroll">
          {tab === 'assets'
            ? STELLAR_ASSET_MANIFEST.map((asset) => (
                <div key={asset.id} className="py-3.5 space-y-1.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded border border-slate-700 bg-[#070B14] text-slate-300">
                          {asset.kind}
                        </span>
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded border border-emerald-500/35 bg-emerald-500/10 text-emerald-300">
                          {asset.license}
                        </span>
                        {asset.optional && (
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded border border-slate-700 text-slate-400">
                            optional
                          </span>
                        )}
                      </div>
                      <h3 className="text-xs font-semibold text-slate-100 mt-1">
                        {asset.targetName} — {asset.name}
                      </h3>
                      <p className="text-[11px] text-sky-300 mt-0.5">{asset.author}</p>
                    </div>
                    <a
                      href={asset.sourceUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-700 bg-[#0D1322] text-[11px] font-medium text-slate-200 hover:text-white hover:border-sky-400/50 transition-colors shrink-0"
                    >
                      <span>Source</span>
                      <ExternalLink className="w-3 h-3" aria-hidden="true" />
                    </a>
                  </div>
                  {asset.localPath && (
                    <p className="text-[10px] font-mono text-amber-200/90 bg-[#070B14] border border-slate-800 rounded px-2 py-1 break-all">
                      Local path: {asset.localPath}
                      {asset.optional8kLocalPath ? `  (8K: ${asset.optional8kLocalPath})` : ''}
                    </p>
                  )}
                  <p className="text-[11px] text-slate-400 leading-relaxed">{asset.notes}</p>
                </div>
              ))
            : UNIFIED_CREDITS_REGISTRY.map((item) => (
                <div key={item.id} className="py-3.5 space-y-1">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 mb-1">
                        <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded border border-slate-700 bg-[#070B14] text-slate-300">
                          {item.category}
                        </span>
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded border border-emerald-500/35 bg-emerald-500/10 text-emerald-300">
                          {item.license}
                        </span>
                      </div>
                      <h3 className="text-xs font-semibold text-slate-100 uppercase tracking-wider">
                        {item.title}
                      </h3>
                      <p className="text-xs text-sky-300 mt-0.5">{item.source}</p>
                      <p className="text-[11px] text-slate-400 mt-0.5">{item.author}</p>
                    </div>
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-700 bg-[#0D1322] text-[11px] font-medium text-slate-200 hover:text-white hover:border-sky-400/50 transition-colors shrink-0"
                    >
                      <span>Source</span>
                      <ExternalLink className="w-3 h-3" aria-hidden="true" />
                    </a>
                  </div>
                  <p className="text-xs text-slate-400 leading-relaxed">{item.details}</p>
                  {item.disclosure && (
                    <p className="text-[11px] font-mono text-amber-200/90 bg-[#070B14] border border-amber-500/30 rounded px-2 py-1">
                      {item.disclosure}
                    </p>
                  )}
                  {item.copyrightNotice && (
                    <p className="text-[10.5px] font-mono text-slate-300/90 bg-[#070B14] border border-slate-800 rounded px-2 py-1">
                      {item.copyrightNotice}
                    </p>
                  )}
                </div>
              ))}
        </div>

        <div className="flex items-center justify-between px-5 py-3 border-t border-slate-800 bg-[#070B14] text-[11px] text-slate-400">
          <span>Missing local assets automatically fall back to physics-driven shaders.</span>
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-100 font-medium transition-colors"
          >
            Done
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
};
