'use client';

import { useState } from 'react';
import { ChangeRequestCard } from '../components/kit/Cards';
import { ScopeSwitcher, scopeLabel } from '../components/kit/ScopeSwitcher';
import { UpdatedNotice } from '../components/kit/UpdatedNotice';
import { EmptyState } from '../components/ui/Feedback';
import { TabPanel, Tabs } from '../components/ui/Nav';
import { PageHeader } from '../components/ui/Surface';
import { formatDate, plural } from '../lib/format';
import { inScope, useStore } from '../lib/store';
import { useToast } from '../lib/toast';
import type { Decision } from '../components/kit/Cards';

/** Approval queue ("Access review"). Oldest first. Core pattern 4: say who has to approve and show the status after deciding. */
export function Approvals() {
  const { scope, requests, dispatch } = useStore();
  const toast = useToast();
  const [tab, setTab] = useState('waiting');
  const now = new Date();

  const scoped = inScope(requests, scope);
  const waiting = scoped.filter((r) => r.status === 'pending').sort((a, b) => a.requestedAt.localeCompare(b.requestedAt));
  const decided = scoped.filter((r) => r.status !== 'pending').sort((a, b) => (b.reviewedAt ?? '').localeCompare(a.reviewedAt ?? ''));

  const onDecide = (id: string, decision: Decision, reason: string) => {
    const req = requests.find((r) => r.id === id);
    dispatch({ type: 'decide', id, decision, reason });
    if (!req) return;
    if (decision === 'rejected') toast.show('info', 'Rejected', `${req.subject}. Your reason is saved with the request.`);
    else toast.show('success', decision === 'modified' ? 'Approved with changes' : 'Approved', `${req.subject}. Nothing has changed yet. Use Apply change to carry it out.`);
  };
  const onApply = (id: string) => {
    const req = requests.find((r) => r.id === id);
    dispatch({ type: 'applyRequest', id });
    if (req) toast.show('success', 'Change applied', `${req.subject}. It is recorded in the audit log.`);
  };

  const list = tab === 'waiting' ? waiting : decided;

  return (
    <>
      <PageHeader
        eyebrow={`${scopeLabel(scope)} · ${formatDate(now.toISOString())}`}
        title="Access review"
        description={`${plural(waiting.length, 'request', 'requests')} waiting. Approve, approve with changes, or reject each one. Approving does not apply the change.`}
      />
      <ScopeSwitcher />
      <UpdatedNotice />
      <Tabs
        label="Request status" value={tab} onChange={setTab}
        tabs={[{ id: 'waiting', label: `Waiting (${waiting.length})` }, { id: 'decided', label: `Decided (${decided.length})` }]}
      />
      <TabPanel id={tab}>
        {list.length === 0 ? (
          <EmptyState title={tab === 'waiting' ? 'Nothing waiting today' : 'No decisions yet'}>
            {tab === 'waiting' ? 'New requests will appear here as soon as someone sends them.' : 'Approved and rejected requests will appear here.'}
          </EmptyState>
        ) : (
          <div className="wah-grid wah-grid--cards">
            {list.map((r) => <ChangeRequestCard key={r.id} request={r} now={now} onDecide={onDecide} onApply={onApply} />)}
          </div>
        )}
      </TabPanel>
    </>
  );
}
