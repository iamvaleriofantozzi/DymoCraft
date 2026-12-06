import { useId, useMemo, useRef, useState } from "react";
import { Star } from "lucide-react";
import catalog from "../catalog/media.json";
import { useI18n } from "../i18n/I18nContext";
import type { Media } from "../layout/mediaGeometry";
import { rowWidth } from "../layout/resolveScene";
import { MediaOutline } from "./MediaOutline";

const STORAGE_KEY = "dymocraft:preferred-media";

function loadPreferred(): string[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

function savePreferred(ids: string[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // Ignore storage errors in restricted environments.
  }
}

function asMedia(item: typeof catalog[number]): Media | null {
  if (!item.widthUm || !item.heightUm || item.shape === "continuous") return null;
  return {
    id: item.id, widthUm: item.widthUm, heightUm: item.heightUm, columns: item.columns,
    columnGapUm: item.columnGapUm ?? 0, rowGapUm: item.rowGapUm ?? 0, shape: "rectangle",
  };
}

function Thumbnail({ media }: { media: Media }) {
  const width = rowWidth(media);
  const height = media.heightUm;
  const padding = Math.max(width, height) * 0.1;
  return <svg aria-hidden="true" width="54" height="44" viewBox={`${-padding} ${-padding} ${width + 2 * padding} ${height + 2 * padding}`}>
    {Array.from({ length: media.columns }, (_, column) => <g key={column} transform={`translate(${column * (media.widthUm + media.columnGapUm)} 0)`}>
      <MediaOutline media={media} fill="white" stroke="#7c879a" strokeWidth="1" vectorEffect="non-scaling-stroke"/>
    </g>)}
  </svg>;
}

const searchable = (text: string) => text.toLowerCase().replace(/\s*[×x]\s*(?=\d)/g, "x");

export function MediaPicker({ media, onChange }: { media: Media; onChange: (media: Media) => void }) {
  const { t, bcp47 } = useI18n();
  const mm = useMemo(() => new Intl.NumberFormat(bcp47, { maximumFractionDigits: 2 }), [bcp47]);
  function dimensions(item: Media) {
    return `${mm.format(item.widthUm / 1000)} × ${mm.format(item.heightUm / 1000)} mm${item.columns > 1 ? ` · ${t("media.columns", { count: item.columns })}` : ""}`;
  }
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [preferred, setPreferred] = useState<string[]>(loadPreferred);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();
  const current = catalog.find(item => item.id === media.id);
  const filter = searchable(query.trim()).split(/\s+/);
  function togglePreferred(mediaId: string) {
    setPreferred(prev => {
      const next = prev.includes(mediaId) ? prev.filter(item => item !== mediaId) : [...prev, mediaId];
      savePreferred(next);
      return next;
    });
  }
  const choices = catalog.map(item => ({ item, candidate: asMedia(item), isPreferred: preferred.includes(item.id) })).filter(({ item, candidate }) => {
    const search = searchable(`${item.id} ${item.names.join(" ")} ${(item.aliases ?? []).join(" ")} ${item.publishedSize} ${candidate ? dimensions(candidate) : ""}`);
    return filter.every(word => search.includes(word));
  }).sort((a, b) => Number(b.isPreferred) - Number(a.isPreferred) || Number(Boolean(b.candidate)) - Number(Boolean(a.candidate)));
  function select(next: Media) {
    onChange(next);
    setOpen(false);
    setQuery("");
    button.current?.focus();
  }
  return <div className="media-picker" onKeyDown={event => {
    if (event.key === "Escape" && open) { setOpen(false); button.current?.focus(); }
  }}>
    <span className="media-picker-label">{t("media.format")}</span>
    <button ref={button} className="media-card current-media" type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
      <Thumbnail media={media}/>
      <span><strong>{current?.names[0] ?? t("media.custom")}</strong><small>{dimensions(media)}{current ? ` · ${current.id}` : ""}</small></span>
      <span className="media-card-action">{t("media.change")}</span>
    </button>
    {open && <div id={id} className="media-choices">
      <input type="search" aria-label={t("media.searchAria")} autoFocus placeholder={t("media.searchPlaceholder")} value={query} onChange={event => setQuery(event.target.value)}/>
      <div className="media-results">
        {!query.trim() && <button className="media-card" type="button" onClick={() => select({ ...media, id: "custom" })}>
          <Thumbnail media={media}/><span><strong>{t("media.custom")}</strong><small>{t("media.customHint")}</small></span>
        </button>}
        {choices.map(({ item, candidate, isPreferred }) => <div key={item.id} className="media-row">
          <button className="media-card" type="button" disabled={!candidate} aria-pressed={item.id === media.id} onClick={() => candidate && select(candidate)}>
            {candidate ? <Thumbnail media={candidate}/> : <span aria-hidden="true" className="media-unavailable">—</span>}
            <span><strong>{item.names[0]}</strong><small>{candidate ? dimensions(candidate) : item.publishedSize} · {item.id}</small>
              {!candidate && <small>{t("media.profileUnconfigured")}</small>}</span>
          </button>
          <button type="button" className={`media-star${isPreferred ? " active" : ""}`} aria-pressed={isPreferred}
            title={isPreferred ? t("media.removeFavorite") : t("media.addFavorite")}
            aria-label={isPreferred ? t("media.removeFavoriteAria", { name: item.names[0] }) : t("media.addFavoriteAria", { name: item.names[0] })}
            onClick={() => togglePreferred(item.id)}>
            <Star size={14} fill={isPreferred ? "currentColor" : "none"}/>
          </button>
        </div>)}
        {!choices.length && query.trim() && <small role="status">{t("media.noResults")}</small>}
      </div>
    </div>}
  </div>;
}
