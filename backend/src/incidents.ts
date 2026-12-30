import { randomUUID } from 'node:crypto';
import type { Router } from 'express';
import type {
  AuditEvent,
  ChatMessage,
  Incident,
  IncidentMarker,
  IncidentState,
  Participant,
} from '@cockpit/protocol';
import { isBugEnabled } from './bugFlags.js';

export interface IncidentBroadcaster {
  emit: (event: string, payload: unknown) => void;
}

interface IncidentRecord {
  incident: Incident;
  participants: Participant[];
  markers: IncidentMarker[];
  messages: ChatMessage[];
  auditEvents: AuditEvent[];
}

export class IncidentStore {
  private readonly records = new Map<string, IncidentRecord>();

  constructor(private broadcaster: IncidentBroadcaster) {}

  list(): Incident[] {
    return [...this.records.values()]
      .map((record) => record.incident)
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  state(id: string): IncidentState | null {
    const record = this.records.get(id);
    return record ? this.snapshot(record) : null;
  }

  start(title: string, createdBy: string): IncidentState {
    const now = Date.now();
    const record: IncidentRecord = {
      incident: {
        id: randomUUID(),
        title,
        status: 'active',
        createdAt: now,
        endedAt: null,
        createdBy,
      },
      participants: [],
      markers: [],
      messages: [],
      auditEvents: [],
    };
    this.records.set(record.incident.id, record);
    record.participants.push({
      id: randomUUID(),
      name: createdBy,
      role: 'creator',
      joinedAt: now,
      lat: null,
      lng: null,
      isActive: true,
    });
    this.addAudit(record, 'incident.started', createdBy, `Incident "${title}" started`);
    this.broadcastUpdated(record);
    return this.snapshot(record);
  }

  join(id: string, name: string, lat: number | null, lng: number | null): Participant | { duplicate: true } | null {
    const record = this.records.get(id);
    if (!record || record.incident.status !== 'active') return null;

    const existing = record.participants.find(
      (participant) => participant.isActive && participant.name.toLowerCase() === name.toLowerCase(),
    );
    if (existing && !isBugEnabled('BUG_DOUBLE_JOIN')) return { duplicate: true };

    const participant: Participant = {
      id: randomUUID(),
      name,
      role: name.toLowerCase() === record.incident.createdBy.toLowerCase() ? 'creator' : 'participant',
      joinedAt: Date.now(),
      lat,
      lng,
      isActive: true,
    };
    record.participants.push(participant);
    this.addAudit(record, 'participant.joined', name, `${name} joined the incident`);
    this.broadcastUpdated(record);
    return participant;
  }

  leave(id: string, participantId: string): boolean {
    const record = this.records.get(id);
    if (!record) return false;
    const participant = record.participants.find((item) => item.id === participantId);
    if (!participant) return false;
    participant.isActive = false;
    this.addAudit(record, 'participant.left', participant.name, `${participant.name} left the incident`);
    this.broadcastUpdated(record);
    return true;
  }

  end(id: string, actor: string): IncidentState | null {
    const record = this.records.get(id);
    if (!record) return null;
    if (record.incident.status === 'active') {
      record.incident.status = 'ended';
      record.incident.endedAt = Date.now();
      this.addAudit(record, 'incident.ended', actor, `Incident "${record.incident.title}" ended`);
    }
    this.broadcastUpdated(record);
    return this.snapshot(record);
  }

  addMarker(id: string, input: { label: string; note: string; lat: number; lng: number; createdBy: string }): IncidentMarker | null {
    const record = this.records.get(id);
    if (!record) return null;
    const marker: IncidentMarker = {
      id: randomUUID(),
      incidentId: id,
      label: input.label,
      note: input.note,
      lat: input.lat,
      lng: input.lng,
      createdBy: input.createdBy,
      createdAt: Date.now(),
    };
    record.markers.push(marker);
    this.addAudit(record, 'marker.added', input.createdBy, `Added marker "${input.label}"`);
    if (!isBugEnabled('BUG_DROP_MARKER_SYNC')) {
      this.broadcastUpdated(record);
      this.broadcaster.emit('incident:marker', { incidentId: id, marker });
    }
    return marker;
  }

  addMessage(id: string, senderName: string, text: string, target: 'all' | string): ChatMessage | null {
    const record = this.records.get(id);
    if (!record) return null;
    const message: ChatMessage = {
      id: randomUUID(),
      incidentId: id,
      senderName,
      text,
      target,
      createdAt: Date.now(),
    };
    record.messages.push(message);
    this.addAudit(record, 'message.sent', senderName, target === 'all' ? 'Sent a message to all participants' : `Sent a targeted message`);
    this.broadcastUpdated(record);
    this.broadcaster.emit('incident:message', { incidentId: id, message });
    return message;
  }

  private addAudit(record: IncidentRecord, type: string, actor: string, message: string): void {
    if (isBugEnabled('BUG_MISSING_AUDIT_EVENT')) return;
    const event: AuditEvent = {
      id: randomUUID(),
      incidentId: record.incident.id,
      type,
      actor,
      message,
      timestamp: Date.now(),
    };
    record.auditEvents.push(event);
    this.broadcaster.emit('incident:event', { incidentId: record.incident.id, event });
  }

  private broadcastUpdated(record: IncidentRecord): void {
    this.broadcaster.emit('incident:updated', this.snapshot(record));
  }

  private snapshot(record: IncidentRecord): IncidentState {
    return {
      incident: { ...record.incident },
      participants: record.participants.map((item) => ({ ...item })),
      markers: record.markers.map((item) => ({ ...item })),
      messages: record.messages.map((item) => ({ ...item })),
      auditEvents: record.auditEvents.map((item) => ({ ...item })),
    };
  }
}
