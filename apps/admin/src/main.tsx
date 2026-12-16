import { createRoot } from 'react-dom/client';
import { Admin } from 'react-admin';
import simpleRestProvider from 'ra-data-simple-rest';

function Unavailable() {
  return <main style={{ padding: 24 }}><h1>Administration unavailable</h1><p>Google sign-in and mentor permissions are not implemented yet.</p></main>;
}
const root = document.getElementById('root');
if (!root) throw new Error('Missing root');

// React Admin uses the ready component while there are no registered resources.
// Replace it with authenticated routes when authorization is implemented.
createRoot(root).render(<Admin ready={Unavailable} title="STARK Admin" dataProvider={simpleRestProvider('/api/v1')} disableTelemetry />);
