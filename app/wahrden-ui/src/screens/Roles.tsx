'use client';

import { useState } from 'react';
import { Alert } from '../components/ui/Feedback';
import { Subnav } from '../components/ui/Nav';
import { FactList, ListRow, PageHeader, SectionCard } from '../components/ui/Surface';
import { RESPONSIBILITIES, ROLES, ROLE_ACCESS } from '../lib/data';
import { plural } from '../lib/format';
import { useStore } from '../lib/store';
import { ACCESS_TABS } from './Users';

/**
 * Roles and permissions, from the client's answers (questionnaire Sections 6 and 7 and the follow-up answers). Display-only: the client's
 * module and function lists are an example, so nothing here is edited or saved until they confirm the real matrix.
 */
const SCOPE_LABEL = { central: 'All systems', facility: 'Facility', service: 'Service user' } as const;

export function Roles() {
  const { users } = useStore();
  const [roleId, setRoleId] = useState(ROLES[0]?.id ?? 'supervisory');
  const role = ROLES.find((r) => r.id === roleId) ?? ROLES[0];
  const access = role ? ROLE_ACCESS[role.id] : undefined;
  const holders = (id: string) => users.filter((u) => u.roleIds.includes(id)).length;

  return (
    <>
      <PageHeader eyebrow="All systems" title="Roles and permissions" description={`${ROLES.length} roles, as the client defined them. Each role has modules it can open and functions it can do.`} />
      <Subnav label="Access" items={ACCESS_TABS} current="/access/roles" />
      <Alert tone="info" title="Still to be confirmed">The client confirmed that Supervisory is the Super Admin and Administrator is the Facility Admin. The module and function lists below are the client's example, and the final matrix is still to come. Nothing here can be edited yet.</Alert>

      <div className="wah-twocol">
        <SectionCard title="Roles" description="Select one to see its access." flush headingId="roles">
          <div className="wah-rolelist" role="radiogroup" aria-label="Roles">
            {ROLES.map((r) => (
              <button key={r.id} type="button" role="radio" aria-checked={r.id === roleId} className="wah-portal" onClick={() => setRoleId(r.id)}>
                <span className="wah-portal__text">
                  <span className="wah-portal__title">{r.name}</span>
                  <span className="wah-caption">{SCOPE_LABEL[r.scope]} · {plural(holders(r.id), 'account', 'accounts')} · {r.summary}</span>
                </span>
              </button>
            ))}
          </div>
        </SectionCard>

        <div className="wah-stack">
          <SectionCard title={role ? `${role.name}: modules` : 'Modules'} description="What this role can open." headingId="role-modules">
            <ul className="wah-stack wah-stack--tight" style={{ margin: 0, paddingLeft: '1.25rem' }}>
              {(access?.modules ?? []).map((m) => <li key={m}>{m}</li>)}
            </ul>
          </SectionCard>
          <SectionCard title={role ? `${role.name}: functions` : 'Functions'} description="What this role can do." headingId="role-functions">
            <ul className="wah-stack wah-stack--tight" style={{ margin: 0, paddingLeft: '1.25rem' }}>
              {(access?.functions ?? []).map((f) => <li key={f}>{f}</li>)}
            </ul>
          </SectionCard>
          {role && role.holders.length > 0 ? (
            <SectionCard title={`Who holds ${role.name}`} description="From the client's answers." headingId="role-holders">
              <ul className="wah-stack wah-stack--tight" style={{ margin: 0, paddingLeft: '1.25rem' }}>
                {role.holders.map((h) => <li key={h}>{h}</li>)}
              </ul>
            </SectionCard>
          ) : null}
          {role ? (
            <SectionCard title="In the other WAH apps" description="The closest role name in each app. To be confirmed with those teams." headingId="role-apps">
              <FactList facts={[{ label: 'WAHgyu (WAH4Clinic)', value: role.appRoles.wah4c }, { label: 'WAHter (WAH4Hospital)', value: role.appRoles.wah4h }]} />
            </SectionCard>
          ) : null}
        </div>
      </div>

      <SectionCard title="All roles at a glance" description="Read-only." headingId="glance">
        <div className="wah-scroll">
          <table className="wah-matrix">
            <caption className="wah-sr-only">Modules and functions for each role</caption>
            <thead><tr><th scope="col">Role</th><th scope="col">Modules</th><th scope="col">Functions</th><th scope="col">In WAHgyu</th><th scope="col">In WAHter</th></tr></thead>
            <tbody>
              {ROLES.map((r) => (
                <tr key={r.id}>
                  <th scope="row">{r.name}</th>
                  <td>{ROLE_ACCESS[r.id]?.modules.join(', ')}</td>
                  <td>{ROLE_ACCESS[r.id]?.functions.join(', ')}</td>
                  <td>{r.appRoles.wah4c}</td>
                  <td>{r.appRoles.wah4h}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SectionCard>

      <SectionCard title="Who is responsible" description="WAH offices and what each one handles." flush headingId="responsible">
        <div className="wah-list">
          {RESPONSIBILITIES.map((r) => <ListRow key={r.task} title={r.task} detail={r.office} />)}
        </div>
      </SectionCard>
    </>
  );
}
