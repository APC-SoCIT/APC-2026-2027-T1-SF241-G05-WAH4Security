import { useState, type ChangeEvent } from 'react';
import { useCan } from '../../lib/access';
import { FACILITIES, facilityName } from '../../lib/data';
import { SAMPLE_ERROR_CSV, SAMPLE_VALID_CSV, activationResult, templateCsv, validateBatch, type BatchValidation } from '../../lib/onboarding';
import { useStore } from '../../lib/store';
import type { CreateUserInput } from '../../lib/types';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { Alert } from '../ui/Feedback';
import { Chip } from '../ui/Chip';
import { Checkbox, Select } from '../ui/Form';

type Step = 'upload' | 'validate' | 'confirm' | 'result';
const STEP_NO: Record<Step, number> = { upload: 1, validate: 2, confirm: 3, result: 4 };

interface Props { open: boolean; onClose: () => void; onConfirm: (facilityId: string, rows: CreateUserInput[]) => void }

/**
 * Onboard facility users in batch (UC-AGA-08): get the template, upload it, check the results, confirm once, see the result.
 * The real file is a workbook with a sheet per role category. The prototype has no spreadsheet reader, so it uses a CSV with a Role column.
 * Everything is applied together or not at all. Permissions follow each role's template: adjusting them waits for the client's real permission matrix.
 */
export function BatchOnboardDialog({ open, onClose, onConfirm }: Props) {
  return (
    <Dialog open={open} onClose={onClose} title="Onboard users in a batch" size="wide">
      {open ? <BatchForm onClose={onClose} onConfirm={onConfirm} /> : null}
    </Dialog>
  );
}

function BatchForm({ onClose, onConfirm }: Omit<Props, 'open'>) {
  const can = useCan();
  const { users } = useStore();
  const mine = FACILITIES.find((f) => f.id === can.myFacilityId);
  const locked = !can.central && mine !== undefined;
  const [step, setStep] = useState<Step>('upload');
  const [facilityId, setFacilityId] = useState(locked && mine ? mine.id : '');
  const [csv, setCsv] = useState<string | null>(null);
  const [fileName, setFileName] = useState('');
  const [dps, setDps] = useState(false);
  const [error, setError] = useState('');

  // Checked once when the file is submitted and then kept, so the result page still describes the batch after the accounts exist.
  const [result, setResult] = useState<BatchValidation | null>(null);
  const facilities = FACILITIES.filter((f) => f.id !== 'f-central' && f.active);

  const download = () => {
    const url = URL.createObjectURL(new Blob([templateCsv()], { type: 'text/csv' }));
    const a = document.createElement('a'); a.href = url; a.download = 'wahrden-user-batch-template.csv'; a.click(); URL.revokeObjectURL(url);
  };
  const onFile = (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    f.text().then((t) => { setCsv(t); setFileName(f.name); setError(''); });
  };
  const load = (text: string, name: string) => { setCsv(text); setFileName(name); setError(''); };
  const check = () => {
    if (facilityId === '') { setError('Choose the facility first.'); return; }
    if (csv === null) { setError('Upload the completed file first.'); return; }
    setResult(validateBatch(csv, facilityId, users)); setError(''); setStep('validate');
  };

  const rows = result?.rows ?? [];
  const confirm = () => {
    if (!dps) { setError('Confirm that each person accepts the Data Privacy Statement and the Terms and Conditions.'); return; }
    if (!result) return;
    const inputs = result.rows.map((r) => r.input).filter((x): x is CreateUserInput => x !== null);
    onConfirm(facilityId, inputs);
    setError(''); setStep('result');
  };

  const created = rows.filter((r) => r.match === 'new');
  const reused = rows.filter((r) => r.match === 'reuse');
  const failedLinks = created.filter((r) => activationResult(r.email) === 'failed');

  return (
    <>
      <p className="wah-caption" aria-live="polite">Step {STEP_NO[step]} of 4</p>

      {step === 'upload' ? (
        <>
          <Alert tone="info" title="How this works">
            Download the template, fill in one row per person, then upload it. Nothing is created until you confirm, and if anything is wrong nothing is applied.
            The final workbook has a sheet for each role category. This prototype uses a CSV file with a Role column instead.
          </Alert>
          {locked && mine
            ? <p>Facility: <strong>{mine.name}</strong>. You can onboard people to your own facility only.</p>
            : <Select label="Facility" requirement="required" value={facilityId} placeholder="Choose a facility" options={facilities.map((f) => ({ value: f.id, label: f.name }))} onChange={(v) => { setFacilityId(v); setError(''); }} />}
          <div className="wah-dialog__actions" style={{ justifyContent: 'flex-start' }}><Button onClick={download}>Download template</Button></div>
          <div>
            <label htmlFor="batch-file"><strong>Completed file</strong> <span className="wah-caption">(.csv)</span></label>
            <input id="batch-file" type="file" accept=".csv,text/csv" onChange={onFile} />
            {fileName !== '' ? <p className="wah-caption">Ready: {fileName}</p> : null}
          </div>
          <p className="wah-caption">No file handy? Try a sample:</p>
          <div className="wah-pills">
            <Button onClick={() => load(SAMPLE_VALID_CSV, 'sample-valid.csv')}>Sample with no problems</Button>
            <Button onClick={() => load(SAMPLE_ERROR_CSV, 'sample-with-errors.csv')}>Sample with problems</Button>
          </div>
          {error !== '' ? <p className="wah-caption" role="alert">{error}</p> : null}
          <div className="wah-dialog__actions">
            <Button variant="primary" onClick={check}>Check the file</Button>
            <Button onClick={onClose}>Cancel</Button>
          </div>
        </>
      ) : null}

      {step === 'validate' && result ? (
        result.structureIssue !== null ? (
          <>
            <Alert tone="danger" title="This file cannot be read">{result.structureIssue}</Alert>
            <div className="wah-dialog__actions"><Button variant="primary" onClick={() => setStep('upload')}>Upload a corrected file</Button><Button onClick={onClose}>Cancel</Button></div>
          </>
        ) : (
          <>
            {result.valid
              ? <Alert tone="success" title={`${rows.length} ${rows.length === 1 ? 'person is' : 'people are'} ready`}>{created.length} new {created.length === 1 ? 'account' : 'accounts'}, {reused.length} existing {reused.length === 1 ? 'account' : 'accounts'} reused. Review and confirm on the next step.</Alert>
              : <Alert tone="danger" title="Fix the file before going on">Some rows have problems, so nothing can be applied. Correct them and upload the file again.</Alert>}
            <div style={{ overflowX: 'auto' }}>
              <table className="wah-table">
                <caption className="wah-sr-only">Result of checking the file</caption>
                <thead><tr><th scope="col">Line</th><th scope="col">Person</th><th scope="col">Role</th><th scope="col">Account</th><th scope="col">Check</th></tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.line}>
                      <td>{r.line}</td>
                      <td>{r.name}<br /><span className="wah-caption">{r.email || 'no email'}</span></td>
                      <td>{r.roleName || '-'}</td>
                      <td>{r.match === 'new' ? 'New account' : r.match === 'reuse' ? 'Existing account reused' : r.match === 'conflict' ? 'Already has access' : '-'}</td>
                      <td>{r.issues.length === 0 ? <Chip tone="success" icon="success">OK</Chip> : <><Chip tone="danger" icon="close">Problem</Chip><ul style={{ margin: '0.25rem 0 0', paddingLeft: '1.1rem' }}>{r.issues.map((x) => <li key={x}>{x}</li>)}</ul></>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="wah-dialog__actions">
              {result.valid ? <Button variant="primary" onClick={() => { setStep('confirm'); setError(''); }}>Review the batch</Button> : null}
              <Button variant={result.valid ? 'secondary' : 'primary'} onClick={() => setStep('upload')}>{result.valid ? 'Back' : 'Upload a corrected file'}</Button>
              <Button onClick={onClose}>Cancel</Button>
            </div>
          </>
        )
      ) : null}

      {step === 'confirm' ? (
        <>
          <p>You are about to onboard <strong>{rows.length}</strong> {rows.length === 1 ? 'person' : 'people'} at <strong>{facilityName(facilityId)}</strong>.</p>
          <ul style={{ margin: 0, paddingLeft: '1.25rem' }}>
            <li>{created.length} new {created.length === 1 ? 'account' : 'accounts'}, each starting as Pending Activation. A one-time link goes to each personal email, and the person sets their own password.</li>
            <li>{reused.length} existing {reused.length === 1 ? 'account' : 'accounts'} reused, with access added at this facility. No new link is sent to them.</li>
            <li>Each person gets the permissions of the role in the file. Changing permissions within a role is not available yet.</li>
          </ul>
          <Checkbox label="DPS and TAC: each person accepts the Data Privacy Statement and the Terms and Conditions" checked={dps} onChange={(on) => { setDps(on); setError(''); }} />
          {error !== '' ? <p className="wah-caption" role="alert">{error}</p> : null}
          <div className="wah-dialog__actions">
            <Button variant="primary" onClick={confirm}>Confirm and onboard</Button>
            <Button onClick={() => setStep('validate')}>Back</Button>
            <Button onClick={onClose}>Cancel</Button>
          </div>
        </>
      ) : null}

      {step === 'result' ? (
        <>
          <Alert tone="success" title="Batch applied">{rows.length} {rows.length === 1 ? 'person was' : 'people were'} onboarded at {facilityName(facilityId)}. It is in the audit log.</Alert>
          <ul style={{ margin: 0, paddingLeft: '1.25rem' }}>
            <li>{created.length - failedLinks.length} activation {created.length - failedLinks.length === 1 ? 'link' : 'links'} sent.</li>
            <li>{reused.length} existing {reused.length === 1 ? 'account' : 'accounts'} reused.</li>
          </ul>
          {failedLinks.length > 0 ? (
            <Alert tone="warning" title={`${failedLinks.length} activation ${failedLinks.length === 1 ? 'link was' : 'links were'} not delivered`}>
              {failedLinks.map((r) => r.name).join(', ')} stay Pending Activation. Check their email addresses and resend the link from their access page.
            </Alert>
          ) : null}
          <div className="wah-dialog__actions"><Button variant="primary" onClick={onClose}>Done</Button></div>
        </>
      ) : null}
    </>
  );
}
