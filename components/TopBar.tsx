import { ChartColumn, FolderOpen, Map } from 'lucide-react';
import { Logo } from './icons';

export type Tab = 'map' | 'insights';
const TABS = [
  { id: 'map', label: 'Map', Icon: Map },
  { id: 'insights', label: 'Insights', Icon: ChartColumn },
] as const;

type Props = { tab: Tab; onTab: (tab: Tab) => void; isSample: boolean; onOpenAnother: () => void };

export default function TopBar({ tab, onTab, isSample, onOpenAnother }: Props) {
  return (
    <header className="topbar">
      <p className="brand"><Logo />Retrace</p>
      <nav className="tabs" aria-label="Views">
        {TABS.map(({ id, label, Icon }) => (
          <button key={id} type="button" aria-current={tab === id ? 'page' : undefined} onClick={() => onTab(id)}>
            <Icon size={16} aria-hidden="true" />{label}
          </button>
        ))}
      </nav>
      {isSample && <p className="sample-badge">Fictional sample data</p>}
      <button className="button open-file" type="button" onClick={onOpenAnother}>
        <FolderOpen size={16} aria-hidden="true" /><span>Open file</span>
      </button>
    </header>
  );
}
