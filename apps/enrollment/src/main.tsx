import { createRoot } from 'react-dom/client';
import './style.css';
const root = document.getElementById('root');
if (!root) throw new Error('Missing root');
createRoot(root).render(<main><header><span className="stark-brand">STARK</span> · Enrollment</header><h1>Enrollment unavailable</h1><p>Ask a mentor for an enrollment link once enrollment is enabled.</p></main>);
