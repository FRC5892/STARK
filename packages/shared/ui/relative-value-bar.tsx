// A comparison bar, not a progress indicator or an eligibility target.
export function RelativeValueBar({value,max}:{value:number;max:number}) {
  const width=96;
  const fraction=Number.isFinite(value)&&Number.isFinite(max)&&max>0
    ?Math.max(0,Math.min(1,value/max)):0;
  return <svg data-slot="relative-value-bar" width={width} height="8" viewBox="0 0 96 8" aria-hidden="true" focusable="false">
    <rect width={width} height="8" rx="4" fill="var(--gray-a5)"/>
    {fraction>0&&<rect width={width*fraction} height="8" rx="4" fill="var(--accent-9)"/>}
  </svg>;
}
