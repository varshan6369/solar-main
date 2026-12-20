import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { RIGHT_DRAWER_MOTION } from '../utils/panelMotion';
import {
  Bookmark,
  Check,
  Compass,
  LogIn,
  LogOut,
  Play,
  Plus,
  Share2,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import {
  auth,
  googleProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from '../firebase';
import {
  CustomTour,
  loadBookmarks,
  loadTours,
  removeBookmark,
  removeTour,
  saveBookmark,
  SavedBookmark,
  saveTour,
  TourStop,
} from '../services/observatoryLibrary';

interface BookmarksDrawerProps {
  open: boolean;
  currentTier: string;
  currentTargetId: string | null;
  currentLabel: string;
  currentEpochJd: number;
  currentSurfaceBodyName: string | null;
  currentSurfaceMode: 'orbit' | 'surface' | 'none';
  activeTourId: string | null;
  onClose: () => void;
  onJumpBookmark: (bm: Pick<SavedBookmark, 'tier' | 'targetId' | 'epochJd' | 'surfaceBodyName' | 'surfaceMode'>) => void;
  onPlayTour: (tour: CustomTour) => void;
  onStopTour: () => void;
}

function jdToShortDate(jd: number): string {
  const ms = (jd - 2440587.5) * 86_400_000;
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return `JD ${jd.toFixed(1)}`;
  return d.toISOString().slice(0, 10);
}

export const BookmarksDrawer: React.FC<BookmarksDrawerProps> = ({
  open,
  currentTier,
  currentTargetId,
  currentLabel,
  currentEpochJd,
  currentSurfaceBodyName,
  currentSurfaceMode,
  activeTourId,
  onClose,
  onJumpBookmark,
  onPlayTour,
  onStopTour,
}) => {
  const [user, setUser] = useState<User | null>(auth.currentUser);
  const [tab, setTab] = useState<'bookmarks' | 'tours'>('bookmarks');
  const [bookmarks, setBookmarks] = useState<SavedBookmark[]>([]);
  const [tours, setTours] = useState<CustomTour[]>([]);
  const [loading, setLoading] = useState(false);
  const [titleInput, setTitleInput] = useState('');
  const [noteInput, setNoteInput] = useState('');
  const [tourTitle, setTourTitle] = useState('');
  const [tourPublic, setTourPublic] = useState(true);
  const [draftStops, setDraftStops] = useState<TourStop[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setErrorMsg(null);
    void Promise.all([loadBookmarks(), loadTours()])
      .then(([bms, trs]) => {
        if (cancelled) return;
        setBookmarks(bms);
        setTours(trs);
      })
      .catch(() => {
        if (!cancelled) setErrorMsg('Unable to sync library right now.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, user]);

  if (!open) return null;

  const handleSignIn = async () => {
    setErrorMsg(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
      if (code === 'auth/unauthorized-domain') {
        const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
        setErrorMsg(
          `Google Sign-In requires "${host}" to be listed under Firebase Authentication -> Authorized domains. Local browser bookmarks and tours continue working below.`
        );
      } else if (code === 'auth/popup-blocked') {
        setErrorMsg(
          'Sign-in popup was blocked by your browser. Allow popups for this site to enable cloud sync, or keep using local browser saves.'
        );
      } else {
        setErrorMsg('Sign-in was canceled or unavailable. Local browser bookmarks and tours remain active.');
      }
    }
  };

  const handleSaveCurrentBookmark = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    try {
      const created = await saveBookmark({
        title: titleInput.trim() || currentLabel || 'Saved Viewpoint',
        note: noteInput.trim(),
        tier: currentTier,
        targetId: currentTargetId,
        epochJd: currentEpochJd,
        surfaceBodyName: currentSurfaceBodyName,
        surfaceMode: currentSurfaceMode,
      });
      setBookmarks((prev) => [created, ...prev]);
      setTitleInput('');
      setNoteInput('');
    } catch {
      setErrorMsg('Could not save bookmark.');
    }
  };

  const handleDeleteBookmark = async (id: string) => {
    try {
      await removeBookmark(id);
      setBookmarks((prev) => prev.filter((b) => b.id !== id));
    } catch {
      setErrorMsg('Could not delete bookmark.');
    }
  };

  const addStopFromCurrent = () => {
    const stop: TourStop = {
      id: `stop_${Date.now().toString(36)}`,
      title: currentLabel || currentTier,
      caption: '',
      tier: currentTier,
      targetId: currentTargetId,
      epochJd: currentEpochJd,
      surfaceBodyName: currentSurfaceBodyName,
      surfaceMode: currentSurfaceMode,
      dwellSec: 7,
    };
    setDraftStops((prev) => [...prev, stop].slice(0, 20));
  };

  const addStopFromBookmark = (bm: SavedBookmark) => {
    const stop: TourStop = {
      id: `stop_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      title: bm.title,
      caption: bm.note,
      tier: bm.tier,
      targetId: bm.targetId,
      epochJd: bm.epochJd,
      surfaceBodyName: bm.surfaceBodyName,
      surfaceMode: bm.surfaceMode,
      dwellSec: 7,
    };
    setDraftStops((prev) => [...prev, stop].slice(0, 20));
    setTab('tours');
  };

  const handleSaveTour = async (e: React.FormEvent) => {
    e.preventDefault();
    if (draftStops.length === 0) return;
    setErrorMsg(null);
    try {
      const saved = await saveTour({
        title: tourTitle.trim() || `Observatory Tour (${draftStops.length} stops)`,
        description: `${draftStops.length} viewpoints`,
        isPublic: Boolean(user && tourPublic),
        stops: draftStops,
      });
      setTours((prev) => [saved, ...prev.filter((t) => t.id !== saved.id)]);
      setTourTitle('');
      setDraftStops([]);
    } catch {
      setErrorMsg('Could not save tour.');
    }
  };

  const handleDeleteTour = async (id: string) => {
    try {
      await removeTour(id);
      setTours((prev) => prev.filter((t) => t.id !== id));
    } catch {
      setErrorMsg('Could not delete tour.');
    }
  };

  const handleShareTour = async (tour: CustomTour) => {
    if (!tour.isPublic) return;
    const url = new URL(window.location.href);
    url.searchParams.set('tour', tour.id);
    try {
      await navigator.clipboard.writeText(url.toString());
      setCopiedId(tour.id);
      window.setTimeout(() => setCopiedId(null), 2000);
    } catch {
      setCopiedId(null);
    }
  };

  return (
    <motion.aside
      {...RIGHT_DRAWER_MOTION}
      aria-label="Saved Bookmarks and Custom Tours"
      className="fixed top-[66px] right-3 sm:right-5 bottom-4 w-[min(400px,calc(100vw-24px))] z-30 flex flex-col rounded-2xl border border-white/12 bg-[#090e1a]/92 text-slate-100 shadow-2xl overflow-hidden"
    >
      <div className="flex items-start justify-between gap-3 px-4 pt-4 pb-3 border-b border-white/10">
        <div className="min-w-0">
          <h2 className="font-display text-base font-semibold tracking-tight text-white">
            Bookmarks &amp; Tours
          </h2>
          <p className="text-[11px] text-slate-400 mt-0.5 truncate">
            {user
              ? `Cloud synced · ${user.displayName || user.email || 'Signed in'}`
              : 'Saved locally in this browser · Sign in to sync across devices'}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close bookmarks drawer"
          className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="px-4 py-2 border-b border-white/10 flex items-center justify-between gap-2 bg-white/[0.02]">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setTab('bookmarks')}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-medium cursor-pointer transition-colors ${
              tab === 'bookmarks'
                ? 'bg-sky-400/20 text-sky-100 border border-sky-400/40'
                : 'text-slate-400 hover:text-white border border-transparent'
            }`}
          >
            Bookmarks ({bookmarks.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('tours')}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-medium cursor-pointer transition-colors ${
              tab === 'tours'
                ? 'bg-sky-400/20 text-sky-100 border border-sky-400/40'
                : 'text-slate-400 hover:text-white border border-transparent'
            }`}
          >
            Tours ({tours.length})
          </button>
        </div>
        {user ? (
          <button
            type="button"
            onClick={() => void signOut(auth)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <LogOut className="w-3 h-3" aria-hidden="true" />
            <span>Sign out</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void handleSignIn()}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-400/15 hover:bg-sky-400/25 border border-sky-400/35 text-[11px] font-medium text-sky-100 cursor-pointer"
          >
            <LogIn className="w-3 h-3" aria-hidden="true" />
            <span>Cloud Sync</span>
          </button>
        )}
      </div>

      {errorMsg && (
        <div className="mx-4 mt-3 px-3 py-2 rounded-lg bg-amber-500/12 border border-amber-400/30 text-[11px] text-amber-200">
          {errorMsg}
        </div>
      )}

      {tab === 'bookmarks' ? (
        <div className="flex-1 flex flex-col min-h-0">
          <form onSubmit={handleSaveCurrentBookmark} className="p-4 space-y-2 border-b border-white/10">
            <div className="text-[11px] text-slate-400 truncate">
              Capture: <span className="text-slate-200">{currentLabel}</span> ·{' '}
              <span className="font-mono tabular-nums">{jdToShortDate(currentEpochJd)}</span>
            </div>
            <input
              type="text"
              maxLength={80}
              value={titleInput}
              onChange={(e) => setTitleInput(e.target.value)}
              placeholder={`Title (default: ${currentLabel})`}
              className="w-full px-3 py-1.5 rounded-lg bg-white/[0.05] border border-white/10 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400/70"
            />
            <div className="flex items-center gap-2">
              <input
                type="text"
                maxLength={200}
                value={noteInput}
                onChange={(e) => setNoteInput(e.target.value)}
                placeholder="Optional observer note"
                className="flex-1 px-3 py-1.5 rounded-lg bg-white/[0.05] border border-white/10 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400/70"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-sky-400 hover:bg-sky-300 text-slate-950 font-semibold text-xs cursor-pointer shrink-0"
              >
                <Bookmark className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Save</span>
              </button>
            </div>
          </form>

          <div className="flex-1 overflow-y-auto helios-scroll divide-y divide-white/[0.07]">
            {loading ? (
              <div className="p-6 text-center text-xs text-slate-400">Loading viewpoints…</div>
            ) : bookmarks.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">
                No saved viewpoints yet. Capture any planet, star, eclipse, or surface vista above.
              </div>
            ) : (
              bookmarks.map((bm) => (
                <div key={bm.id} className="px-4 py-3 flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-white truncate">{bm.title}</div>
                    <div className="text-[10px] font-mono tabular-nums text-slate-400 mt-0.5">
                      {bm.surfaceBodyName
                        ? `${bm.surfaceBodyName} (${bm.surfaceMode})`
                        : bm.tier}{' '}
                      · {jdToShortDate(bm.epochJd)}
                    </div>
                    {bm.note && (
                      <div className="text-[11px] text-slate-300/90 mt-1 line-clamp-2">
                        {bm.note}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onJumpBookmark(bm)}
                      title="Jump to viewpoint"
                      className="p-1.5 rounded-lg bg-white/[0.06] hover:bg-sky-400/20 text-slate-200 hover:text-sky-100 cursor-pointer"
                    >
                      <Compass className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => addStopFromBookmark(bm)}
                      title="Add to draft tour"
                      className="p-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-slate-300 hover:text-white cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteBookmark(bm.id)}
                      title="Delete bookmark"
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-300 hover:bg-rose-500/15 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      ) : (
        <div className="flex-1 flex flex-col min-h-0">
          <form onSubmit={handleSaveTour} className="p-4 space-y-2.5 border-b border-white/10">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-200">
                Tour Builder ({draftStops.length} stops)
              </span>
              <button
                type="button"
                onClick={addStopFromCurrent}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/[0.07] hover:bg-white/[0.14] text-[11px] text-sky-200 cursor-pointer"
              >
                <Plus className="w-3 h-3" aria-hidden="true" />
                <span>Add Current View</span>
              </button>
            </div>

            {draftStops.length > 0 && (
              <div className="max-h-28 overflow-y-auto helios-scroll space-y-1 text-[11px]">
                {draftStops.map((s, idx) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-white/[0.04]"
                  >
                    <span className="truncate text-slate-200">
                      <span className="font-mono text-slate-500 mr-1.5">{idx + 1}.</span>
                      {s.title}
                    </span>
                    <button
                      type="button"
                      onClick={() => setDraftStops((prev) => prev.filter((x) => x.id !== s.id))}
                      className="text-slate-400 hover:text-rose-300 cursor-pointer"
                      aria-label={`Remove stop ${s.title}`}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <input
              type="text"
              maxLength={80}
              value={tourTitle}
              onChange={(e) => setTourTitle(e.target.value)}
              placeholder="Tour name (e.g. Solar Eclipses & Gas Giants)"
              className="w-full px-3 py-1.5 rounded-lg bg-white/[0.05] border border-white/10 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400/70"
            />
            <div className="flex items-center justify-between gap-2">
              {user ? (
                <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={tourPublic}
                    onChange={(e) => setTourPublic(e.target.checked)}
                    className="accent-sky-400"
                  />
                  <span>Shareable link</span>
                </label>
              ) : (
                <span className="text-[10px] text-slate-500">Sign in to share tour links</span>
              )}
              <button
                type="submit"
                disabled={draftStops.length === 0}
                className="px-3 py-1.5 rounded-lg bg-sky-400 hover:bg-sky-300 disabled:opacity-40 text-slate-950 font-semibold text-xs cursor-pointer"
              >
                Save Tour
              </button>
            </div>
          </form>

          <div className="flex-1 overflow-y-auto helios-scroll divide-y divide-white/[0.07]">
            {tours.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">
                Add 2 or more viewpoints above (or press + on any bookmark) to build an automated tour.
              </div>
            ) : (
              tours.map((t) => {
                const isPlaying = activeTourId === t.id;
                return (
                  <div key={t.id} className="px-4 py-3 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-white truncate">{t.title}</div>
                      <div className="text-[10px] font-mono text-slate-400 mt-0.5">
                        {t.stops.length} stops · {t.isPublic ? 'Shareable' : 'Private'}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => (isPlaying ? onStopTour() : onPlayTour(t))}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium cursor-pointer ${
                          isPlaying
                            ? 'bg-rose-500/20 text-rose-200 border border-rose-400/40'
                            : 'bg-sky-400/18 text-sky-100 border border-sky-400/40 hover:bg-sky-400/28'
                        }`}
                      >
                        {isPlaying ? (
                          <>
                            <Square className="w-3 h-3" aria-hidden="true" />
                            <span>Stop</span>
                          </>
                        ) : (
                          <>
                            <Play className="w-3 h-3" aria-hidden="true" />
                            <span>Play</span>
                          </>
                        )}
                      </button>
                      {t.isPublic && (
                        <button
                          type="button"
                          onClick={() => void handleShareTour(t)}
                          title="Copy shareable tour link"
                          className="p-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 cursor-pointer"
                        >
                          {copiedId === t.id ? (
                            <Check className="w-3.5 h-3.5 text-emerald-300" aria-hidden="true" />
                          ) : (
                            <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleDeleteTour(t.id)}
                        title="Delete tour"
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-300 hover:bg-rose-500/15 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </motion.aside>
  );
};
