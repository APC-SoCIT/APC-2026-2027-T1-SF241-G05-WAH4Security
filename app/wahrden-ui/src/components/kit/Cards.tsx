import { useState } from 'react';
import { Button } from '../ui/Button';
import { Chip } from '../ui/Chip';
import { OutcomeBadge, SessionStatusBadge, SeverityBadge } from '../ui/Chip';
import { Textarea } from '../ui/Form';
import { Dialog } from '../ui/Dialog';
import { daysBetween, formatDateTime } from '../../lib/format';
import { useStore } from '../../lib/store';
import type { AuditEvent, ChangeRequest, RequestCategory, SessionEntry } from '../../lib/types';

/** Core pattern 10: label late items with the word Overdue and how many days. */
export function OverdueChip({ dueAt, now }: { dueAt: string; now: Date }) {
  const days = daysBetween(dueAt, now);
  if (days < 1) return null;
  return <Chip tone="danger">{`Overdue · ${days} ${days === 1 ? 'day' : 'days'}`}</Chip>;
}

const CATEGORY_LABEL: Record<RequestCategory, string> = {
  FACILITY_USER_ONBOARDING: 'New account',
  FACILITY_USER_ACCESS_CHANGE: 'Access change',
  FACILITY_MODULE_CHANGE: 'Module',
};

/** Questionnaire Section 6: the Tech Team reviews user onboarding and access changes; the Health Program Partner manages facility module availability. */
const REVIEWER_OFFICE: Record<RequestCategory, string> = {
  FACILITY_USER_ONBOARDING: 'Tech Team',
  FACILITY_USER_ACCESS_CHANGE: 'Tech Team',
  FACILITY_MODULE_CHANGE: 'Health Program Partner',
};

export type Decision = 'approved' | 'modified' | 'rejected';

interface ChangeRequestCardProps {
  request: ChangeRequest;
  now: Date;
  onDecide: (id: string, decision: Decision, reason: string) => void;
  onApply: (id: string) => void;
}

/**
 * WAH4Security kit. A pending onboarding, access-change or module-change request.
 * Decisions: Approve, Approve with changes (reason required) or Reject (reason required).
 * Approval is not execution: an approved request still needs "Apply change".
 */
export function ChangeRequestCard({ request, now, onDecide, onApply }: ChangeRequestCardProps) {
  const { me } = useStore();
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const pending = request.status === 'pending';
  const waitingToApply = (request.status === 'approved' || request.status === 'modified') && !request.applied;

  const needReason = (decision: Decision, message: string) => {
    if (reason.trim() === '') { setError(message); return; }
    onDecide(request.id, decision, reason.trim());
  };

  return (
    <article className="wah-request" aria-label={`${request.title}: ${request.subject}`}>
      <div className="wah-request__head">
        <h3 className="wah-request__title">{request.title}</h3>
        {pending ? <Chip tone="warning" icon="time">Pending</Chip>
          : request.status === 'approved' ? <Chip tone="success" icon="success">Approved</Chip>
          : request.status === 'modified' ? <Chip tone="success" icon="success">Approved with changes</Chip>
          : <Chip tone="danger" icon="close">Rejected</Chip>}
      </div>
      <p className="wah-request__for">{request.subject}</p>
      <p className="wah-caption">{request.detail} Requested {formatDateTime(request.requestedAt)} by {request.requestedBy}.</p>
      <p className="wah-caption">Reviewed by: {REVIEWER_OFFICE[request.category]}.</p>
      <div className="wah-request__chips">
        <Chip>{CATEGORY_LABEL[request.category]}</Chip>
        {pending ? <OverdueChip dueAt={request.dueAt} now={now} /> : null}
        {waitingToApply ? <Chip tone="warning" icon="time">Not applied yet</Chip> : null}
        {request.applied ? <Chip tone="success" icon="success">Applied</Chip> : null}
      </div>
      {pending ? (
        <>
          <Textarea
            label="Reason (needed to approve with changes or reject)" requirement="optional" value={reason} placeholder="Add a short reason" error={error}
            onChange={(v) => { setReason(v); if (error) setError(''); }}
          />
          <div className="wah-request__actions">
            <Button variant="primary" onClick={() => onDecide(request.id, 'approved', reason.trim())}>Approve</Button>
            <Button onClick={() => needReason('modified', 'Add a reason to approve with changes. It is kept in the audit log.')}>Approve with changes</Button>
            <Button onClick={() => needReason('rejected', 'Add a reason to reject this request. It is kept in the audit log.')}>Reject</Button>
          </div>
        </>
      ) : (
        <>
          <p className="wah-caption">
            Decided {request.reviewedAt ? formatDateTime(request.reviewedAt) : ''} by {request.reviewedBy ?? me.name}.
            {request.reason ? ` Reason: ${request.reason}` : ''}
            {request.applied && request.appliedAt ? ` Applied ${formatDateTime(request.appliedAt)}.` : ''}
          </p>
          {waitingToApply ? (
            <>
              <div className="wah-request__actions">
                <Button variant="primary" onClick={() => onApply(request.id)} describedBy={`apply-${request.id}`}>Apply change</Button>
              </div>
              <p id={`apply-${request.id}`} className="wah-caption">Approving did not change anything yet. Apply it when you are ready.</p>
            </>
          ) : null}
        </>
      )}
    </article>
  );
}

/** The system name of each WAH app: WAHgyu is WAH4Clinic, WAHter is WAH4Hospital, WAHrden is WAH4Security. */
const APP_NAME = { WAH4C: 'WAHgyu', WAH4H: 'WAHter', WAH4PCE: 'WAH4PCE', WAHrden_Portal: 'WAHrden' } as const;

/** WAH4Security kit. One signed-in session with an End session action; ending asks for confirmation first. */
/** onEnd is left out for people who may not end sessions (the client: only a Super Admin or WAH Management can; a Facility Admin cannot). */
export function SessionRow({ session, onEnd }: { session: SessionEntry; onEnd?: (id: string) => void }) {
  const [confirm, setConfirm] = useState(false);
  const active = session.status === 'active';
  return (
    <article className="wah-eventrow" aria-label={`${session.person}, ${session.device}`}>
      <div className="wah-eventrow__main">
        <h3 className="wah-eventrow__title">{session.person}</h3>
        <p className="wah-caption">{session.facility} · {APP_NAME[session.app]}</p>
        <p className="wah-caption">{session.device} · {session.browser} · IP {session.ip}</p>
        <p className="wah-caption">Signed in {formatDateTime(session.signedInAt)} · Last active {formatDateTime(session.lastActiveAt)}</p>
      </div>
      <div className="wah-eventrow__chips"><SessionStatusBadge status={session.status} /></div>
      {active && onEnd ? (
        <div className="wah-eventrow__actions">
          <Button variant="danger" block onClick={() => setConfirm(true)}>End session</Button>
        </div>
      ) : null}
      <Dialog
        open={confirm} onClose={() => setConfirm(false)} title="End this session?"
        actions={<><Button variant="danger" onClick={() => { setConfirm(false); onEnd?.(session.id); }}>End session</Button><Button onClick={() => setConfirm(false)}>Keep session</Button></>}
      >
        <p>{session.person} is signed out of {session.device} right away. Unsaved work on that device may be lost. This is kept in the audit log.</p>
      </Dialog>
    </article>
  );
}

/** WAH4Security kit. One line of the security log: use case, who acted, where, when, and the outcome. */
export function AuditEventRow({ event }: { event: AuditEvent }) {
  const actorKind = event.actorType === 'External_Service' ? 'WAH service' : event.actorType === 'System' ? 'System' : 'User';
  return (
    <article className="wah-eventrow" aria-label={event.action}>
      <div className="wah-eventrow__main">
        <h3 className="wah-eventrow__title">{event.action}</h3>
        <p className="wah-caption">{event.useCase} · {actorKind}: {event.actor} · {event.facility} · {formatDateTime(event.at)}</p>
        {event.detail ? <p className="wah-caption">{event.detail}</p> : null}
        <p className="wah-caption">IP {event.ip} · {event.device}</p>
      </div>
      <div className="wah-eventrow__chips"><SeverityBadge severity={event.severity} /><OutcomeBadge outcome={event.outcome} /></div>
    </article>
  );
}
