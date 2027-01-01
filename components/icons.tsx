import {
  Bike, Briefcase, Bus, Car, CarTaxiFront, Footprints, House, MapPin, Motorbike, Plane, Route, Ship, TrainFront,
  TramFront, type LucideIcon,
} from 'lucide-react';
import type { Visit } from '@/lib/types';

const MODE_ICONS: Record<string, LucideIcon> = {
  Walking: Footprints, Running: Footprints, Hiking: Footprints, Cycling: Bike, Driving: Car, Motorcycle: Motorbike,
  Taxi: CarTaxiFront, Bus, Train: TrainFront, Subway: TrainFront, Tram: TramFront, Ferry: Ship, Flight: Plane,
};

export function ModeIcon({ mode, size = 16 }: { mode: string; size?: number }) {
  const Icon = MODE_ICONS[mode] ?? Route;
  return <Icon size={size} aria-hidden="true" />;
}

export function PlaceIcon({ label, size = 14 }: { label: Visit['label']; size?: number }) {
  const Icon = label === 'Home' ? House : label === 'Work' ? Briefcase : MapPin;
  return <Icon size={size} aria-hidden="true" />;
}

/** The app's mark: a route between two points. */
export function Logo() {
  return (
    <svg className="logo" viewBox="0 0 28 28" aria-hidden="true">
      <path d="M7 21c0-8 14-5 14-13" />
      <circle cx="7" cy="21" r="3.5" /><circle cx="21" cy="7" r="3.5" />
    </svg>
  );
}
