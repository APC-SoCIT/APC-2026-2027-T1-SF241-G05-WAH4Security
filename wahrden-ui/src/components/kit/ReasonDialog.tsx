import { useState, type ReactNode } from 'react';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { Textarea } from '../ui/Form';

interface ReasonDialogProps {
  open: boolean;
  title: string;
  /** One clear sentence about what this does. */
  children: ReactNode;
  /** The button names the action ("Send request"), never just "OK". */
  confirmLabel: string;
  cancelLabel?: string;
  onConfirm: (reason: string) => void;
  onClose: () => void;
}

/** Asks for a reason before an action that changes access. Reason is required and saved with the history. */
export function ReasonDialog({ open, title, children, confirmLabel, cancelLabel = 'Cancel', onConfirm, onClose }: ReasonDialogProps) {
  return (
    <Dialog open={open} onClose={onClose} title={title}>
      {open ? <ReasonForm confirmLabel={confirmLabel} cancelLabel={cancelLabel} onConfirm={onConfirm} onClose={onClose}>{children}</ReasonForm> : null}
    </Dialog>
  );
}

function ReasonForm({ children, confirmLabel, cancelLabel, onConfirm, onClose }: Omit<ReasonDialogProps, 'open' | 'title' | 'cancelLabel'> & { cancelLabel: string }) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  return (
    <>
      <p>{children}</p>
      <Textarea label="Reason" requirement="required" value={reason} error={error} placeholder="Add a short reason"
        hint="Kept in the record with who and when. It cannot be undone." onChange={(v) => { setReason(v); setError(''); }} />
      <div className="wah-dialog__actions">
        <Button variant="primary" onClick={() => { if (reason.trim() === '') { setError('Add a reason before you continue.'); return; } onConfirm(reason.trim()); }}>{confirmLabel}</Button>
        <Button onClick={onClose}>{cancelLabel}</Button>
      </div>
    </>
  );
}
