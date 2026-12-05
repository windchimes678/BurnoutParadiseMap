import React from 'react';
import {
  BOOST_TYPES,
  LIVERY_TYPES,
  VehicleArchetype,
  VehicleBoostType,
  VehicleCatalogEntry,
} from '../data/vehicleCatalog';
import { TelemetryFrame } from '../types/navigation';

interface VehicleBadgeProps {
  frame: TelemetryFrame;
  vehicleMeta: VehicleCatalogEntry | null;
  paintInfo: { label: string; palette: string; hex: string };
}

const BOOST_STYLE: Record<
  VehicleBoostType,
  { label: string; accent: string; barClass: string }
> = {
  danger: { label: 'Speed', accent: '#F59E0B', barClass: 'bg-amber-500' },
  aggression: { label: 'Aggression', accent: '#EF4444', barClass: 'bg-rose-500' },
  stunt: { label: 'Stunt', accent: '#10B981', barClass: 'bg-emerald-500' },
  infinite: { label: 'Infinite', accent: '#06B6D4', barClass: 'bg-cyan-500' },
  none: { label: 'No Boost', accent: '#64748B', barClass: 'bg-slate-400' },
};

export function resolveBoostType(
  boostTypeIdx?: number,
  catalogBoost?: VehicleBoostType
): VehicleBoostType {
  if (
    boostTypeIdx !== undefined &&
    boostTypeIdx >= 0 &&
    boostTypeIdx < BOOST_TYPES.length
  ) {
    return BOOST_TYPES[boostTypeIdx];
  }
  return catalogBoost ?? 'none';
}

export function VehicleSilhouette({
  arch,
  bodyColor,
  accentColor,
  className = 'w-14 h-7',
}: {
  arch: VehicleArchetype;
  bodyColor: string;
  accentColor: string;
  className?: string;
}) {
  if (arch === 'bike') {
    return (
      <svg viewBox="0 0 64 28" className={className} aria-hidden="true">
        <circle cx="15" cy="20" r="6" fill="none" stroke="currentColor" strokeWidth="2.4" />
        <circle cx="49" cy="20" r="6" fill="none" stroke="currentColor" strokeWidth="2.4" />
        <circle cx="15" cy="20" r="2" fill="currentColor" opacity="0.5" />
        <circle cx="49" cy="20" r="2" fill="currentColor" opacity="0.5" />
        <path
          d="M15 20 L25 12 L38 11 L49 20 M38 11 L43 6 L47 6"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M19 12 C24 9, 34 8, 42 10 L46 14 L29 16 L18 14 Z"
          fill={bodyColor}
          stroke="currentColor"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
        <path d="M27 11 L37 11" stroke={accentColor} strokeWidth="2" strokeLinecap="round" />
      </svg>
    );
  }

  let bodyPath = '';
  let glassPath = '';
  let wheel1 = 15;
  let wheel2 = 49;
  let wheelR = 4.6;

  switch (arch) {
    case 'formula':
      bodyPath =
        'M6 17 L10 12 L13 12 L14 15 L26 14 L34 10 L44 13 L57 16 L58 19 L50 20 L12 20 Z';
      glassPath = 'M29 14 L34 11 L40 13 L33 14 Z';
      wheel1 = 16;
      wheel2 = 48;
      wheelR = 4.8;
      break;
    case 'hotrod':
      bodyPath =
        'M9 19 L11 11 L26 10 L31 12 L52 13 L56 17 L55 20 L10 20 Z M38 10 L45 10 L45 13 L38 13 Z';
      glassPath = 'M15 12 L25 11.5 L28 14 L15 14 Z';
      wheel1 = 15;
      wheel2 = 49;
      wheelR = 4.9;
      break;
    case 'supercar':
      bodyPath =
        'M7 18 L10 12 L14 12 L16 14 L25 10 L41 10 L54 14 L58 17 L56 20 L8 20 Z';
      glassPath = 'M25 11.5 L39 11.5 L45 14.2 L23 14.2 Z';
      wheel1 = 16;
      wheel2 = 48;
      wheelR = 4.5;
      break;
    case 'sports':
      bodyPath =
        'M8 18 L11 13 L19 12 L26 9.5 L40 9.5 L52 13.5 L57 16.5 L56 20 L9 20 Z';
      glassPath = 'M26 11 L39 11 L44 13.8 L22 13.8 Z';
      wheel1 = 16;
      wheel2 = 48;
      wheelR = 4.5;
      break;
    case 'suv':
      bodyPath =
        'M8 19 L9 10 L13 7.5 L38 7.5 L45 12 L56 13 L57 19.5 L9 20 Z';
      glassPath = 'M14 9 L37 9 L42 12.2 L14 12.2 Z';
      wheel1 = 16;
      wheel2 = 48;
      wheelR = 5.0;
      break;
    case 'truck':
      bodyPath =
        'M7 18.5 L8 12.5 L26 12.5 L28 8 L41 8 L45 12.5 L56 13.5 L57 19.5 L8 19.5 Z';
      glassPath = 'M29 9.5 L40 9.5 L43 12.5 L29 12.5 Z';
      wheel1 = 16;
      wheel2 = 48;
      wheelR = 5.0;
      break;
    case 'van':
      bodyPath =
        'M8 19 L9 8 L12 7 L43 7 L51 11.5 L56 14 L56 19.5 L9 19.5 Z';
      glassPath = 'M41 8.5 L44 8.5 L49 12 L41 12 Z';
      wheel1 = 16;
      wheel2 = 48;
      wheelR = 4.8;
      break;
    case 'compact':
      bodyPath =
        'M10 19 L12 12 L19 9 L36 9 L45 13 L54 15 L55 19.5 L10 19.5 Z';
      glassPath = 'M20 10.5 L35 10.5 L41 13.3 L18 13.3 Z';
      wheel1 = 17;
      wheel2 = 46;
      wheelR = 4.4;
      break;
    case 'muscle':
    default:
      bodyPath =
        'M7 18.5 L9 12.5 L20 12 L25 9 L39 9 L47 12.5 L56 14 L57 19.5 L8 19.5 Z';
      glassPath = 'M25 10.4 L38 10.4 L43 13 L22 13 Z';
      wheel1 = 16;
      wheel2 = 48;
      wheelR = 4.6;
      break;
  }

  return (
    <svg viewBox="0 0 64 28" className={className} aria-hidden="true">
      {/* Ground line */}
      <line x1="6" y1="24" x2="58" y2="24" stroke="currentColor" strokeOpacity="0.18" strokeWidth="1.2" />
      {/* Body */}
      <path
        d={bodyPath}
        fill={bodyColor}
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
      {/* Glass */}
      <path d={glassPath} fill="currentColor" fillOpacity="0.28" />
      {/* Boost side stripe */}
      <line
        x1={wheel1 + 5}
        y1="16.5"
        x2={wheel2 - 5}
        y2="16.5"
        stroke={accentColor}
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      {/* Wheel arches + wheels */}
      <circle cx={wheel1} cy="20" r={wheelR + 1.1} fill="var(--md-surface)" />
      <circle cx={wheel2} cy="20" r={wheelR + 1.1} fill="var(--md-surface)" />
      <circle cx={wheel1} cy="20" r={wheelR} fill="#1E222A" stroke="currentColor" strokeWidth="1.2" />
      <circle cx={wheel2} cy="20" r={wheelR} fill="#1E222A" stroke="currentColor" strokeWidth="1.2" />
      <circle cx={wheel1} cy="20" r={wheelR * 0.42} fill="#CBD5E1" />
      <circle cx={wheel2} cy="20" r={wheelR * 0.42} fill="#CBD5E1" />
    </svg>
  );
}

export const VehicleBadge: React.FC<VehicleBadgeProps> = ({
  frame,
  vehicleMeta,
  paintInfo,
}) => {
  const displayName =
    vehicleMeta?.name ||
    frame.vehicleName ||
    (frame.vehicleId ? `Vehicle ${frame.vehicleId}` : 'Unknown Vehicle');

  const isBike =
    vehicleMeta?.type === 'bike' || frame.vehicleType === 1;
  const arch: VehicleArchetype =
    vehicleMeta?.arch ?? (isBike ? 'bike' : 'sports');

  const boostType = resolveBoostType(frame.boostType, vehicleMeta?.boost);
  const boostMeta = BOOST_STYLE[boostType];

  const rawMax = frame.boostMax ?? 0;
  const rawCur = frame.boostCurrent ?? 0;
  let boostRatio = 0;
  if (boostType === 'infinite') {
    boostRatio = 1;
  } else if (rawMax > 0.01) {
    boostRatio = frame.boostFull
      ? 1
      : Math.max(0, Math.min(1, rawCur / rawMax));
  }
  const boostPct = Math.round(boostRatio * 100);

  const liveryLabel =
    frame.livery !== undefined &&
    frame.livery >= 0 &&
    frame.livery < LIVERY_TYPES.length
      ? LIVERY_TYPES[frame.livery]
      : vehicleMeta?.livery;

  const paintDetail =
    liveryLabel && liveryLabel !== 'Normal'
      ? `${paintInfo.label} ${paintInfo.palette} · ${liveryLabel}`
      : `${paintInfo.label} ${paintInfo.palette}`;

  const stateTags: Array<{ label: string; tone: 'danger' | 'warn' | 'info' }> = [];
  if (frame.crashing) stateTags.push({ label: 'Crash', tone: 'danger' });
  if (frame.inAir) stateTags.push({ label: 'Air', tone: 'info' });
  if (frame.touchingWall && !frame.crashing) stateTags.push({ label: 'Wall', tone: 'warn' });
  if (frame.deformed && !frame.crashing) stateTags.push({ label: 'Dmg', tone: 'warn' });

  return (
    <div className="mt-2 pt-2 border-t border-[var(--md-outline)] flex items-center gap-2.5">
      <div className="shrink-0 w-14 h-8 rounded-lg bg-[var(--md-surface-variant)] border border-[var(--md-outline)] flex items-center justify-center px-1 text-[var(--md-on-surface)]">
        <VehicleSilhouette
          arch={arch}
          bodyColor={paintInfo.hex}
          accentColor={boostMeta.accent}
          className="w-12 h-6"
        />
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-1.5 min-w-0">
          <span className="text-[11px] font-semibold text-[var(--md-on-surface)] truncate">
            {displayName}
          </span>
          {stateTags.length > 0 && (
            <div className="flex items-center gap-1 shrink-0">
              {stateTags.map((tag) => (
                <span
                  key={tag.label}
                  className={`px-1.5 py-0.5 rounded-[4px] border text-[9px] font-semibold uppercase tracking-wide leading-none ${
                    tag.tone === 'danger'
                      ? 'bg-rose-500/15 border-rose-500/40 text-rose-700 dark:text-rose-300'
                      : tag.tone === 'warn'
                        ? 'bg-amber-500/15 border-amber-500/40 text-amber-700 dark:text-amber-300'
                        : 'bg-sky-500/15 border-sky-500/40 text-sky-700 dark:text-sky-300'
                  }`}
                >
                  {tag.label}
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-[var(--md-on-surface-variant)] truncate">
          <span
            className="w-2.5 h-2.5 rounded-[3px] border border-black/20 dark:border-white/25 shrink-0"
            style={{ backgroundColor: paintInfo.hex }}
            aria-hidden="true"
          />
          <span className="truncate">{paintDetail}</span>
          <span aria-hidden="true">·</span>
          <span className="shrink-0">{isBike ? 'Bike' : boostMeta.label}</span>
        </div>

        {!isBike && boostType !== 'none' && (
          <div className="mt-1 flex items-center gap-2">
            <div className="flex-1 h-1.5 rounded-sm bg-[var(--md-surface-container)] overflow-hidden">
              <div
                className={`h-full transition-[width] duration-150 ${boostMeta.barClass}`}
                style={{ width: `${boostPct}%` }}
              />
            </div>
            <span className="text-[10px] font-mono-tabular font-medium text-[var(--md-on-surface-variant)] shrink-0">
              {boostType === 'infinite'
                ? 'INF'
                : frame.boostFull && rawMax > 0.01
                  ? 'FULL'
                  : `${boostPct}%`}
            </span>
          </div>
        )}
      </div>
    </div>
  );
};
