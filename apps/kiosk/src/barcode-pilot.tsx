import { useScanQueue } from './scan-queue.js';
import { useScanInput } from './scan-input.js';
import { ScanEntry } from './scan-entry.js';
import { ScanFeedback } from './scan-feedback.js';
import type { ScanPanelProps } from './scan-types.js';

export function BarcodePilot(props:ScanPanelProps){
  const {destination,online,retryRef}=props;
  const queue=useScanQueue(props);
  const entry=useScanInput(props,queue);
  const {local,foreign,unconfirmed,writes,sending,cleared,clearing,recoveryWarning,volatilePending,ready}=queue;
  const {manual,digits,looking}=entry;
  if(!destination&&!local.length&&!foreign&&!unconfirmed&&!writes&&!sending&&!cleared&&!clearing&&!recoveryWarning)return null;
  return <div className="barcode-pilot" data-scan-ready={ready} data-reload-busy={writes>0||sending||looking||clearing} data-reload-dirty={manual&&!!digits||volatilePending}>
    {destination&&<ScanEntry entry={entry} ready={ready}/>}
    {!manual&&<ScanFeedback queue={queue} destination={destination} online={online} retryRef={retryRef}/>}
  </div>;
}
