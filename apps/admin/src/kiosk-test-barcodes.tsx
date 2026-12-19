import { pilotIds, pilotPrefix } from '../../../packages/shared/src/barcode-pilot.js';
import { AddDialog } from './add-dialog.js';
import { AdminButton } from './admin-controls.js';

// Pre-encoded Code 128 run widths for the two fixed test fixtures (including checksums).
// This keeps the rendered badges vector-sharp without a barcode dependency.
const patterns: Record<`${typeof pilotPrefix}${typeof pilotIds[number]}`, string> = {
  'STARK:00000000001234':'BaAbAdBaCaAcBaCcAaAaAcBcBcAaCaAaBcCaCbAbBaAaCaDaBaBbBbBaBbBbBaBbBbBaBbBbBaBbBbAaBbCbAcAaBcDaBaBaBcCaAaB',
  'STARK:00000000001235':'BaAbAdBaCaAcBaCcAaAaAcBcBcAaCaAaBcCaCbAbBaAaCaDaBaBbBbBaBbBbBaBbBbBaBbBbBaBbBbAaBbCbAcAcBaBbBbBaBcCaAaB',
};

function bars(pattern:string){
  let x=12; // Quiet zone on each side (12 modules).
  let path='';
  for(const run of pattern){
    const width=run.toLowerCase().charCodeAt(0)-96;
    if(run===run.toUpperCase())path+=`M${x} 8h${width}v56h-${width}z`;
    x+=width;
  }
  return {path,width:x+12};
}

export function KioskTestBarcodes({id,kioskName,onDismiss}:{id:string;kioskName:string;onDismiss:()=>void}){
  return <AddDialog className="kiosk-test-barcodes-dialog" id={id} labelledBy={id+'-heading'} onDismiss={onDismiss}>
    <div className="kiosk-test-barcodes">
      <header className="staff-intro">
        <h3 id={id+'-heading'}>Test barcodes</h3>
        <p>Scan a badge with the scanner connected to {kioskName}. Test scans don’t count toward attendance</p>
      </header>
      {pilotIds.map((badge,index)=>{
        const label=index===0?'Test badge A':'Test badge B';
        const {path,width}=bars(patterns[`${pilotPrefix}${badge}`]);
        return <figure key={badge}>
          <figcaption>{label}</figcaption>
          <svg role="img" aria-label={label+' barcode'} viewBox={`0 0 ${width} 72`} shapeRendering="crispEdges">
            <rect width={width} height="72" fill="white"/>
            <path d={path} fill="black"/>
          </svg>
        </figure>;
      })}
      <div className="staff-toolbar"><AdminButton onClick={onDismiss}>Close</AdminButton></div>
    </div>
  </AddDialog>;
}
