import { useId, type ChangeEvent, type ReactNode } from 'react';
import { Icon } from '../../lib/icons';
import { IconButton } from './Button';

interface FieldFrameProps {
  label: string;
  /** Say "required" or "optional" in words. */
  requirement?: 'required' | 'optional';
  hint?: string;
  error?: string;
  inputId: string;
  children: ReactNode;
}

/** Label above, input, hint and error as one unit. Error = icon + message + red border, never border alone. */
export function FieldFrame({ label, requirement, hint, error, inputId, children }: FieldFrameProps) {
  return (
    <div className="wah-field">
      <label className="wah-field__label" htmlFor={inputId}>
        {label}
        {requirement ? <span className="wah-field__required">{requirement}</span> : null}
      </label>
      {children}
      {error ? (
        <p className="wah-field__error" id={`${inputId}-error`} role="alert"><Icon name="warning" small />{error}</p>
      ) : hint ? (
        <p className="wah-field__hint" id={`${inputId}-hint`}>{hint}</p>
      ) : null}
    </div>
  );
}

function describedBy(id: string, error?: string, hint?: string): string | undefined {
  if (error) return `${id}-error`;
  if (hint) return `${id}-hint`;
  return undefined;
}

interface TextInputProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  requirement?: 'required' | 'optional';
  hint?: string;
  error?: string;
  type?: 'text' | 'email' | 'password' | 'search' | 'date' | 'tel';
  autoComplete?: string;
  /** For a date field: the earliest and latest date allowed, as YYYY-MM-DD. */
  min?: string;
  max?: string;
  placeholder?: string;
  disabled?: boolean;
  /** Brings up the number keypad on a phone (for example for a one-time code). */
  inputMode?: 'numeric' | 'tel' | 'email' | 'text';
  maxLength?: number;
  icon?: 'search';
  /** Shows a labelled "Show password" control inside the field. */
  revealable?: boolean;
  revealed?: boolean;
  onToggleReveal?: () => void;
}

export function TextInput({
  label, value, onChange, requirement, hint, error, type = 'text', autoComplete, placeholder, disabled, icon, revealable, revealed, onToggleReveal, min, max, inputMode, maxLength,
}: TextInputProps) {
  const id = useId();
  const effectiveType = revealable && revealed ? 'text' : type;
  return (
    <FieldFrame label={label} requirement={requirement} hint={hint} error={error} inputId={id}>
      <div className={`wah-input-wrap${icon ? ' wah-input-wrap--icon' : ''}${revealable ? ' wah-input-wrap--trailing' : ''}`}>
        {icon ? <Icon name={icon} /> : null}
        <input
          id={id} className="wah-input" type={effectiveType} value={value} placeholder={placeholder} disabled={disabled} min={min} max={max} inputMode={inputMode} maxLength={maxLength}
          autoComplete={autoComplete} aria-invalid={error ? true : undefined} aria-describedby={describedBy(id, error, hint)}
          onChange={(e: ChangeEvent<HTMLInputElement>) => onChange(e.target.value)}
        />
        {revealable ? (
          <span className="wah-input-wrap__trailing">
            <IconButton icon={revealed ? 'hide' : 'view'} label={revealed ? 'Hide password' : 'Show password'} onClick={onToggleReveal} />
          </span>
        ) : null}
      </div>
    </FieldFrame>
  );
}

interface TextareaProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  requirement?: 'required' | 'optional';
  hint?: string;
  error?: string;
  placeholder?: string;
}

export function Textarea({ label, value, onChange, requirement, hint, error, placeholder }: TextareaProps) {
  const id = useId();
  return (
    <FieldFrame label={label} requirement={requirement} hint={hint} error={error} inputId={id}>
      <textarea
        id={id} className="wah-textarea" value={value} placeholder={placeholder} rows={3}
        aria-invalid={error ? true : undefined} aria-describedby={describedBy(id, error, hint)}
        onChange={(e: ChangeEvent<HTMLTextAreaElement>) => onChange(e.target.value)}
      />
    </FieldFrame>
  );
}

interface SelectProps {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
  requirement?: 'required' | 'optional';
  hint?: string;
  placeholder?: string;
  error?: string;
  disabled?: boolean;
}

/** Use Select for 5 or more options; for 4 or fewer use RadioGroup. */
export function Select({ label, value, options, onChange, requirement, hint, placeholder, error, disabled }: SelectProps) {
  const id = useId();
  return (
    <FieldFrame label={label} requirement={requirement} hint={hint} error={error} inputId={id}>
      <select
        id={id} className="wah-select" value={value} disabled={disabled} aria-invalid={error ? true : undefined} aria-describedby={describedBy(id, error, hint)}
        onChange={(e: ChangeEvent<HTMLSelectElement>) => onChange(e.target.value)}
      >
        {placeholder ? <option value="">{placeholder}</option> : null}
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </FieldFrame>
  );
}

interface CheckboxProps {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}

/** The label is part of the click target. */
export function Checkbox({ label, checked, onChange, disabled }: CheckboxProps) {
  return (
    <label className="wah-choice">
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e: ChangeEvent<HTMLInputElement>) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

interface RadioGroupProps {
  legend: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
}

/** Pick exactly one of 2 to 4 visible options. Selected = filled dot AND bold label. */
export function RadioGroup({ legend, value, options, onChange }: RadioGroupProps) {
  const name = useId();
  return (
    <fieldset className="wah-choice-group">
      <legend>{legend}</legend>
      {options.map((o) => (
        <label key={o.value} className="wah-choice">
          <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} />
          <span>{o.label}</span>
        </label>
      ))}
    </fieldset>
  );
}

interface SwitchProps {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

/** On/off that applies immediately. Always shows the words On or Off. Not for choices that need a Save. */
export function Switch({ label, checked, onChange }: SwitchProps) {
  return (
    <label className="wah-switch">
      <input type="checkbox" role="switch" checked={checked} onChange={(e: ChangeEvent<HTMLInputElement>) => onChange(e.target.checked)} />
      <span>{label}: <span className="wah-switch__state">{checked ? 'On' : 'Off'}</span></span>
    </label>
  );
}
