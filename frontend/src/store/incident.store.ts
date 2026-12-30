import { create } from 'zustand';
import type {
  AuditEvent,
  ChatMessage,
  Incident,
  IncidentMarker,
  IncidentState,
  Participant,
} from '@cockpit/protocol';

export interface BugFlags {
  BUG_DOUBLE_JOIN: boolean;
  BUG_STALE_VIDEO_LABEL: boolean;
  BUG_ALWAYS_LIVE_TELEMETRY: boolean;
  BUG_DROP_MARKER_SYNC: boolean;
  BUG_MISSING_AUDIT_EVENT: boolean;
}

interface IncidentStoreState {
  incidents: Incident[];
  current: IncidentState | null;
  bugs: BugFlags;
  joining: boolean;
  setIncidents: (incidents: Incident[]) => void;
  setCurrent: (state: IncidentState | null) => void;
  setBugs: (bugs: BugFlags) => void;
  setJoining: (joining: boolean) => void;
  applyUpdate: (state: IncidentState) => void;
  reset: () => void;
}

const defaultBugs: BugFlags = {
  BUG_DOUBLE_JOIN: false,
  BUG_STALE_VIDEO_LABEL: false,
  BUG_ALWAYS_LIVE_TELEMETRY: false,
  BUG_DROP_MARKER_SYNC: false,
  BUG_MISSING_AUDIT_EVENT: false,
};

export const useIncidentStore = create<IncidentStoreState>((set) => ({
  incidents: [],
  current: null,
  bugs: defaultBugs,
  joining: false,
  setIncidents: (incidents) => set({ incidents }),
  setCurrent: (current) => set({ current }),
  setBugs: (bugs) => set({ bugs }),
  setJoining: (joining) => set({ joining }),
  applyUpdate: (state) => set((s) => ({
    current: s.current?.incident.id === state.incident.id ? state : s.current,
    incidents: s.incidents.some((item) => item.id === state.incident.id)
      ? s.incidents.map((item) => (item.id === state.incident.id ? state.incident : item))
      : [state.incident, ...s.incidents],
  })),
  reset: () => set({ incidents: [], current: null, joining: false }),
}));
