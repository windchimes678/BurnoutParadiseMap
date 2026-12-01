import React, { useState } from 'react';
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
} from 'lucide-react';
import { DriveTheme, MapLayerVisibility, SpeedUnit } from '../types/navigation';

interface MapControlsProps {
  theme: DriveTheme;
  unit: SpeedUnit;
  followCar: boolean;
  headingUp: boolean;
  layers: MapLayerVisibility;
  onToggleTheme: () => void;
  onToggleHeadingUp: () => void;
  onRecenter: () => void;
  onOverviewCity: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onToggleLayer: (key: keyof MapLayerVisibility) => void;
  onToggleUnit: () => void;
}

const LAYER_LABELS: Array<{ key: keyof MapLayerVisibility; label: string }> = [
  { key: 'pois', label: 'Landmarks & Services (75)' },
  { key: 'trafficLanes', label: 'Traffic Lanes (B5TRAFFIC)' },
  { key: 'shortcuts', label: 'Alleys & Shortcuts' },
  { key: 'streetLabels', label: 'Street Names' },
  { key: 'collectibles', label: 'Smashes (400) & Billboards (120)' },
];

export const MapControls: React.FC<MapControlsProps> = ({
  theme,
  unit,
  followCar,
  headingUp,
  layers,
  onToggleTheme,
  onToggleHeadingUp,
  onRecenter,
  onOverviewCity,
  onZoomIn,
  onZoomOut,
  onToggleLayer,
  onToggleUnit,
}) => {
  const [layersOpen, setLayersOpen] = useState(false);

  const toolBtnCls =
    'min-h-[44px] min-w-[44px] flex items-center justify-center text-[var(--md-on-surface)] hover:bg-[var(--md-surface-variant)] active:bg-[var(--md-surface-container)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--md-primary)] transition-colors cursor-pointer';

  return (
    <div className="pointer-events-auto relative flex flex-col items-end gap-2">
      <div className="flex flex-col rounded-xl bg-[var(--md-surface)]/95 backdrop-blur-md border border-[var(--md-outline)] shadow-sm overflow-hidden divide-y divide-[var(--md-outline)]">
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={theme === 'dark' ? 'Switch to light map theme' : 'Switch to dark map theme'}
          title={theme === 'dark' ? 'Light theme' : 'Dark theme'}
          className={toolBtnCls}
        >
          {theme === 'dark' ? <Sun className="w-5 h-5 text-amber-400" /> : <Moon className="w-5 h-5" />}
        </button>

        <button
          type="button"
          onClick={() => setLayersOpen((o) => !o)}
          aria-label="Toggle map layers"
          aria-expanded={layersOpen}
          title="Map layers"
          className={`${toolBtnCls} ${
            layersOpen ? '!text-[var(--md-primary)] bg-[var(--md-primary-container)]' : ''
          }`}
        >
          <Layers className="w-5 h-5" />
        </button>

        <button
          type="button"
          onClick={onToggleHeadingUp}
          aria-label={headingUp ? 'Switch to North-Up' : 'Switch to Heading-Up'}
          title={headingUp ? 'Heading-Up' : 'North-Up'}
          className={`${toolBtnCls} ${
            headingUp
              ? '!text-[var(--md-on-primary-container)] bg-[var(--md-primary-container)]'
              : ''
          }`}
        >
          {headingUp ? <Navigation className="w-5 h-5" /> : <Compass className="w-5 h-5" />}
        </button>

        <button
          type="button"
          onClick={onRecenter}
          aria-label="Center on GPS marker"
          title="Center on GPS marker"
          className={`${toolBtnCls} ${
            !followCar
              ? '!text-[var(--md-on-primary-container)] bg-[var(--md-primary-container)]'
              : ''
          }`}
        >
          <LocateFixed className="w-5 h-5" />
        </button>

        <button
          type="button"
          onClick={onOverviewCity}
          aria-label="Fit whole Paradise City"
          title="Fit whole city"
          className={toolBtnCls}
        >
          <Maximize2 className="w-4 h-4" />
        </button>
      </div>

      <div className="hidden sm:flex flex-col rounded-xl bg-[var(--md-surface)]/95 backdrop-blur-md border border-[var(--md-outline)] shadow-sm overflow-hidden divide-y divide-[var(--md-outline)]">
        <button type="button" onClick={onZoomIn} aria-label="Zoom in" className={toolBtnCls}>
          <Plus className="w-4 h-4" />
        </button>
        <button type="button" onClick={onZoomOut} aria-label="Zoom out" className={toolBtnCls}>
          <Minus className="w-4 h-4" />
        </button>
      </div>

      {layersOpen && (
        <div className="absolute right-14 top-0 w-64 max-w-[calc(100vw-80px)] rounded-xl bg-[var(--md-surface)]/95 backdrop-blur-md border border-[var(--md-outline)] shadow-lg p-3 text-xs text-[var(--md-on-surface)]">
          <div className="font-semibold text-[var(--md-on-surface)] pb-2 border-b border-[var(--md-outline)]">
            Vector Map Layers
          </div>
          <div className="py-1.5 space-y-0.5">
            {LAYER_LABELS.map(({ key, label }) => (
              <label
                key={key}
                className="min-h-[40px] flex items-center justify-between gap-2 py-1.5 px-1.5 rounded-md hover:bg-[var(--md-surface-variant)] cursor-pointer"
              >
                <span className="truncate">{label}</span>
                <input
                  type="checkbox"
                  checked={layers[key]}
                  onChange={() => onToggleLayer(key)}
                  className="h-4 w-4 accent-[var(--md-primary)] rounded cursor-pointer shrink-0"
                />
              </label>
            ))}
          </div>
          <div className="pt-2 border-t border-[var(--md-outline)] flex items-center justify-between">
            <span className="text-[var(--md-on-surface-variant)]">Speed Unit</span>
            <div className="flex items-center gap-1 p-0.5 bg-[var(--md-surface-variant)] rounded-lg">
              <button
                type="button"
                onClick={unit === 'mph' ? undefined : onToggleUnit}
                className={`min-h-[32px] px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-primary)] cursor-pointer ${
                  unit === 'mph'
                    ? 'bg-[var(--md-surface)] text-[var(--md-on-surface)] shadow-xs'
                    : 'text-[var(--md-on-surface-variant)]'
                }`}
              >
                MPH
              </button>
              <button
                type="button"
                onClick={unit === 'kmh' ? undefined : onToggleUnit}
                className={`min-h-[32px] px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-primary)] cursor-pointer ${
                  unit === 'kmh'
                    ? 'bg-[var(--md-surface)] text-[var(--md-on-surface)] shadow-xs'
                    : 'text-[var(--md-on-surface-variant)]'
                }`}
              >
                KM/H
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
