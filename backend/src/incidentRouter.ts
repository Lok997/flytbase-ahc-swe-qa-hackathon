import { Router } from 'express';
import type { IncidentStore } from './incidents.js';
import { getBugFlags, setBugFlags } from './bugFlags.js';
import type { BugFlags } from './bugFlags.js';

export function incidentRouter(store: IncidentStore): Router {
  const r = Router();

  r.get('/bugs', (_req, res) => res.json(getBugFlags()));
  r.post('/bugs', (req, res) => {
    const body = req.body as Partial<BugFlags>;
    for (const key of Object.keys(body ?? {}) as Array<keyof BugFlags>) {
      if (!(key in getBugFlags())) return res.status(400).json({ error: `unknown bug flag: ${key}` });
      if (typeof body[key] !== 'boolean') return res.status(400).json({ error: `${key} must be a boolean` });
    }
    res.json(setBugFlags(body));
  });

  r.get('/incidents', (_req, res) => res.json({ incidents: store.list() }));

  r.post('/incidents', (req, res) => {
    const { title, creatorName } = req.body as { title?: unknown; creatorName?: unknown };
    if (typeof title !== 'string' || !title.trim()) return res.status(400).json({ error: 'title is required' });
    if (typeof creatorName !== 'string' || !creatorName.trim()) return res.status(400).json({ error: 'creatorName is required' });
    res.status(201).json(store.start(title.trim(), creatorName.trim()));
  });

  r.get('/incidents/:id', (req, res) => {
    const state = store.state(req.params.id);
    if (!state) return res.status(404).json({ error: 'incident not found' });
    res.json(state);
  });

  r.post('/incidents/:id/join', (req, res) => {
    const { name, lat, lng } = req.body as { name?: unknown; lat?: unknown; lng?: unknown };
    if (typeof name !== 'string' || !name.trim()) return res.status(400).json({ error: 'name is required' });
    if (lat !== undefined && typeof lat !== 'number') return res.status(400).json({ error: 'lat must be a number' });
    if (lng !== undefined && typeof lng !== 'number') return res.status(400).json({ error: 'lng must be a number' });
    const result = store.join(req.params.id, name.trim(), typeof lat === 'number' ? lat : null, typeof lng === 'number' ? lng : null);
    if (result === null) return res.status(404).json({ error: 'incident not found or ended' });
    if (typeof result === 'object' && 'duplicate' in result) return res.status(409).json({ error: 'participant name already joined' });
    res.status(201).json({ participant: result });
  });

  r.post('/incidents/:id/leave', (req, res) => {
    const participantId = (req.body as { participantId?: unknown })?.participantId;
    if (typeof participantId !== 'string' || !participantId) return res.status(400).json({ error: 'participantId is required' });
    if (!store.leave(req.params.id, participantId)) return res.status(404).json({ error: 'incident or participant not found' });
    res.json({ ok: true });
  });

  r.post('/incidents/:id/end', (req, res) => {
    const actor = (req.body as { actor?: unknown })?.actor;
    const state = store.end(req.params.id, typeof actor === 'string' && actor.trim() ? actor.trim() : 'unknown');
    if (!state) return res.status(404).json({ error: 'incident not found' });
    res.json(state);
  });

  r.post('/incidents/:id/markers', (req, res) => {
    const { label, note, lat, lng, createdBy } = req.body as {
      label?: unknown;
      note?: unknown;
      lat?: unknown;
      lng?: unknown;
      createdBy?: unknown;
    };
    if (typeof label !== 'string' || !label.trim()) return res.status(400).json({ error: 'label is required' });
    if (typeof note !== 'string') return res.status(400).json({ error: 'note is required' });
    if (typeof lat !== 'number' || typeof lng !== 'number') return res.status(400).json({ error: 'lat and lng are required numbers' });
    if (typeof createdBy !== 'string' || !createdBy.trim()) return res.status(400).json({ error: 'createdBy is required' });
    const marker = store.addMarker(req.params.id, { label: label.trim(), note, lat, lng, createdBy: createdBy.trim() });
    if (!marker) return res.status(404).json({ error: 'incident not found' });
    res.status(201).json({ marker });
  });

  r.post('/incidents/:id/messages', (req, res) => {
    const { senderName, text, target } = req.body as { senderName?: unknown; text?: unknown; target?: unknown };
    if (typeof senderName !== 'string' || !senderName.trim()) return res.status(400).json({ error: 'senderName is required' });
    if (typeof text !== 'string' || !text.trim()) return res.status(400).json({ error: 'text is required' });
    if (target !== undefined && (typeof target !== 'string' || !target.trim())) return res.status(400).json({ error: 'target must be all or a participant id' });
    const message = store.addMessage(req.params.id, senderName.trim(), text.trim(), target === undefined ? 'all' : (target as string).trim());
    if (!message) return res.status(404).json({ error: 'incident not found' });
    res.status(201).json({ message });
  });

  return r;
}
