import { Dashboard } from '../screens/Dashboard';

// The root layout's title template does not reach a page in the same folder, so the full title is written out here.
export const metadata = { title: { absolute: 'Command center · WAHrden' } };

export default function Page() {
  return <Dashboard />;
}
