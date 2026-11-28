import { useState } from 'react';
import { Button } from '../ui/Button';
import { Chip } from '../ui/Chip';
import { AccessStatusBadge, DecisionBadge, TxnStatusBadge } from '../ui/Chip';
import { Textarea } from '../ui/Form';
import { Dialog } from '../ui/Dialog';
import { daysBetween, formatDateTime } from '../../lib/format';
import { ACTOR } from '../../lib/store';
import type { AuditEvent, ChangeRequest, SessionEntry, Transaction } from '../../lib/types';

/** Core pattern 10: label late items with the word Overdue and how many days. */
export function OverdueChip({ dueAt, now }: { dueAt: string; now: Date }) {
  const days = daysBetween(dueAt, now);
  if (days < 1) return null;
  return <Chip tone="danger">{`Overdue · ${days} ${days === 1 ? 'day' : 'days'}`}</Chip>;
}

const KIND_LABEL: Record<ChangeRequest['kind'], string> = {
  role: 'Role change', onboarding: 'New account', module: 'Module', 'data-sharing': 'Data sharing',
};

interface ChangeRequestCardProps {
  request: ChangeRequest;
  now: Date;
  onDecide: (id: string, decision: 'approved' | 'rejected', reason: string) => void;
}

/**
 * WAH4Security kit. A pending access, onboarding or module request to approve or reject.
 * Approve and Reject are full-width 48px buttons; a reason field sits above them and is needed to reject.
 * OPEN ITEM from the guidelines: confirm whether Reject needs a written reason and who is told.
 */
export function ChangeRequestCard({ request, now, onDecide }: ChangeRequestCardProps) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const pending = request.status === 'pending';
  const blockedByConsent = request.kind === 'data-sharing' && request.consentSigned === false;

  const approve = () => onDecide(request.id, 'approved', reason.trim());
  const reject = () => {
    if (reason.trim() === '') { setError('Add a reason to reject this request. It is kept in the audit log.'); return; }
    onDecide(request.id, 'rejected', reason.trim());
  };

  return (
    <article className="wah-request" aria-label={`${request.title}: ${request.subject}`}>
      <div className="wah-request__head">
        <h3 className="wah-request__title">{request.title}</h3>
        {pending ? <Chip tone="warning" icon="time">Pending</Chip>
          : request.status === 'approved' ? <Chip tone="success" icon="success">Approved</Chip>
          : <Chip tone="danger" icon="close">Rejected</Chip>}
      </div>
      <p className="wah-request__for">{request.subject}</p>
      <p className="wah-caption">{request.detail} Requested {formatDateTime(request.requestedAt)}.</p>
      <div className="wah-request__chips">
        <Chip>{KIND_LABEL[request.kind]}</Chip>
        {request.kind === 'data-sharing' ? (
          <Chip tone={request.consentSigned ? 'success' : 'warning'} icon={request.consentSigned ? 'success' : 'warning'}>
            {request.consentSigned ? 'Consent signed' : 'Consent not signed'}
          </Chip>
        ) : null}
        {pending ? <OverdueChip dueAt={request.dueAt} now={now} /> : null}
      </div>
      {request.kind === 'data-sharing' && request.approver ? (
        <p className="wah-caption">Who can approve: {request.approver}.</p>
      ) : null}
      {pending ? (
        <>
          <Textarea
            label="Reason (needed to reject)" requirement="optional" value={reason} placeholder="Add a short reason" error={error}
            onChange={(v) => { setReason(v); if (error) setError(''); }}
          />
          <div className="wah-request__actions">
            <Button variant="primary" onClick={approve} disabled={blockedByConsent} describedBy={`why-${request.id}`}>Approve</Button>
            <Button onClick={reject}>Reject</Button>
          </div>
          {blockedByConsent ? <p id={`why-${request.id}`} className="wah-caption">Approve is off until the consent form is signed.</p> : null}
        </>
      ) : (
        <p className="wah-caption">
          Decided {request.decidedAt ? formatDateTime(request.decidedAt) : ''} by {request.decidedBy ?? ACTOR.name}.
          {request.reason ? ` Reason: ${request.reason}` : ''}
        </p>
      )}
    </article>
  );
}

/** WAH4Security kit. One signed-in session with an End session action; ending asks for confirmation first. */
export function SessionRow({ session, onEnd }: { session: SessionEntry; onEnd: (id: string) => void }) {
  const [confirm, setConfirm] = useState(false);
  const active = session.status === 'active';
  return (
    <article className="wah-eventrow" aria-label={`${session.device}, ${session.person}`}>
      <div className="wah-eventrow__main">
        <h3 className="wah-eventrow__title">{session.device}</h3>
        <p className="wah-caption">
          {session.person} · {session.facility} · Signed in {formatDateTime(session.signedInAt)} · Last active {formatDateTime(session.lastActiveAt)}
        </p>
      </div>
      <AccessStatusBadge status={active ? 'active' : 'ended'} />
      {active ? (
        <div className="wah-eventrow__actions">
          <Button variant="danger" block onClick={() => setConfirm(true)}>End session</Button>
        </div>
      ) : null}
      <Dialog
        open={confirm} onClose={() => setConfirm(false)} title="End this session?"
        actions={<><Button variant="danger" onClick={() => { setConfirm(false); onEnd(session.id); }}>End session</Button><Button onClick={() => setConfirm(false)}>Keep session</Button></>}
      >
        <p>{session.person} is signed out of {session.device} right away. Unsaved work on that device may be lost. This is kept in the audit log.</p>
      </Dialog>
    </article>
  );
}

/** WAH4Security kit. One line of the security log: who did what, where, when, and whether access was allowed. */
export function AuditEventRow({ event }: { event: AuditEvent }) {
  return (
    <article className="wah-eventrow" aria-label={event.action}>
      <div className="wah-eventrow__main">
        <h3 className="wah-eventrow__title">{event.action}</h3>
        <p className="wah-caption">{event.person} · {event.facility} · {formatDateTime(event.at)}</p>
        {event.detail ? <p className="wah-caption">{event.detail}</p> : null}
      </div>
      <DecisionBadge result={event.result} />
    </article>
  );
}

/** WAH4PCE kit. One transaction: ID, direction, formats and time. */
export function TransactionCard({ txn }: { txn: Transaction }) {
  return (
    <article className="wah-eventrow" aria-label={`Transaction ${txn.id}`}>
      <div className="wah-eventrow__main">
        <h3 className="wah-eventrow__title">{txn.id}</h3>
        <p className="wah-caption">{txn.direction} · {txn.formats} · {formatDateTime(txn.at)}</p>
      </div>
      <TxnStatusBadge status={txn.status} />
    </article>
  );
}
