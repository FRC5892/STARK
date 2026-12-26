import { pilotIds, pilotPrefix } from '../../../packages/shared/src/barcode-pilot.js';
import { Flex, Text } from '@radix-ui/themes';
import { AdminButton, AdminFormActions } from './admin-controls.js';
import { AdminDialog } from './admin-dialog.js';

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

export function KioskTestBarcodes({id,onDismiss}:{id:string;onDismiss:()=>void}){
  return <AdminDialog id={id} title="Test barcodes" description="Test scans don’t count toward attendance" light onDismiss={onDismiss}>
    <Flex direction="column" gap="7" className="kiosk-test-barcodes">
      {pilotIds.map((badge,index)=>{
        const label=index===0?'Test badge A':'Test badge B';
        const {path,width}=bars(patterns[`${pilotPrefix}${badge}`]);
        return <figure key={badge}>
          <Text asChild weight="medium"><figcaption>{label}</figcaption></Text>
          <svg role="img" aria-label={label+' barcode'} viewBox={`0 0 ${width} 72`} shapeRendering="crispEdges">
            <rect width={width} height="72" fill="white"/>
            <path d={path} fill="black"/>
          </svg>
        </figure>;
      })}
    </Flex>
    <AdminFormActions><AdminButton onClick={onDismiss}>Close</AdminButton></AdminFormActions>
  </AdminDialog>;
}
