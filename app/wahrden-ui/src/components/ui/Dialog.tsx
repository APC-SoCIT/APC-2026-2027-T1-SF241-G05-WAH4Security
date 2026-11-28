import { useEffect, useId, useRef, type ReactNode } from 'react';
import { IconButton } from './Button';

interface DialogProps {
  open: boolean;
  onClose: () => void;
  /** Title says the action. */
  title: string;
  children: ReactNode;
  /** Buttons. Phone: stacked, Primary on top. Laptop: right-aligned, Primary last. */
  actions?: ReactNode;
  size?: 'default' | 'wide' | 'drawer';
}

/**
 * Uses the native <dialog>: Esc closes it, focus stays inside while open and returns to the trigger on close.
 * Phone = bottom sheet. Laptop = centered modal (or a right drawer for Display and comfort).
 */
export function Dialog({ open, onClose, title, children, actions, size = 'default' }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) {
      el.showModal();
      el.querySelector<HTMLElement>('h2')?.focus();
    }
    if (!open && el.open) el.close();
  }, [open]);

  const cls = ['wah-dialog', size === 'wide' ? 'wah-dialog--wide' : '', size === 'drawer' ? 'wah-dialog--drawer' : ''].filter(Boolean).join(' ');
  return (
    <dialog ref={ref} className={cls} aria-labelledby={titleId} onClose={onClose}>
      {open ? (
        <div className="wah-dialog__inner">
          <div className="wah-dialog__head">
            <h2 id={titleId} tabIndex={-1}>{title}</h2>
            <IconButton icon="close" label="Close" onClick={onClose} />
          </div>
          {children}
          {actions ? <div className="wah-dialog__actions">{actions}</div> : null}
        </div>
      ) : null}
    </dialog>
  );
}
