import { ArrowLeft, FileUp, ShieldCheck, TriangleAlert } from 'lucide-react';
import { privacyNote, useBasemap } from '@/lib/basemap';
import type { LoadError } from '@/lib/loader';
import BasemapSwitch from './BasemapSwitch';
import { Logo } from './icons';
import RoadVideo from './RoadVideo';
import VideoGuide from './VideoGuide';

type Props = {
  progress: string;
  error: LoadError | null;
  dragging: boolean;
  onFiles: (files: File[]) => void;
  onBack: (() => void) | null;
};

export default function Welcome({ progress, error, dragging, onFiles, onBack }: Props) {
  const [basemap] = useBasemap();

  return (
    <main className="welcome" aria-busy={Boolean(progress)}>
      <RoadVideo />
      <div className="welcome-intro">
        <p className="brand"><Logo />Retrace</p>
        <h1>Your Google Timeline, replayed on a real map.</h1>
        <p className="lede">
          Open your export to see every recorded visit and journey, day by day, and play them back over
          satellite imagery.
        </p>
        <p className="assurance">
          <ShieldCheck size={20} aria-hidden="true" />
          Your file is read in this browser tab. It is never uploaded.
        </p>
        {onBack && <button className="button" type="button" onClick={onBack}><ArrowLeft size={16} aria-hidden="true" />Back to my timeline</button>}
      </div>

      <div className="welcome-panel">
        <div className={`dropzone ${dragging ? 'over' : ''}`}>
          <input
            id="file-input" className="visually-hidden" type="file" multiple
            accept=".json,.zip,application/json,application/zip"
            onChange={(e) => {
              const files = [...(e.target.files ?? [])];
              e.target.value = ''; // lets the same file be chosen again
              onFiles(files);
            }}
          />
          <FileUp size={28} aria-hidden="true" />
          <p><strong>Drop your Timeline file here</strong>.json or .zip. Choose several to combine them.</p>
          <label htmlFor="file-input" className="button primary">Choose file</label>
          <p className="load-status" role="status">{progress}</p>
        </div>

        {error && <ErrorBox error={error} />}

        <section className="background-choice">
          <h2>Map background</h2>
          <BasemapSwitch name="welcome-background" />
          <p>{privacyNote(basemap)}</p>
          {basemap !== 'none' && (
            <p>The video behind this page comes from Mixkit, whose servers also see your IP address. Off removes both.</p>
          )}
        </section>

        <ExportHelp key={error?.settings ? 'open' : 'closed'} open={Boolean(error?.settings)} />
      </div>

      <VideoGuide />
    </main>
  );
}

function ErrorBox({ error }: { error: LoadError }) {
  const { settings } = error;
  return (
    <div id="load-error" className="load-error" role="alert">
      <strong><TriangleAlert size={18} aria-hidden="true" />{error.message}</strong>
      <p>{error.detail}</p>
      {settings && settings.devicesWithData.length > 0 && (
        <p>Devices listed as holding Timeline data: {settings.devicesWithData.join(', ')}.</p>
      )}
      {settings?.retentionDays && (
        <p>
          Auto-delete is set to {settings.retentionDays} days, so older history may already be gone.
          Export soon to keep what is left.
        </p>
      )}
    </div>
  );
}

function ExportHelp({ open }: { open: boolean }) {
  return (
    <details className="export-help" open={open}>
      <summary>Written steps for Android and iPhone</summary>
      <h3>Android</h3>
      <ol>
        <li>Open the phone’s Settings, not Google Maps.</li>
        <li>Go to Location, Location services, Timeline.</li>
        <li>Tap Export Timeline data and save the file.</li>
        <li>Copy that .json file to this computer.</li>
      </ol>
      <h3>iPhone</h3>
      <ol>
        <li>In Google Maps, tap your picture, then Settings.</li>
        <li>Open Personal content (or Location and privacy).</li>
        <li>Tap Export Timeline data and save the file.</li>
      </ol>
      <p>
        Menu names vary a little between versions. Google Takeout no longer includes visits or routes
        stored on your phone; older Takeout downloads that do contain them still work here.
      </p>
    </details>
  );
}
