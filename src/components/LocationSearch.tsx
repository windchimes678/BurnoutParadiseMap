import React, { useEffect, useMemo, useRef, useState } from 'react';
import { MapPin, Navigation2, Search, X } from 'lucide-react';
import { DISTRICTS, DISTRICT_LABELS } from '../data/paradiseBasemap';
import { PARADISE_POIS, POI_CATEGORY_META } from '../data/paradisePOIs';
import { ROAD_LABEL_ANCHORS } from '../data/paradiseRoadData';
import { DriveTheme, MapPOI } from '../types/navigation';
import { resolveDistrictAt } from '../utils/mapLookup';

export interface SearchableLocation {
  id: string;
  kind: 'poi' | 'street' | 'district';
  name: string;
  subtitle: string;
  x: number;
  z: number;
  zoom: number;
  colorLight: string;
  colorDark: string;
  poi?: MapPOI;
  searchKey: string;
}

interface LocationSearchProps {
  theme: DriveTheme;
  onSelect: (loc: SearchableLocation) => void;
}

export const LocationSearch: React.FC<LocationSearchProps> = ({ theme, onSelect }) => {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const catalog = useMemo<SearchableLocation[]>(() => {
    const items: SearchableLocation[] = [];

    for (const poi of PARADISE_POIS) {
      const meta = POI_CATEGORY_META[poi.type];
      const districtLabel = DISTRICT_LABELS[poi.district];
      items.push({
        id: `poi_${poi.id}`,
        kind: 'poi',
        name: poi.name,
        subtitle: `${meta.label} · ${poi.streetName} · ${districtLabel}`,
        x: poi.x,
        z: poi.z,
        zoom: 0.5,
        colorLight: meta.colorLight,
        colorDark: meta.colorDark,
        poi,
        searchKey: `${poi.name} ${meta.label} ${poi.streetName} ${districtLabel} ${poi.hint}`.toLowerCase(),
      });
    }

    const seenStreets = new Set<string>();
    for (const anchor of ROAD_LABEL_ANCHORS) {
      const key = anchor.name.toLowerCase();
      if (seenStreets.has(key)) continue;
      seenStreets.add(key);
      const distId = resolveDistrictAt(anchor.x, anchor.z);
      const distName = DISTRICT_LABELS[distId];
      items.push({
        id: `st_${anchor.name}`,
        kind: 'street',
        name: anchor.name,
        subtitle: `Street · ${distName}`,
        x: anchor.x,
        z: anchor.z,
        zoom: 0.42,
        colorLight: '#5F6368',
        colorDark: '#9AA1AD',
        searchKey: `${anchor.name} street ${distName}`.toLowerCase(),
      });
    }

    for (const d of DISTRICTS) {
      items.push({
        id: `dist_${d.id}`,
        kind: 'district',
        name: d.name,
        subtitle: 'District',
        x: d.labelX,
        z: d.labelZ,
        zoom: 0.19,
        colorLight: '#1A73E8',
        colorDark: '#8AB4F8',
        searchKey: `${d.name} district area`.toLowerCase(),
      });
    }

    return items;
  }, []);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      return catalog.filter((item) => item.kind === 'poi' && item.poi?.type === 'landmark').slice(0, 8);
    }
    const tokens = q.split(/\s+/).filter(Boolean);
    const scored: Array<{ item: SearchableLocation; score: number }> = [];

    for (const item of catalog) {
      const nameLow = item.name.toLowerCase();
      if (!tokens.every((t) => item.searchKey.includes(t))) continue;
      let score = 0;
      if (nameLow === q) score += 100;
      else if (nameLow.startsWith(q)) score += 60;
      else if (nameLow.includes(q)) score += 35;
      if (item.kind === 'poi') score += item.poi?.type === 'landmark' ? 14 : 10;
      else if (item.kind === 'district') score += 8;
      scored.push({ item, score });
    }

    scored.sort((a, b) => b.score - a.score || a.item.name.localeCompare(b.item.name));
    return scored.slice(0, 12).map((s) => s.item);
  }, [catalog, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, []);

  const pick = (loc: SearchableLocation) => {
    onSelect(loc);
    setQuery(loc.name);
    setOpen(false);
    inputRef.current?.blur();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      setActiveIndex((i) => (results.length > 0 ? (i + 1) % results.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setOpen(true);
      setActiveIndex((i) => (results.length > 0 ? (i - 1 + results.length) % results.length : 0));
    } else if (e.key === 'Enter' && results.length > 0) {
      e.preventDefault();
      pick(results[Math.min(activeIndex, results.length - 1)]);
    } else if (e.key === 'Escape') {
      setOpen(false);
      inputRef.current?.blur();
    }
  };

  const isDark = theme === 'dark';

  return (
    <div ref={containerRef} className="pointer-events-auto relative w-full">
      <div className="flex items-center gap-2 rounded-xl bg-[var(--md-surface)]/95 backdrop-blur-md border border-[var(--md-outline)] shadow-sm px-3 py-2 focus-within:border-[var(--md-primary)] transition-colors">
        <Search className="w-4 h-4 shrink-0 text-[var(--md-on-surface-variant)]" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onKeyDown={handleKeyDown}
          placeholder="Search landmarks, streets, shops..."
          aria-label="Search Paradise City locations"
          className="w-full min-w-0 bg-transparent text-xs font-medium text-[var(--md-on-surface)] placeholder:text-[var(--md-on-surface-variant)] focus:outline-none"
        />
        {query && (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setOpen(true);
              inputRef.current?.focus();
            }}
            aria-label="Clear search"
            className="min-h-[36px] min-w-[36px] -my-1.5 -mr-1.5 rounded-lg flex items-center justify-center text-[var(--md-on-surface-variant)] hover:bg-[var(--md-surface-variant)] hover:text-[var(--md-on-surface)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-primary)] transition-colors cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {open && (
        <div className="mt-1.5 rounded-xl bg-[var(--md-surface)]/98 backdrop-blur-md border border-[var(--md-outline)] shadow-lg overflow-hidden max-h-64 overflow-y-auto">
          {results.length === 0 ? (
            <div className="px-3.5 py-3 text-xs text-[var(--md-on-surface-variant)]">
              No matching location found in Paradise City.
            </div>
          ) : (
            <div className="py-1 divide-y divide-[var(--md-outline)]/50">
              {results.map((item, idx) => {
                const dotColor = isDark ? item.colorDark : item.colorLight;
                const isSelected = idx === activeIndex;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => pick(item)}
                    className={`w-full min-h-[44px] text-left px-3 py-2 flex items-center gap-2.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--md-primary)] cursor-pointer ${
                      isSelected
                        ? 'bg-[var(--md-primary-container)]/60'
                        : 'hover:bg-[var(--md-surface-variant)]'
                    }`}
                  >
                    <span
                      className="w-6 h-6 rounded-lg flex items-center justify-center shrink-0"
                      style={{ backgroundColor: `${dotColor}20`, color: dotColor }}
                    >
                      {item.kind === 'district' ? (
                        <Navigation2 className="w-3.5 h-3.5" />
                      ) : (
                        <MapPin className="w-3.5 h-3.5" />
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-[var(--md-on-surface)] truncate">
                        {item.name}
                      </div>
                      <div className="text-[11px] text-[var(--md-on-surface-variant)] truncate">
                        {item.subtitle}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
