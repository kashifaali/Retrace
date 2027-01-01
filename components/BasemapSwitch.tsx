'use client';
import { BASEMAPS, useBasemap } from '@/lib/basemap';

/** Satellite / Streets / Off. `name` keeps two switches on one page independent. */
export default function BasemapSwitch({ name, onChange }: { name: string; onChange?: () => void }) {
  const [basemap, setBasemap] = useBasemap();
  return (
    <fieldset className="segmented">
      <legend className="visually-hidden">Map background</legend>
      {BASEMAPS.map(({ id, label }) => (
        <label key={id}>
          <input
            type="radio" name={name} value={id} checked={basemap === id}
            onChange={() => { onChange?.(); setBasemap(id); }}
          />
          <span>{label}</span>
        </label>
      ))}
    </fieldset>
  );
}
