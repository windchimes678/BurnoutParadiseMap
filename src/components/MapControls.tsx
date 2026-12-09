import React, { useEffect, useRef, useState } from 'react';
import {
  Compass,
  Layers,
  LocateFixed,
  Maximize2,
  Minus,
  Moon,
  Navigation,
  Plus,
  Sun,
  X,
} from 'lucide-react';
import { DriveTheme, MapLayerVisibility, POICategory, SpeedUnit } from '../types/navigation';
import { POI_CATEGORY_META } from '../data/paradisePOIs';

export type BooleanLayerKey = Exclude<keyof MapLayerVisibility, 'poiCategories'>;

const LAYER_LABELS: Array<{ key: BooleanLayerKey; label: string }> = [
  { key: 'pois', label: 'Landmarks & Services' },
  { key: 'smashGates', label: 'Smash Gates (400)' },
  { key: 'billboards', label: 'Burnout Billboards (120)' },
  { key: 'superJumps', label: 'Super Jumps (50)' },
  { key: 'trafficLanes', label: 'Traffic Lanes (B5TRAFFIC)' },
  { key: 'shortcuts', label: 'Alleys & Shortcuts' },
  { key: 'streetLabels', label: 'Street Names' },
  { key: 'buildings', label: '3D City Buildings' },
];

const POI_CATEGORY_FILTERS: Array<{ key: POICategory; shortLabel: string }> = [
  { key: 'landmark', shortLabel: 'Landmarks' },
  { key: 'repair_shop', shortLabel: 'Repair' },
  { key: 'gas_station', shortLabel: 'Gas' },
  { key: 'paint_shop', shortLabel: 'Paint' },
  { key: 'junkyard', shortLabel: 'Junkyard' },
  { key: 'car_park', shortLabel: 'Car Parks' },
];

const TOOL_BTN_CLS =
  'min-h-[44px] min-w-[44px] flex items-center justify-center text-[var(--md-on-surface)] hover:bg-[var(--md-surface-variant)] active:bg-[var(--md-surface-container)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--md-primary)] transition-colors cursor-pointer';

interface MapUtilityControlsProps {
  theme: DriveTheme;
  unit: SpeedUnit;
  layers: MapLayerVisibility;
  onToggleTheme: () => void;
  onToggleLayer: (key: BooleanLayerKey) => void;
  onTogglePoiCategory: (cat: POICategory) => void;
  onResetPoiCategories?: () => void;
  onToggleUnit: () => void;
}

export const MapUtilityControls: React.FC<MapUtilityControlsProps> = ({
  theme,
  unit,
  layers,
  onToggleTheme,
  onToggleLayer,
  onTogglePoiCategory,
  onResetPoiCategories,
  onToggleUnit,
}) => {
  const [layersOpen, setLayersOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!layersOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLayersOpen(false);
    };
    const onPointerDown = (e: PointerEvent) => {
      if (
        window.innerWidth >= 640 &&
        wrapRef.current &&
        !wrapRef.current.contains(e.target as Node)
      ) {
        setLayersOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, [layersOpen]);

  const hiddenPoiCatCount = POI_CATEGORY_FILTERS.filter(
    ({ key }) => !layers.poiCategories[key]
  ).length;
  const hasCustomFilter =
    hiddenPoiCatCount > 0 ||
    layers.smashGates ||
    layers.billboards ||
    !layers.superJumps ||
    !layers.pois ||
    !layers.buildings;

  const layerOptionsContent = (isMobileSheet: boolean) => (
    <>
      <div className={isMobileSheet ? 'py-1 divide-y divide-[var(--md-outline)]/60' : 'py-1.5 space-y-0.5'}>
        {LAYER_LABELS.map(({ key, label }) => (
          <React.Fragment key={key}>
            <label
              className={`${
                isMobileSheet ? 'min-h-[46px] px-2' : 'min-h-[36px] px-1.5 rounded-md'
              } flex items-center justify-between gap-3 py-1 hover:bg-[var(--md-surface-variant)] cursor-pointer`}
            >
              <span className={isMobileSheet ? 'text-sm font-medium' : 'text-xs truncate'}>
                {label}
              </span>
              <input
                type="checkbox"
                checked={layers[key]}
                onChange={() => onToggleLayer(key)}
                className="h-4.5 w-4.5 accent-[var(--md-primary)] rounded cursor-pointer shrink-0"
              />
            </label>

            {key === 'pois' && layers.pois && (
              <div className={isMobileSheet ? 'px-2 py-2' : 'px-1.5 pt-1 pb-2'}>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--md-on-surface-variant)]">
                    Categories
                  </span>
                  {hiddenPoiCatCount > 0 && onResetPoiCategories && (
                    <button
                      type="button"
                      onClick={onResetPoiCategories}
                      className="text-[11px] font-semibold text-[var(--md-primary)] hover:underline cursor-pointer"
                    >
                      Show all
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {POI_CATEGORY_FILTERS.map(({ key: catKey, shortLabel }) => {
                    const active = layers.poiCategories[catKey];
                    const dotColor =
                      theme === 'dark'
                        ? POI_CATEGORY_META[catKey].colorDark
                        : POI_CATEGORY_META[catKey].colorLight;
                    return (
                      <button
                        key={catKey}
                        type="button"
                        onClick={() => onTogglePoiCategory(catKey)}
                        aria-pressed={active}
                        className={`${
                          isMobileSheet ? 'min-h-[40px] px-2 text-xs' : 'min-h-[32px] px-1.5 text-[11px]'
                        } rounded-lg border flex items-center gap-1.5 font-medium transition-colors cursor-pointer truncate ${
                          active
                            ? 'bg-[var(--md-surface-variant)] border-[var(--md-outline)] text-[var(--md-on-surface)]'
                            : 'bg-transparent border-[var(--md-outline)]/40 text-[var(--md-on-surface-variant)] opacity-55 hover:opacity-85'
                        }`}
                      >
                        <span
                          className="w-2 h-2 rounded-[2px] shrink-0"
                          style={{ backgroundColor: dotColor }}
                          aria-hidden="true"
                        />
                        <span className="truncate">{shortLabel}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </React.Fragment>
        ))}
      </div>

      <div className="pt-2.5 mt-1 border-t border-[var(--md-outline)] flex items-center justify-between gap-3">
        <span className={`${isMobileSheet ? 'text-sm font-medium' : 'text-xs'} text-[var(--md-on-surface-variant)]`}>
          Distance & Speed
        </span>
        <div className="flex items-center gap-1 p-0.5 bg-[var(--md-surface-variant)] rounded-lg">
          <button
            type="button"
            onClick={unit === 'mph' ? undefined : onToggleUnit}
            className={`min-h-[36px] px-3 py-1 rounded-md text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-primary)] cursor-pointer whitespace-nowrap shrink-0 ${
              unit === 'mph'
                ? 'bg-[var(--md-surface)] text-[var(--md-on-surface)] shadow-xs'
                : 'text-[var(--md-on-surface-variant)]'
            }`}
          >
            MPH / mi
          </button>
          <button
            type="button"
            onClick={unit === 'kmh' ? undefined : onToggleUnit}
            className={`min-h-[36px] px-3 py-1 rounded-md text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-primary)] cursor-pointer whitespace-nowrap shrink-0 ${
              unit === 'kmh'
                ? 'bg-[var(--md-surface)] text-[var(--md-on-surface)] shadow-xs'
                : 'text-[var(--md-on-surface-variant)]'
            }`}
          >
            KM/H / km
          </button>
        </div>
      </div>
    </>
  );

  return (
    <>
      <div ref={wrapRef} className="pointer-events-auto relative flex flex-col items-end gap-2">
        <div className="flex flex-col rounded-2xl bg-[var(--md-surface)]/95 border border-[var(--md-outline)] shadow-sm overflow-hidden divide-y divide-[var(--md-outline)]">
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light map theme' : 'Switch to dark map theme'}
            title={theme === 'dark' ? 'Light theme' : 'Dark theme'}
            className={TOOL_BTN_CLS}
          >
            {theme === 'dark' ? <Sun className="w-5 h-5 text-amber-400" /> : <Moon className="w-5 h-5" />}
          </button>

          <button
            type="button"
            onClick={() => setLayersOpen((o) => !o)}
            aria-label="Toggle map layers and units"
            aria-expanded={layersOpen}
            title="Map layers & units"
            className={`${TOOL_BTN_CLS} relative ${
              layersOpen ? '!text-[var(--md-on-primary-container)] bg-[var(--md-primary-container)]' : ''
            }`}
          >
            <Layers className="w-5 h-5" />
            {hasCustomFilter && !layersOpen && (
              <span
                className="absolute top-2 right-2 w-2 h-2 rounded-[2px] bg-[var(--md-primary)]"
                aria-hidden="true"
              />
            )}
          </button>
        </div>

        {/* Desktop Popover */}
        {layersOpen && (
          <div className="hidden sm:block absolute right-14 top-0 w-76 max-h-[82vh] overflow-y-auto overscroll-contain rounded-2xl bg-[var(--md-surface)]/98 border border-[var(--md-outline)] shadow-xl p-3.5 text-[var(--md-on-surface)]">
            <div className="flex items-center justify-between pb-2 border-b border-[var(--md-outline)]">
              <span className="text-xs font-semibold text-[var(--md-on-surface)]">
                Map Layers & Units
              </span>
              <button
                type="button"
                onClick={() => setLayersOpen(false)}
                aria-label="Close layers menu"
                className="min-h-[28px] min-w-[28px] rounded-md flex items-center justify-center text-[var(--md-on-surface-variant)] hover:bg-[var(--md-surface-variant)] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            {layerOptionsContent(false)}
          </div>
        )}
      </div>

      {/* Mobile Bottom Sheet */}
      {layersOpen && (
        <div
          className="sm:hidden pointer-events-auto fixed inset-0 z-50 flex flex-col justify-end bg-black/50"
          onClick={() => setLayersOpen(false)}
        >
          <div
            className="rounded-t-3xl bg-[var(--md-surface)] border-t border-[var(--md-outline)] shadow-2xl px-4 pt-2.5 pb-5 pb-safe text-[var(--md-on-surface)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1.5 rounded-full bg-[var(--md-outline)] mx-auto mb-3" />
            <div className="flex items-center justify-between pb-2.5 border-b border-[var(--md-outline)]">
              <h2 className="text-base font-semibold text-[var(--md-on-surface)]">
                Map Layers & Units
              </h2>
              <button
                type="button"
                onClick={() => setLayersOpen(false)}
                aria-label="Close map layers"
                className="min-h-[44px] min-w-[44px] -mr-2 rounded-xl flex items-center justify-center text-[var(--md-on-surface-variant)] hover:bg-[var(--md-surface-variant)] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="mt-1">{layerOptionsContent(true)}</div>
          </div>
        </div>
      )}
    </>
  );
};

interface MapCameraControlsProps {
  followCar: boolean;
  headingUp: boolean;
  view25D: boolean;
  onToggleHeadingUp: () => void;
  onToggle25D: () => void;
  onRecenter: () => void;
  onOverviewCity: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
}

export const MapCameraControls: React.FC<MapCameraControlsProps> = ({
  followCar,
  headingUp,
  view25D,
  onToggleHeadingUp,
  onToggle25D,
  onRecenter,
  onOverviewCity,
  onZoomIn,
  onZoomOut,
}) => {
  const isHeadingActive = followCar && headingUp;

  return (
    <div className="pointer-events-auto flex flex-col items-end gap-2">
      <div className="flex flex-col rounded-2xl bg-[var(--md-surface)]/95 border border-[var(--md-outline)] shadow-md overflow-hidden divide-y divide-[var(--md-outline)]">
        <button
          type="button"
          onClick={onRecenter}
          aria-label="Center on GPS marker"
          title="Center on GPS marker (C)"
          className={`${TOOL_BTN_CLS} ${
            !followCar
              ? '!text-[var(--md-on-primary-container)] bg-[var(--md-primary-container)]'
              : ''
          }`}
        >
          <LocateFixed className="w-5 h-5" />
        </button>

        <button
          type="button"
          onClick={onToggleHeadingUp}
          aria-label={isHeadingActive ? 'Switch to North-Up' : 'Switch to Heading-Up'}
          title={isHeadingActive ? 'Heading-Up (H)' : 'North-Up (H)'}
          className={`${TOOL_BTN_CLS} ${
            isHeadingActive
              ? '!text-[var(--md-on-primary-container)] bg-[var(--md-primary-container)]'
              : ''
          }`}
        >
          {isHeadingActive ? <Navigation className="w-5 h-5" /> : <Compass className="w-5 h-5" />}
        </button>

        <button
          type="button"
          onClick={onToggle25D}
          aria-pressed={view25D}
          aria-label={view25D ? 'Switch to 2D flat map' : 'Switch to 3D vector view'}
          title={view25D ? 'Vector 3D View (V)' : '2D Top-Down (V)'}
          className={`${TOOL_BTN_CLS} text-[11px] font-bold tracking-tight whitespace-nowrap ${
            view25D
              ? '!text-[var(--md-on-primary-container)] bg-[var(--md-primary-container)]'
              : ''
          }`}
        >
          {view25D ? '3D' : '2D'}
        </button>

        <button
          type="button"
          onClick={onOverviewCity}
          aria-label="Fit whole Paradise City"
          title="Fit whole city"
          className={TOOL_BTN_CLS}
        >
          <Maximize2 className="w-4 h-4" />
        </button>
      </div>

      <div className="flex flex-col rounded-2xl bg-[var(--md-surface)]/95 border border-[var(--md-outline)] shadow-md overflow-hidden divide-y divide-[var(--md-outline)]">
        <button
          type="button"
          onClick={onZoomIn}
          aria-label="Zoom in"
          title="Zoom in (+)"
          className={TOOL_BTN_CLS}
        >
          <Plus className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={onZoomOut}
          aria-label="Zoom out"
          title="Zoom out (-)"
          className={TOOL_BTN_CLS}
        >
          <Minus className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
