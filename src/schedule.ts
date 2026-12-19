import { DateTime } from 'luxon';
import meta from '../data/meta.json' with { type: 'json' };
import { ToolError } from './access.ts';
import { now, type Session, type Store } from './store.ts';

const clock = DateTime.fromISO(now, { zone: meta.timezone });
export function upcoming(s: Session) {
  return s.status === 'scheduled' && Date.parse(s.start) > clock.toMillis();
}

export function sessionView(s: Session) {
  const { session_id, student_id, type, mentor_name, start, duration_min, status } = s;
  return {
    session_id,
    student_id,
    type,
    mentor_name,
    start,
    duration_min,
    status,
    summary: s.summary_for_family || null,
  };
}

function reject(message: string): never {
  throw new ToolError('invalid_request', message);
}

export function checkMove(store: Store, session: Session, requested: string) {
  if (!upcoming(session)) reject('Only upcoming scheduled sessions can move.');
  if (!/(Z|[+-]\d{2}:?\d{2})$/.test(requested)) {
    throw new ToolError('needs_clarification', 'Confirm the timezone before moving the session.');
  }
  const start = DateTime.fromISO(requested, { zone: meta.timezone });
  if (!start.isValid || start <= clock) reject('Choose a valid future time with a timezone.');
  if (start.toMillis() === Date.parse(session.start)) reject('Choose a different time.');

  // F017 supersedes F002. Notice is measured against the original booking.
  if (Date.parse(session.start) < clock.plus({ hours: 12 }).toMillis())
    reject('At least 12 hours of notice are required.');
  const moves = store.actions.filter(
    (a) =>
      a.tool === 'reschedule_session' &&
      a.student_id === session.student_id &&
      a.at.slice(0, 7) === now.slice(0, 7),
  );
  if (moves.length >= 3) reject('Monthly limit of three changes reached.');

  const end = start.plus({ minutes: session.duration_min });
  const breakStart = DateTime.fromISO('2026-12-30', { zone: meta.timezone });
  if (start < breakStart.plus({ days: 5 }) && end > breakStart)
    reject('Winter break runs from December 30 through January 3.');

  for (const other of store.sessions) {
    if (other === session || other.status !== 'scheduled') continue;
    if (other.student_id !== session.student_id && other.mentor_id !== session.mentor_id) continue;
    const otherStart = Date.parse(other.start);
    const otherEnd = otherStart + other.duration_min * 60000;
    // Touching endpoints are safe. Even one minute of overlap is not.
    if (start.toMillis() < otherEnd && end.toMillis() > otherStart)
      reject('This slot is unavailable. Choose another time.');
  }
}
