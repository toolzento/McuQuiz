import React, { useMemo } from 'react';
import { buildAdsterraSrcDoc, parseAdsterraBanner } from '../lib/adsterra.ts';
import type { AdPageKey, AdsterraSlot } from '../lib/types.ts';

interface Props {
  slot?: AdsterraSlot;
  page?: AdPageKey;
  compact?: boolean;
}

/**
 * Renders configured Adsterra banners inside a strictly sandboxed iframe
 * constructed solely from validated {key, width, height, scriptSrc} values.
 * Never prints raw script text onto the page or executes unsanitized HTML.
 */
export const AdSlotBanner: React.FC<Props> = ({ slot, page, compact = false }) => {
  const banner = useMemo(() => parseAdsterraBanner(slot?.zone_id), [slot?.zone_id]);
  const srcDoc = useMemo(() => (banner ? buildAdsterraSrcDoc(banner) : ''), [banner]);

  if (!slot || !slot.is_enabled) return null;
  if (page && Array.isArray(slot.target_pages) && slot.target_pages.length > 0 && !slot.target_pages.includes(page)) {
    return null;
  }

  if (banner) {
    return (
      <aside
        aria-label={`Sponsored slot ${slot.name}`}
        data-adsterra-zone={banner.key}
        data-adsterra-format={`${banner.width}x${banner.height}`}
        className="w-full overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0C1322] px-3 py-2.5"
      >
        <p className="mb-1.5 text-center text-[10px] font-medium uppercase tracking-wider text-slate-500">
          Sponsored
        </p>
        <div className="flex w-full justify-center overflow-x-auto">
          <iframe
            title={`Advertisement - ${slot.name}`}
            srcDoc={srcDoc}
            width={banner.width}
            height={banner.height}
            loading="lazy"
            scrolling="no"
            sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
            referrerPolicy="no-referrer-when-downgrade"
            className="block max-w-full border-0 bg-transparent"
            style={{ width: `${banner.width}px`, height: `${banner.height}px` }}
          />
        </div>
      </aside>
    );
  }

  const hasRawCode = /[<>]/.test(slot.zone_id || '');
  const safeZoneLabel = hasRawCode
    ? 'Invalid banner snippet'
    : slot.zone_id
      ? `Zone ${slot.zone_id}`
      : 'Ready for Zone ID';

  return (
    <aside
      aria-label={`Sponsored slot ${slot.name}`}
      data-adsterra-format={slot.format}
      className={`flex w-full items-center justify-between gap-4 overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0C1322] ${
        compact ? 'px-4 py-3 text-xs' : 'px-5 py-4 text-sm'
      }`}
    >
      <div className="min-w-0">
        <p className="text-[11px] font-medium text-slate-500">
          Sponsored · {slot.format}
        </p>
        <p className="mt-0.5 truncate font-medium text-slate-300">{slot.name}</p>
      </div>
      <span className="shrink-0 truncate font-mono text-[11px] text-slate-500 tabular-nums">
        {safeZoneLabel}
      </span>
    </aside>
  );
};
