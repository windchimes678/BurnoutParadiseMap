import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CarFront,
  Flag,
  Fuel,
  MapPin,
  Navigation,
  Navigation2,
  Paintbrush,
  Search,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { DISTRICTS, DISTRICT_LABELS } from '../data/paradiseBasemap';
import {
  PARADISE_POIS,
  POI_CATEGORY_META,
  SUPER_JUMP_COORDS,
  SUPER_JUMP_NAMES,
} from '../data/paradisePOIs';
import { ROAD_LABEL_ANCHORS } from '../data/paradiseRoadData';
import { DriveTheme, MapPOI, POICategory, SpeedUnit } from '../types/navigation';
import { resolveDistrictAt } from '../utils/mapLookup';
import { formatRouteDistance } from '../utils/routePlanner';

export interface SearchableLocation {
  id: string;
  kind: 'poi' | 'street' | 'district' | 'super_jump';
  name: string;
  subtitle: string;
  x: number;
  y?: number;
  z: number;
  zoom: number;
  colorLight: string;
  colorDark: string;
  poi?: MapPOI;
  searchKey: string;
}

type SearchFilter = 'all' | 'race_finish' | 'super_jump' | POICategory;

const FILTER_TABS: Array<{ id: SearchFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'race_finish', label: 'Races' },
  { id: 'super_jump', label: 'Jumps' },
  { id: 'repair_shop', label: 'Repair' },
  { id: 'gas_station', label: 'Gas' },
  { id: 'paint_shop', label: 'Paint' },
  { id: 'junkyard', label: 'Junkyard' },
  { id: 'landmark', label: 'Landmarks' },
];

interface LocationSearchProps {
  theme: DriveTheme;
  carPos: { x: number; z: number };
  unit: SpeedUnit;
  onSelect: (loc: SearchableLocation) => void;
  onRoute: (loc: SearchableLocation) => void;
}

export const LocationSearch: React.FC<LocationSearchProps> = ({
  theme,
  carPos,
  unit,
  onSelect,
  onRoute,
}) => {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<SearchFilter>('all');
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
        y: poi.y,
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

    for (let i = 0; i < SUPER_JUMP_NAMES.length; i++) {
      const idx = i * 3;
      const x = SUPER_JUMP_COORDS[idx];
      const y = SUPER_JUMP_COORDS[idx + 1];
      const z = SUPER_JUMP_COORDS[idx + 2];
      const name = SUPER_JUMP_NAMES[i];
      const distName = DISTRICT_LABELS[resolveDistrictAt(x, z)];
      items.push({
        id: `sj_${i + 1}`,
        kind: 'super_jump',
        name: `Super Jump #${i + 1} · ${name}`,
        subtitle: `Super Jump · ${distName}`,
        x,
        y,
        z,
        zoom: 0.58,
        colorLight: '#0891B2',
        colorDark: '#22D3EE',
        searchKey: `super jump #${i + 1} ${name} ${distName} ramp stunt`.toLowerCase(),
      });
    }

    return items;
  }, []);

  const results = useMemo(() => {
    if (!open) return [];
    const q = query.trim().toLowerCase();
    const pool =
      filter === 'all'
        ? catalog
        : filter === 'race_finish'
          ? catalog.filter((item) => item.kind === 'poi' && Boolean(item.poi?.isRaceFinish))
          : filter === 'super_jump'
            ? catalog.filter((item) => item.kind === 'super_jump')
            : catalog.filter((item) => item.kind === 'poi' && item.poi?.type === filter);

    if (!q) {
      const browseItems =
        filter === 'all'
          ? pool.filter((item) => item.kind === 'poi')
          : pool;
      return browseItems
        .map((item) => ({
          item,
          distM: Math.hypot(item.x - carPos.x, item.z - carPos.z),
        }))
        .sort((a, b) => a.distM - b.distM)
        .slice(0, 12);
    }

    const tokens = q.split(/\s+/).filter(Boolean);
    const scored: Array<{ item: SearchableLocation; score: number; distM: number }> = [];

    for (const item of pool) {
      const nameLow = item.name.toLowerCase();
      if (!tokens.every((t) => item.searchKey.includes(t))) continue;
      let score = 0;
      if (nameLow === q) score += 100;
      else if (nameLow.startsWith(q)) score += 60;
      else if (nameLow.includes(q)) score += 35;
      if (item.kind === 'poi') score += item.poi?.type === 'landmark' ? 14 : 10;
      else if (item.kind === 'district') score += 8;
      const distM = Math.hypot(item.x - carPos.x, item.z - carPos.z);
      scored.push({ item, score, distM });
    }

    scored.sort(
      (a, b) =>
        b.score - a.score ||
        a.distM - b.distM ||
        a.item.name.localeCompare(b.item.name)
    );
    return scored.slice(0, 14).map(({ item, distM }) => ({ item, distM }));
  }, [carPos.x, carPos.z, catalog, filter, open, query]);

  const nearestByCategory = useMemo(() => {
    if (!open) return [];
    const categories: Array<{
      type: POICategory;
      shortLabel: string;
      icon: 'repair' | 'gas' | 'paint' | 'junkyard';
    }> = [
      { type: 'repair_shop', shortLabel: 'Repair', icon: 'repair' },
      { type: 'gas_station', shortLabel: 'Gas', icon: 'gas' },
      { type: 'paint_shop', shortLabel: 'Paint', icon: 'paint' },
      { type: 'junkyard', shortLabel: 'Junkyard', icon: 'junkyard' },
    ];

    return categories
      .map((cat) => {
        let bestItem: SearchableLocation | null = null;
        let bestDist = Infinity;
        for (const item of catalog) {
          if (item.kind !== 'poi' || item.poi?.type !== cat.type) continue;
          const d = Math.hypot(item.x - carPos.x, item.z - carPos.z);
          if (d < bestDist) {
            bestDist = d;
            bestItem = item;
          }
        }
        return bestItem ? { ...cat, item: bestItem, distM: bestDist } : null;
      })
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null);
  }, [carPos.x, carPos.z, catalog, open]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, filter]);

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const pick = (loc: SearchableLocation) => {
    onSelect(loc);
    setQuery(loc.name);
    setOpen(false);
    inputRef.current?.blur();
  };

  const routeTo = (e: React.MouseEvent, loc: SearchableLocation) => {
    e.stopPropagation();
    onRoute(loc);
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
      pick(results[Math.min(activeIndex, results.length - 1)].item);
    } else if (e.key === 'Escape') {
      setOpen(false);
      inputRef.current?.blur();
    }
  };

  const isDark = theme === 'dark';

  return (
    <div ref={containerRef} className="pointer-events-auto relative w-full">
      <div className="flex items-center gap-2 rounded-2xl bg-[var(--md-surface)]/96 border border-[var(--md-outline)] shadow-sm px-3.5 py-2 min-h-[44px] focus-within:border-[var(--md-primary)] transition-colors">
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
          placeholder="Search Paradise City or nearest shop..."
          aria-label="Search Paradise City locations"
          className="w-full min-w-0 bg-transparent text-sm sm:text-xs font-medium text-[var(--md-on-surface)] placeholder:text-[var(--md-on-surface-variant)] focus:outline-none"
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
            className="min-h-[40px] min-w-[40px] -my-2 -mr-2 rounded-xl flex items-center justify-center text-[var(--md-on-surface-variant)] hover:bg-[var(--md-surface-variant)] hover:text-[var(--md-on-surface)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-primary)] transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {open && (
        <div className="mt-1.5 rounded-2xl bg-[var(--md-surface)]/98 border border-[var(--md-outline)] shadow-xl overflow-hidden flex flex-col max-h-[52dvh] sm:max-h-80">
          {/* Quick Category Filter Tabs (Nearest First) */}
          <div className="px-2 py-1.5 border-b border-[var(--md-outline)] flex items-center gap-1 overflow-x-auto no-scrollbar shrink-0">
            {FILTER_TABS.map((tab) => {
              const active = filter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-primary)] ${
                    active
                      ? 'bg-[var(--md-primary-container)] text-[var(--md-on-primary-container)]'
                      : 'text-[var(--md-on-surface-variant)] hover:bg-[var(--md-surface-variant)] hover:text-[var(--md-on-surface)]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Quick Route Nearest Essential Service Bar */}
          {!query.trim() && filter === 'all' && nearestByCategory.length > 0 && (
            <div className="px-2 py-2 border-b border-[var(--md-outline)] bg-[var(--md-surface-variant)]/45 shrink-0">
              <div className="px-1 pb-1.5 text-[10px] font-semibold tracking-wide text-[var(--md-on-surface-variant)]">
                Quick Route Nearest
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {nearestByCategory.map((entry) => {
                  const accent = isDark ? entry.item.colorDark : entry.item.colorLight;
                  return (
                    <button
                      key={entry.type}
                      type="button"
                      onClick={(e) => routeTo(e, entry.item)}
                      title={`Route to nearest ${entry.shortLabel}: ${entry.item.name}`}
                      className="min-h-[44px] px-1.5 py-1.5 rounded-xl bg-[var(--md-surface)] hover:bg-[var(--md-surface-container)] border border-[var(--md-outline)] flex flex-col items-center justify-center gap-0.5 text-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-primary)]"
                    >
                      <span style={{ color: accent }} className="flex items-center justify-center">
                        {entry.icon === 'repair' ? (
                          <Wrench className="w-3.5 h-3.5" />
                        ) : entry.icon === 'gas' ? (
                          <Fuel className="w-3.5 h-3.5" />
                        ) : entry.icon === 'paint' ? (
                          <Paintbrush className="w-3.5 h-3.5" />
                        ) : (
                          <CarFront className="w-3.5 h-3.5" />
                        )}
                      </span>
                      <span className="text-[11px] font-semibold text-[var(--md-on-surface)] leading-tight whitespace-nowrap">
                        {entry.shortLabel}
                      </span>
                      <span className="text-[10px] font-mono-tabular text-[var(--md-on-surface-variant)] leading-tight whitespace-nowrap">
                        {formatRouteDistance(entry.distM, unit)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="overflow-y-auto overscroll-contain">
            {results.length === 0 ? (
              <div className="px-4 py-4 text-xs text-[var(--md-on-surface-variant)]">
                No matching location found in Paradise City.
              </div>
            ) : (
              <div className="py-1 divide-y divide-[var(--md-outline)]/50">
                {results.map(({ item, distM }, idx) => {
                  const dotColor = isDark ? item.colorDark : item.colorLight;
                  const isSelected = idx === activeIndex;
                  return (
                    <div
                      key={item.id}
                      className={`w-full min-h-[48px] flex items-center transition-colors ${
                        isSelected
                          ? 'bg-[var(--md-primary-container)]/55'
                          : 'hover:bg-[var(--md-surface-variant)]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => pick(item)}
                        className="flex-1 min-w-0 min-h-[48px] text-left px-3 py-2 flex items-center gap-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--md-primary)] cursor-pointer"
                      >
                        <span
                          className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0"
                          style={{ backgroundColor: `${dotColor}20`, color: dotColor }}
                        >
                          {item.kind === 'district' ? (
                            <Navigation2 className="w-3.5 h-3.5" />
                          ) : item.kind === 'super_jump' ? (
                            <Zap className="w-3.5 h-3.5" />
                          ) : item.poi?.isRaceFinish ? (
                            <Flag className="w-3.5 h-3.5" />
                          ) : (
                            <MapPin className="w-3.5 h-3.5" />
                          )}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold text-[var(--md-on-surface)] truncate">
                            {item.name}
                          </div>
                          <div className="text-[11px] text-[var(--md-on-surface-variant)] truncate">
                            <span className="font-mono-tabular font-medium text-[var(--md-on-surface)]/80">
                              {formatRouteDistance(distM, unit)}
                            </span>
                            <span aria-hidden="true"> · </span>
                            <span>{item.subtitle}</span>
                          </div>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => routeTo(e, item)}
                        aria-label={`Set destination to ${item.name}`}
                        title={`Fastest route to ${item.name}`}
                        className="min-h-[44px] min-w-[44px] mr-1 rounded-xl flex items-center justify-center text-[var(--md-primary)] hover:bg-[var(--md-primary-container)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-primary)] transition-colors cursor-pointer shrink-0"
                      >
                        <Navigation className="w-4 h-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
