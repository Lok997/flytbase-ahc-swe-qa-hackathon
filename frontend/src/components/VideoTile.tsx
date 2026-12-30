import { useEffect, useRef, useState } from 'react';
import { useTelemetryStore } from '../store/telemetry.store';
import { TESTIDS } from '../testids';
import { playWhep, type WhepState } from './whep';
import { useIncidentStore } from '../store/incident.store';
import { socketClient } from '../socket/socket-client';

export function VideoTile() {
  const selected = useTelemetryStore((s) => s.selectedDeviceId);
  const devices = useTelemetryStore((s) => s.devices);
  const device = devices.find((d) => d.id === selected);
  const droneId = device?.type === 'drone' ? device.id : device?.droneId;
  const video = useTelemetryStore((s) => (droneId ? s.data[droneId]?.video : undefined));
  const videoRef = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<WhepState>('connecting');
  const staleVideoLabel = useIncidentStore((s) => s.bugs.BUG_STALE_VIDEO_LABEL);
  const alwaysLive = useIncidentStore((s) => s.bugs.BUG_ALWAYS_LIVE_TELEMETRY);
  const lastTelemetryAt = useTelemetryStore((s) => (droneId ? s.lastTelemetryAt[droneId] : undefined));
  const [, setTick] = useState(0);
  const staleUrlRef = useRef<string | null>(null);

  useEffect(() => {
    const interval = window.setInterval(() => setTick((tick) => tick + 1), 1000);
    return () => window.clearInterval(interval);
  }, []);
  useEffect(() => {
    if (!staleVideoLabel && video?.url) staleUrlRef.current = video.url;
  }, [staleVideoLabel, video?.url]);
  if (staleVideoLabel && !staleUrlRef.current && video?.url) staleUrlRef.current = video.url;

  const effectiveUrl = staleVideoLabel ? staleUrlRef.current : video?.url;
  const enabled = video?.enabled === true && !!effectiveUrl;

  useEffect(() => {
    const el = videoRef.current;
    if (!enabled || !el || !effectiveUrl) return;
    return playWhep(effectiveUrl, el, setState);
  }, [enabled, effectiveUrl]);

  const label = !enabled ? 'off' : state === 'playing' ? 'live' : state;
  const age = lastTelemetryAt ? Date.now() - lastTelemetryAt : Number.POSITIVE_INFINITY;
  const freshness = alwaysLive ? 'Live' : socketClient.status !== 'connected' || age > 30000
    ? 'Disconnected'
    : age > 10000
      ? 'Stale'
      : 'Live';

  return (
    <div className="video-tile">
      <div className="video-header">
        <span>FPV {device?.name ? `· ${device.name}` : ''}</span>
        <div className="video-badges">
          <span data-testid={TESTIDS.droneFreshness} className={`freshness freshness-${freshness.toLowerCase()}`}>{freshness}</span>
          <span className={`muted video-state video-state-${label}`} data-testid={TESTIDS.videoState}>
            {label}
          </span>
        </div>
      </div>
      {enabled ? (
        <video
          data-testid={TESTIDS.videoPlayer}
          data-video-url={effectiveUrl ?? ''}
          data-state={state}
          ref={videoRef}
          autoPlay
          muted
          playsInline
          className="video-player"
        />
      ) : (
        <div className="video-placeholder" data-testid={TESTIDS.videoPlayer} data-video-url="" data-state="off">
          Video off
        </div>
      )}
    </div>
  );
}
