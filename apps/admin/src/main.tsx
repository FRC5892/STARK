import { createRoot } from 'react-dom/client';
import { Admin, Title } from 'react-admin';
import simpleRestProvider from 'ra-data-simple-rest';

function Dashboard() {
  return <section style={{ padding: 24 }}><Title title="STARK Admin" /><h1>Administration unavailable</h1><p>Google sign-in and mentor permissions are not implemented yet.</p></section>;
}
const root = document.getElementById('root');
if (!root) throw new Error('Missing root');
createRoot(root).render(<Admin dashboard={Dashboard} dataProvider={simpleRestProvider('/api/v1')} disableTelemetry />);
