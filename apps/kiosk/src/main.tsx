import { createRoot } from 'react-dom/client';
import './style.css';

function Kiosk() {
  return <main><header><span className="stark-brand">STARK</span> <span>· Kiosk</span></header><section><h1>Attendance kiosk</h1><p>Setup required</p><p>Attendance becomes available after device registration is implemented.</p></section><footer>Student Time and Attendance Record Keeping</footer></main>;
}
const root = document.getElementById('root');
if (!root) throw new Error('Missing root');
createRoot(root).render(<Kiosk />);
