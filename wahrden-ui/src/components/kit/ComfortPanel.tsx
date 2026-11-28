import { useComfort, type Comfort } from '../../lib/comfort';
import { Icon } from '../../lib/icons';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';

interface SegmentedProps<T extends string> {
  legend: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  row?: boolean;
}

/** SegmentedOption: selected = check + fill. Exactly one is always selected. */
function Segmented<T extends string>({ legend, options, value, onChange, row = false }: SegmentedProps<T>) {
  return (
    <div className={`wah-segments${row ? ' wah-segments--row' : ''}`} role="radiogroup" aria-label={legend}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} className="wah-segment" onClick={() => onChange(o.value)}>
          {value === o.value ? <Icon name="check" small /> : null}
          {o.label}
        </button>
      ))}
    </div>
  );
}

const FONTS: { value: Comfort['font']; title: string; sub: string; family: string }[] = [
  { value: 'standard', title: 'Standard', sub: 'Inter · the default', family: "'Inter', system-ui, sans-serif" },
  { value: 'easier', title: 'Easier to read', sub: 'Lexend · wider letters, even spacing', family: "'Lexend', 'Inter', system-ui, sans-serif" },
  { value: 'dyslexia', title: 'Dyslexia-friendly', sub: 'OpenDyslexic · heavy bottoms anchor letters', family: "'OpenDyslexic', 'Atkinson Hyperlegible Next', 'Lexend', system-ui, sans-serif" },
];

/** Core: every WAH system offers text size, density, contrast and font, and remembers them per user on this device. Keep labels and order. */
export function ComfortPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { comfort, setComfort, reset } = useComfort();
  return (
    <Dialog
      open={open} onClose={onClose} title="Display and comfort" size="drawer"
      actions={<><Button variant="primary" onClick={onClose}>Done</Button><Button onClick={reset}>Reset to defaults</Button></>}
    >
      <p className="wah-caption">Pick what is easiest to read. Changes apply right away and are saved on this device only.</p>

      <div className="wah-comfort-preview" aria-label="Preview">
        <p className="wah-caption"><strong>Preview</strong></p>
        <h3>Approve access change</h3>
        <p>Role changes from Nurse to Charge nurse · Riverside Clinic</p>
        <p className="wah-caption">0 O 1 l I · b d p q · rn m</p>
        <span className="wah-btn wah-btn--primary wah-btn--compact">Sample button</span>
      </div>

      <div className="wah-comfort-group">
        <h3>Text size</h3>
        <p className="wah-caption">Makes text and icons bigger everywhere.</p>
        <Segmented<Comfort['textSize']> legend="Text size" row value={comfort.textSize} onChange={(v) => setComfort({ textSize: v })}
          options={[{ value: 'default', label: 'Default' }, { value: 'large', label: 'Large' }, { value: 'largest', label: 'Largest' }]} />
      </div>

      <div className="wah-comfort-group">
        <h3>Typeface</h3>
        <p className="wah-caption">Each option is drawn in its own font. If letters swap or swim, try the last one.</p>
        <div className="wah-stack wah-stack--tight" role="radiogroup" aria-label="Typeface">
          {FONTS.map((f) => (
            <button key={f.value} type="button" role="radio" aria-checked={comfort.font === f.value} className="wah-fontcard" style={{ fontFamily: f.family }} onClick={() => setComfort({ font: f.value })}>
              <span className="wah-fontcard__top">
                {f.title}
                {comfort.font === f.value ? <span className="wah-fontcard__selected">Selected <Icon name="check" small /></span> : null}
              </span>
              <span className="wah-caption">{f.sub}</span>
              <span>Paracetamol 500 mg · 1 tablet</span>
            </button>
          ))}
        </div>
      </div>

      <div className="wah-comfort-group">
        <h3>Colours</h3>
        <p className="wah-caption">High contrast uses darker text, stronger outlines and no tinted backgrounds.</p>
        <Segmented<Comfort['contrast']> legend="Colours" value={comfort.contrast} onChange={(v) => setComfort({ contrast: v })}
          options={[{ value: 'standard', label: 'Standard' }, { value: 'high', label: 'High contrast' }]} />
      </div>

      <div className="wah-comfort-group">
        <h3>Spacing</h3>
        <p className="wah-caption">Roomy gives bigger gaps. Compact fits more on screen.</p>
        <Segmented<Comfort['density']> legend="Spacing" value={comfort.density} onChange={(v) => setComfort({ density: v })}
          options={[{ value: 'roomy', label: 'Roomy' }, { value: 'compact', label: 'Compact' }]} />
      </div>

      <div className="wah-comfort-group">
        <h3>Scrollbars</h3>
        <p className="wah-caption">Always show makes it clear when a page scrolls.</p>
        <Segmented<Comfort['scrollbars']> legend="Scrollbars" value={comfort.scrollbars} onChange={(v) => setComfort({ scrollbars: v })}
          options={[{ value: 'always', label: 'Always show' }, { value: 'automatic', label: 'Automatic' }]} />
      </div>
    </Dialog>
  );
}
