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

/** Approval queue ("Access review"). Oldest first. Core pattern 4: say who has to approve and show the status after deciding. */
export function Approvals() {
  const { scope, requests, dispatch } = useStore();
  const toast = useToast();
  const [tab, setTab] = useState('waiting');
  const now = new Date();

  const scoped = inScope(requests, scope);
  const waiting = scoped.filter((r) => r.status === 'pending').sort((a, b) => a.requestedAt.localeCompare(b.requestedAt));
  const decided = scoped.filter((r) => r.status !== 'pending').sort((a, b) => (b.decidedAt ?? '').localeCompare(a.decidedAt ?? ''));

  const onDecide = (id: string, decision: 'approved' | 'rejected', reason: string) => {
    const req = requests.find((r) => r.id === id);
    dispatch({ type: 'decide', id, decision, reason });
    if (!req) return;
    if (decision === 'approved') toast.show('success', 'Approved', `${req.subject}. It is recorded in the audit log.`);
    else toast.show('info', 'Rejected', `${req.subject}. Your reason is saved with the request.`);
  };

  const list = tab === 'waiting' ? waiting : decided;

  return (
    <>
      <PageHeader
        eyebrow={`${scopeLabel(scope)} · ${formatDate(now.toISOString())}`}
        title="Access review"
        description={`${plural(waiting.length, 'request', 'requests')} waiting. Approve or reject each one; rejecting needs a reason.`}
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
            {list.map((r) => <ChangeRequestCard key={r.id} request={r} now={now} onDecide={onDecide} />)}
          </div>
        )}
      </TabPanel>
    </>
  );
}
