import { createRoot } from 'react-dom/client';
import './style.css';
const root = document.getElementById('root');
if (!root) throw new Error('Missing root');
createRoot(root).render(<main className="stark-ui enrollment-shell"><header className="stark-heading"><h1 className="stark-page-title"><span className="stark-brand">STARK</span> Enrollment</h1></header><section><h2>Enrollment unavailable</h2><p>Ask a mentor for an enrollment link once enrollment is enabled.</p></section></main>);
