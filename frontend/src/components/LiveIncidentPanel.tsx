import { useEffect, useState } from 'react';
import type { ChatMessage, IncidentMarker, IncidentState } from '@cockpit/protocol';
import { apiFetch } from '../api/client';
import { socketClient } from '../socket/socket-client';
import { useIncidentStore, type BugFlags } from '../store/incident.store';

type Tab = 'incident' | 'history';

export function LiveIncidentPanel() {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>('incident');
  const [title, setTitle] = useState('Control room incident');
  const [name, setName] = useState('');
  const [participantId, setParticipantId] = useState<string | null>(null);
  const [markerLabel, setMarkerLabel] = useState('');
  const [markerNote, setMarkerNote] = useState('');
  const [markerLat, setMarkerLat] = useState('');
  const [markerLng, setMarkerLng] = useState('');
  const [chatText, setChatText] = useState('');
  const [chatTarget, setChatTarget] = useState('all');
  const [error, setError] = useState('');

  const incidents = useIncidentStore((s) => s.incidents);
  const current = useIncidentStore((s) => s.current);
  const joining = useIncidentStore((s) => s.joining);
  const bugs = useIncidentStore((s) => s.bugs);
  const setIncidents = useIncidentStore((s) => s.setIncidents);
  const setCurrent = useIncidentStore((s) => s.setCurrent);
  const setBugs = useIncidentStore((s) => s.setBugs);
  const setJoining = useIncidentStore((s) => s.setJoining);
  const applyUpdate = useIncidentStore((s) => s.applyUpdate);

  const refreshIncidents = async () => {
    try {
      const response = await apiFetch<{ incidents: typeof incidents }>('/api/incidents');
      setIncidents(response.incidents);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  useEffect(() => {
    void apiFetch<BugFlags>('/api/bugs').then(setBugs).catch(() => undefined);
    void refreshIncidents();

    const updated = socketClient.subscribe('incident:updated', (payload) => applyUpdate(payload as IncidentState));
    const marker = socketClient.subscribe('incident:marker', (payload) => {
      const value = payload as { incidentId: string; marker: IncidentMarker };
      const selected = useIncidentStore.getState().current;
      if (selected?.incident.id === value.incidentId) {
        setCurrent({
          ...selected,
          markers: selected.markers.some((item) => item.id === value.marker.id)
            ? selected.markers
            : [...selected.markers, value.marker],
        });
      }
    });
    const message = socketClient.subscribe('incident:message', (payload) => {
      const value = payload as { incidentId: string; message: ChatMessage };
      const selected = useIncidentStore.getState().current;
      if (selected?.incident.id === value.incidentId) {
        setCurrent({
          ...selected,
          messages: selected.messages.some((item) => item.id === value.message.id)
            ? selected.messages
            : [...selected.messages, value.message],
        });
      }
    });
    const event = socketClient.subscribe('incident:event', () => {
      void refreshIncidents();
    });

    const handleMapClick = (windowEvent: Event) => {
      const detail = (windowEvent as CustomEvent<{ lat: number; lng: number }>).detail;
      setMarkerLat(detail.lat.toFixed(6));
      setMarkerLng(detail.lng.toFixed(6));
    };
    window.addEventListener('incident-map-click', handleMapClick);

    return () => {
      updated();
      marker();
      message();
      event();
      window.removeEventListener('incident-map-click', handleMapClick);
    };
  }, [applyUpdate, setBugs, setCurrent, setIncidents]);

  const startIncident = async () => {
    if (!name.trim()) return setError('Enter your name');
    setError('');
    try {
      const state = await apiFetch<IncidentState>('/api/incidents', {
        method: 'POST',
        body: { title: title.trim(), creatorName: name.trim() },
      });
      setCurrent(state);
      setParticipantId(state.participants.find((participant) =>
        participant.name.toLowerCase() === name.trim().toLowerCase() && participant.isActive,
      )?.id ?? null);
      await refreshIncidents();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const joinIncident = async (incidentId: string) => {
    if (!name.trim()) return setError('Enter your name');
    if (joining && !bugs.BUG_DOUBLE_JOIN) return;
    setJoining(true);
    setError('');
    try {
      const response = await apiFetch<{ participant: { id: string } }>(`/api/incidents/${incidentId}/join`, {
        method: 'POST',
        body: { name: name.trim() },
      });
      setParticipantId(response.participant.id);
      const state = await apiFetch<IncidentState>(`/api/incidents/${incidentId}`);
      setCurrent(state);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setJoining(false);
    }
  };

  const leaveIncident = async () => {
    if (!current || !participantId) return;
    await apiFetch(`/api/incidents/${current.incident.id}/leave`, {
      method: 'POST',
      body: { participantId },
    }).catch((e) => setError((e as Error).message));
    setParticipantId(null);
  };

  const endIncident = async () => {
    if (!current) return;
    try {
      const state = await apiFetch<IncidentState>(`/api/incidents/${current.incident.id}/end`, {
        method: 'POST',
        body: { actor: name.trim() || current.incident.createdBy },
      });
      setCurrent(state);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const useMapCenter = () => {
    const handle = (event: Event) => {
      const detail = (event as CustomEvent<{ lat: number; lng: number }>).detail;
      setMarkerLat(detail.lat.toFixed(6));
      setMarkerLng(detail.lng.toFixed(6));
      window.removeEventListener('incident-map-center', handle);
    };
    window.addEventListener('incident-map-center', handle);
    window.dispatchEvent(new Event('incident-request-map-center'));
  };

  const dropMarker = async () => {
    if (!current || !markerLabel.trim()) return setError('Marker label is required');
    const lat = Number(markerLat);
    const lng = Number(markerLng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return setError('Choose a map point or enter lat/lng');
    try {
      await apiFetch<{ marker: IncidentMarker }>(`/api/incidents/${current.incident.id}/markers`, {
        method: 'POST',
        body: {
          label: markerLabel.trim(),
          note: markerNote.trim(),
          lat,
          lng,
          createdBy: name.trim() || current.incident.createdBy,
        },
      });
      setMarkerLabel('');
      setMarkerNote('');
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const sendMessage = async () => {
    if (!current || !chatText.trim()) return;
    try {
      await apiFetch<{ message: ChatMessage }>(`/api/incidents/${current.incident.id}/messages`, {
        method: 'POST',
        body: {
          senderName: name.trim() || current.incident.createdBy,
          text: chatText.trim(),
          target: chatTarget,
        },
      });
      setChatText('');
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <aside className={`incident-panel ${open ? 'open' : 'closed'}`}>
      <button data-testid="live-incident-toggle" className="incident-toggle" type="button" onClick={() => setOpen((value) => !value)}>
        {open ? '×' : 'Live Incident'}
      </button>
      {open && (
        <div className="incident-content">
          <div className="incident-tabs">
            <button type="button" className={tab === 'incident' ? 'active' : ''} onClick={() => setTab('incident')}>Incident</button>
            <button data-testid="live-incident-history" type="button" className={tab === 'history' ? 'active' : ''} onClick={() => setTab('history')}>History</button>
          </div>
          {error && <div className="incident-error">{error}</div>}
          {!current ? (
            <div className="incident-section">
              <label>Name</label>
              <input data-testid="live-incident-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Lokesh" />
              <label>Incident title</label>
              <input data-testid="live-incident-title" value={title} onChange={(e) => setTitle(e.target.value)} />
              <button data-testid="live-incident-start" className="btn btn-primary btn-small" type="button" onClick={() => void startIncident()}>
                Start Incident
              </button>
              <h2>Active incidents</h2>
              {incidents.filter((item) => item.status === 'active').map((item) => (
                <div className="incident-list-row" key={item.id}>
                  <div><strong>{item.title}</strong><small>{item.createdBy}</small></div>
                  <button
                    data-testid="live-incident-join"
                    className="btn btn-small"
                    type="button"
                    disabled={joining && !bugs.BUG_DOUBLE_JOIN}
                    onClick={() => void joinIncident(item.id)}
                  >
                    {joining ? 'Joining…' : 'Join'}
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <>
              <div className="incident-heading">
                <div><strong>{current.incident.title}</strong><small>{current.incident.status}</small></div>
              </div>
              {tab === 'incident' ? (
                <>
                  <div className="incident-actions">
                    {participantId && <button data-testid="live-incident-leave" className="btn btn-small" type="button" onClick={() => void leaveIncident()}>Leave</button>}
                    {current.incident.status === 'active' && (
                      <button data-testid="live-incident-end" className="btn-danger btn-small" type="button" onClick={() => void endIncident()}>End Incident</button>
                    )}
                  </div>
                  <section className="incident-section">
                    <h2>Participants</h2>
                    <div data-testid="live-incident-participants">
                    {current.participants.filter((participant) => participant.isActive).map((participant) => (
                      <div className="participant-row" key={participant.id}>
                        <span>{participant.name}</span><small>{participant.role}</small>
                      </div>
                    ))}
                    </div>
                  </section>
                  <section className="incident-section">
                    <h2>Drop marker</h2>
                    <input data-testid="live-incident-marker-label" value={markerLabel} onChange={(e) => setMarkerLabel(e.target.value)} placeholder="Marker label" />
                    <input data-testid="live-incident-marker-note" value={markerNote} onChange={(e) => setMarkerNote(e.target.value)} placeholder="Optional note" />
                    <div className="incident-grid">
                      <input data-testid="live-incident-marker-lat" value={markerLat} onChange={(e) => setMarkerLat(e.target.value)} placeholder="Latitude" />
                      <input data-testid="live-incident-marker-lng" value={markerLng} onChange={(e) => setMarkerLng(e.target.value)} placeholder="Longitude" />
                    </div>
                    <div className="incident-actions">
                      <button data-testid="live-incident-marker-center" className="btn btn-small" type="button" onClick={useMapCenter}>Use map center</button>
                      <button data-testid="live-incident-marker-drop" className="btn btn-primary btn-small" type="button" onClick={() => void dropMarker()}>Drop pin</button>
                    </div>
                    <div data-testid="live-incident-markers">
                      {current.markers.map((marker) => (
                        <div className="participant-row" key={marker.id}>
                          <span>{marker.label}</span><small>{marker.note || `${marker.lat.toFixed(4)}, ${marker.lng.toFixed(4)}`}</small>
                        </div>
                      ))}
                    </div>
                  </section>
                  <section className="incident-section">
                    <h2>Chat</h2>
                    <select value={chatTarget} onChange={(e) => setChatTarget(e.target.value)}>
                      <option value="all">Everyone</option>
                      {current.participants.filter((participant) => participant.isActive).map((participant) => (
                        <option key={participant.id} value={participant.id}>{participant.name}</option>
                      ))}
                    </select>
                    <div className="chat-list">
                      {current.messages.map((message) => (
                        <div key={message.id} className="chat-message">
                          <strong>{message.senderName}</strong>
                          <span>{message.target === 'all' ? '' : `→ ${message.target}`}</span>
                          <p>{message.text}</p>
                        </div>
                      ))}
                    </div>
                    <div className="chat-send">
                      <input data-testid="live-incident-chat-text" value={chatText} onChange={(e) => setChatText(e.target.value)} placeholder="Message" />
                      <button data-testid="live-incident-chat-send" className="btn btn-primary btn-small" type="button" onClick={() => void sendMessage()}>Send</button>
                    </div>
                  </section>
                </>
              ) : (
                <section className="incident-section history">
                  <h2>Audit timeline</h2>
                  {[...current.auditEvents].sort((a, b) => a.timestamp - b.timestamp).map((event) => (
                    <div className="history-row" key={event.id}>
                      <time>{new Date(event.timestamp).toLocaleTimeString()}</time>
                      <div><strong>{event.actor}</strong><span>{event.message}</span></div>
                    </div>
                  ))}
                </section>
              )}
            </>
          )}
        </div>
      )}
    </aside>
  );
}
