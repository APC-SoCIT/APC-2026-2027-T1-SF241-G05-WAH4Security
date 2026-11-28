import { Button } from '../ui/Button';
import { Chip } from '../ui/Chip';
import { describeUpdated } from '../../lib/format';
import { useStore } from '../../lib/store';
import { useToast } from '../../lib/toast';

/** Core pattern 10: show when the data was last updated, in words with the date, and offer Refresh. */
export function UpdatedNotice() {
  const { lastUpdated, dispatch } = useStore();
  const toast = useToast();
  const { text, stale } = describeUpdated(lastUpdated, new Date());
  return (
    <div className="wah-updated">
      <span>{text}</span>
      {stale ? <Chip tone="warning">Out of date</Chip> : null}
      <Button
        size="compact" icon="refresh"
        onClick={() => { dispatch({ type: 'refresh' }); toast.show('info', 'Up to date', 'This page now shows the latest information.'); }}
      >
        Refresh
      </Button>
    </div>
  );
}
