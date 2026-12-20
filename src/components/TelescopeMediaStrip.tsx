import React, { useEffect, useState } from 'react';
import { Camera, Film, Maximize2, Play, X } from 'lucide-react';

export interface NasaMediaItem {
  nasaId: string;
  title: string;
  description: string;
  dateCreated: string;
  center: string;
  credit: string;
  mediaType: 'image' | 'video';
  thumbUrl: string;
}

const clientMediaCache = new Map<string, NasaMediaItem[]>();

interface TelescopeMediaStripProps {
  query: string;
  label?: string;
  includeVideo?: boolean;
  mediaMode?: 'image' | 'video' | 'all';
  limit?: number;
}

/**
 * Fetches and renders real NASA / Hubble / JWST / Chandra telescope observations and playable
 * mission MP4 videos via the cached `/api/nasa/media` server proxy.
 */
export const TelescopeMediaStrip: React.FC<TelescopeMediaStripProps> = ({
  query,
  label = 'Telescope Archive',
  includeVideo = false,
  mediaMode,
  limit = 3,
}) => {
  const [items, setItems] = useState<NasaMediaItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState<NasaMediaItem | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [videoLoading, setVideoLoading] = useState(false);
  const [brokenIds, setBrokenIds] = useState<Record<string, boolean>>({});
  const effectiveType = mediaMode ?? (includeVideo ? 'all' : 'image');

  useEffect(() => {
    const cleanQ = query.trim();
    if (!cleanQ) {
      setItems([]);
      return;
    }
    const cacheKey = `${cleanQ}|${effectiveType}|${limit}`;
    const cached = clientMediaCache.get(cacheKey);
    if (cached) {
      setItems(cached);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    const fetchDirectNasaMedia = async (): Promise<NasaMediaItem[]> => {
      const qs = new URLSearchParams({
        q: cleanQ,
        media_type: effectiveType === 'all' ? 'image,video' : effectiveType,
        page_size: String(limit),
      });
      const resp = await fetch(`https://images-api.nasa.gov/search?${qs.toString()}`);
      if (!resp.ok) return [];
      const json = (await resp.json()) as {
        collection?: {
          items?: Array<{
            data?: Array<Record<string, string | undefined>>;
            links?: Array<{ href?: string; rel?: string; render?: string }>;
          }>;
        };
      };
      const raw = Array.isArray(json?.collection?.items) ? json.collection.items : [];
      return raw
        .map((entry): NasaMediaItem | null => {
          const meta = entry.data?.[0];
          if (!meta?.nasa_id || !meta?.title) return null;
          const preview =
            entry.links?.find((l) => l.rel === 'preview' && l.href)?.href ??
            entry.links?.find((l) => l.render === 'image' && l.href)?.href ??
            null;
          if (!preview) return null;
          const safeThumb = preview.replace(/^http:\/\//i, 'https://');
          if (!safeThumb.startsWith('https://images-assets.nasa.gov/')) return null;
          const rawDesc = String(meta.description || '').replace(/<[^>]*>/g, '').trim();
          return {
            nasaId: String(meta.nasa_id),
            title: String(meta.title).trim(),
            description: rawDesc.length > 420 ? `${rawDesc.slice(0, 417)}...` : rawDesc,
            dateCreated: String(meta.date_created || '').slice(0, 10),
            center: String(meta.center || 'NASA'),
            credit: String(meta.secondary_creator || meta.photographer || `NASA / ${meta.center || 'Public Archive'}`),
            mediaType: meta.media_type === 'video' ? 'video' : 'image',
            thumbUrl: safeThumb,
          };
        })
        .filter((x): x is NasaMediaItem => x !== null)
        .slice(0, limit);
    };

    fetch(`/api/nasa/media?q=${encodeURIComponent(cleanQ)}&type=${effectiveType}&limit=${limit}`)
      .then(async (r) => {
        if (!r.ok) return fetchDirectNasaMedia();
        const data = (await r.json()) as { items?: NasaMediaItem[] } | null;
        const list = Array.isArray(data?.items) ? data.items : [];
        return list.length > 0 ? list : fetchDirectNasaMedia();
      })
      .catch(() => fetchDirectNasaMedia().catch(() => [] as NasaMediaItem[]))
      .then((list) => {
        if (cancelled) return;
        clientMediaCache.set(cacheKey, list);
        setItems(list);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [query, effectiveType, limit]);

  useEffect(() => {
    if (!active || active.mediaType !== 'video') {
      setVideoUrl(null);
      setVideoLoading(false);
      return;
    }
    let cancelled = false;
    setVideoLoading(true);
    setVideoUrl(null);
    const fetchDirectVideo = async (): Promise<string | null> => {
      const resp = await fetch(`https://images-api.nasa.gov/asset/${encodeURIComponent(active.nasaId)}`);
      if (!resp.ok) return null;
      const json = (await resp.json()) as { collection?: { items?: Array<{ href?: string }> } };
      const hrefs = (json?.collection?.items ?? [])
        .map((it) => (typeof it?.href === 'string' ? it.href.replace(/^http:\/\//i, 'https://') : ''))
        .filter((h) => h.startsWith('https://images-assets.nasa.gov/') && h.toLowerCase().endsWith('.mp4'));
      return (
        hrefs.find((h) => /~medium\.mp4$/i.test(h)) ??
        hrefs.find((h) => /~small\.mp4$/i.test(h)) ??
        hrefs[0] ??
        null
      );
    };

    fetch(`/api/nasa/video-src?nasaId=${encodeURIComponent(active.nasaId)}`)
      .then(async (r) => {
        if (!r.ok) return fetchDirectVideo();
        const data = (await r.json()) as { videoUrl?: string | null } | null;
        return data?.videoUrl ?? fetchDirectVideo();
      })
      .catch(() => fetchDirectVideo().catch(() => null))
      .then((url) => {
        if (!cancelled) setVideoUrl(url);
      })
      .finally(() => {
        if (!cancelled) setVideoLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [active]);

  const visibleItems = items.filter((it) => !brokenIds[it.nasaId]);

  if (!loading && visibleItems.length === 0) return null;

  return (
    <>
      <div className="border-t border-white/10 pt-2.5 space-y-2">
        <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-[0.14em] text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <Camera className="w-3 h-3 text-sky-400" />
            {label}
          </span>
          <span className="text-[9px] text-slate-500">NASA / STScI</span>
        </div>

        {loading ? (
          <div className="grid grid-cols-3 gap-1.5">
            {Array.from({ length: Math.min(3, limit) }).map((_, i) => (
              <div
                key={i}
                className="aspect-[4/3] rounded bg-white/[0.05] animate-pulse border border-white/10"
              />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-1.5">
            {visibleItems.slice(0, limit).map((item) => (
              <button
                key={item.nasaId}
                type="button"
                onClick={() => setActive(item)}
                title={item.title}
                className="group relative aspect-[4/3] rounded overflow-hidden border border-white/10 hover:border-sky-400/60 bg-black/60 transition-colors cursor-pointer focus:outline-none focus:ring-1 focus:ring-sky-400"
              >
                <img
                  src={item.thumbUrl}
                  alt={item.title}
                  loading="lazy"
                  onError={() =>
                    setBrokenIds((prev) => ({ ...prev, [item.nasaId]: true }))
                  }
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent opacity-80 group-hover:opacity-60 transition-opacity" />
                {item.mediaType === 'video' ? (
                  <span className="absolute inset-0 flex items-center justify-center">
                    <span className="w-6 h-6 rounded-full bg-black/70 border border-white/40 flex items-center justify-center">
                      <Play className="w-3 h-3 text-white fill-white ml-0.5" />
                    </span>
                  </span>
                ) : (
                  <Maximize2 className="w-3 h-3 text-white/80 absolute top-1 right-1 opacity-0 group-hover:opacity-100 transition-opacity" />
                )}
                <span className="absolute bottom-0.5 left-1 right-1 text-[8px] font-mono text-slate-200 truncate text-left">
                  {item.dateCreated ? item.dateCreated.slice(0, 4) : item.center}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      {active && (
        <div
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4 pointer-events-auto"
          onClick={() => setActive(null)}
        >
          <div
            className="w-full max-w-2xl glass-panel-elevated rounded-2xl overflow-hidden border border-white/15 text-slate-100 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 px-4 py-3 border-b border-white/10">
              <div className="min-w-0">
                <p className="text-[10px] font-mono uppercase tracking-[0.14em] text-sky-300 flex items-center gap-1.5">
                  {active.mediaType === 'video' ? (
                    <Film className="w-3 h-3" />
                  ) : (
                    <Camera className="w-3 h-3" />
                  )}
                  <span>
                    {active.center} · {active.dateCreated || 'Archive'} · ID {active.nasaId}
                  </span>
                </p>
                <h3 className="text-sm font-semibold text-white mt-0.5 leading-snug">
                  {active.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setActive(null)}
                aria-label="Close observation viewer"
                className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="bg-black flex items-center justify-center max-h-[58vh] overflow-hidden">
              {active.mediaType === 'video' ? (
                videoLoading ? (
                  <div className="py-20 text-xs font-mono text-slate-400">
                    Loading NASA MP4 stream...
                  </div>
                ) : videoUrl ? (
                  <video
                    src={videoUrl}
                    poster={active.thumbUrl}
                    controls
                    autoPlay
                    playsInline
                    className="w-full max-h-[58vh] object-contain"
                  />
                ) : (
                  <img
                    src={active.thumbUrl}
                    alt={active.title}
                    className="w-full max-h-[58vh] object-contain"
                  />
                )
              ) : (
                <img
                  src={active.thumbUrl}
                  alt={active.title}
                  className="w-full max-h-[58vh] object-contain"
                />
              )}
            </div>

            <div className="px-4 py-3 space-y-1.5 text-xs text-slate-300 border-t border-white/10">
              {active.description && (
                <p className="leading-relaxed line-clamp-4">{active.description}</p>
              )}
              <p className="text-[10px] font-mono text-slate-500">
                Credit: {active.credit}
              </p>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
