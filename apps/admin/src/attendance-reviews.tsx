import { Badge, Card, DataList, Flex, Grid, SegmentedControl, Separator, Spinner, Text } from '@radix-ui/themes';
import { useState } from 'react';
import { HttpError, useNotify } from 'ra-core';
import { AdminButton, AdminCheckbox, AdminError, AdminSelectField } from './admin-controls.js';
import { AdminDialog } from './admin-dialog.js';
import { adminQueryClient, pendingReviewsResource, resolveReviews, resolvedReviewsResource, useReviewPage } from './data-provider.js';
import { TabRefreshButton } from './refresh-icon.js';

export const reviewCountKey=['attendance-review-count'] as const;
type ApprovalKind='individual'|'bulk'|'stray_scan';
type ReviewRow={
  id:string;
  studentId:string;
  studentName:string;
  meetingDay:string;
  checkInAt:string;
  earlier:{checkInAt:string;checkOutAt:string}[];
  decision:{hours:number;kind:ApprovalKind;reviewedAt:string;actor:string}|null;
};
type Draft={rows:ReviewRow[];kind:ApprovalKind};
const zone='America/Chicago';
const dateFormat=new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
const timeFormat=new Intl.DateTimeFormat('en-US',{hour:'numeric',minute:'2-digit',timeZone:zone});
const reviewFormat=new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZone:zone});
const studentsLabel=(count:number)=>count===1?'1 student':count+' students';
const hoursLabel=(hours:number)=>hours===1?'1 hour':hours+' hours';

function ReviewCard({row,selected,onSelection,onReview,onDismiss}:{
  row:ReviewRow;selected:boolean;onSelection:(checked:boolean)=>void;onReview:()=>void;onDismiss:()=>void;
}) {
  const resolved=row.decision;
  return <Card asChild size="2" variant="surface"><article aria-label={row.studentName+' on '+row.meetingDay}>
    <Flex direction="column" gap="3">
      <Flex justify="between" align="start" gap="2" wrap="wrap">
        <Flex direction="column" gap="1">
          <Text as="div" weight="bold">{row.studentName}</Text>
          <Text as="div" size="2" color="gray">{dateFormat.format(new Date(row.meetingDay+'T00:00:00Z'))}</Text>
        </Flex>
        <Badge color={resolved?.hours?'jade':resolved?'gray':'amber'} radius="full">
          {resolved?(resolved.hours?hoursLabel(resolved.hours)+' approved':'Stray scan'):'Missing checkout'}
        </Badge>
      </Flex>
      <Separator size="4" />
      <DataList.Root size="1" orientation={{initial:'vertical',sm:'horizontal'}}>
        <DataList.Item>
          <DataList.Label>Flagged check-in</DataList.Label>
          <DataList.Value><Text weight="bold"><time dateTime={row.checkInAt}>{timeFormat.format(new Date(row.checkInAt))}</time></Text></DataList.Value>
        </DataList.Item>
        <DataList.Item>
          <DataList.Label>Earlier that day</DataList.Label>
          <DataList.Value>
            {row.earlier.length===0?<Text color="gray">No earlier completed sessions</Text>:
              <Flex direction="column" gap="1">{row.earlier.map(session=><Text key={session.checkInAt}>
                In {timeFormat.format(new Date(session.checkInAt))} · Out {timeFormat.format(new Date(session.checkOutAt))}
              </Text>)}</Flex>}
          </DataList.Value>
        </DataList.Item>
        {resolved&&<DataList.Item>
          <DataList.Label>Reviewed by</DataList.Label>
          <DataList.Value><Flex direction="column" gap="1"><Text>{resolved.actor}{resolved.kind==='bulk'?' · Bulk approval':''}</Text>
            <Text size="1" color="gray">{reviewFormat.format(new Date(resolved.reviewedAt))}</Text></Flex></DataList.Value>
        </DataList.Item>}
      </DataList.Root>
      {!resolved&&<Flex justify="between" align="center" gap="2" wrap="wrap">
        <AdminCheckbox label={'Select '+row.studentName} checked={selected} onCheckedChange={onSelection} />
        <Flex gap="2" wrap="wrap">
          <AdminButton size="2" onClick={onDismiss}>Mark stray</AdminButton>
          <AdminButton size="2" onClick={onReview}>Assign hours</AdminButton>
        </Flex>
      </Flex>}
    </Flex>
  </article></Card>;
}

export function AttendanceReviews() {
  const [resolved,setResolved]=useState(false);
  const [page,setPage]=useState(1);
  const [selected,setSelected]=useState<string[]>([]);
  const [draft,setDraft]=useState<Draft|null>(null);
  const [hours,setHours]=useState('1');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const notify=useNotify();
  const list=useReviewPage<ReviewRow>(resolved,page);
  const rows=list.data??[];
  const chosen=rows.filter(row=>selected.includes(row.id));
  function choose(kind:ApprovalKind,rows:ReviewRow[]) {
    setError('');setHours('1');setDraft({kind,rows});
  }
  async function refresh() {
    await Promise.all([list.refetch(),adminQueryClient.invalidateQueries({queryKey:reviewCountKey})]);
  }
  async function submit() {
    if(!draft||busy) return;
    setBusy(true);setError('');
    try {
      const {resolved:count}=await resolveReviews({sessionIds:draft.rows.map(row=>row.id),hours:draft.kind==='stray_scan'?0:Number(hours),kind:draft.kind});
      setSelected([]);setDraft(null);setPage(1);
      await Promise.all([
        adminQueryClient.invalidateQueries({queryKey:[pendingReviewsResource]}),
        adminQueryClient.invalidateQueries({queryKey:[resolvedReviewsResource]}),
        adminQueryClient.invalidateQueries({queryKey:reviewCountKey}),
      ]);
      notify(draft.kind==='stray_scan'?'Stray scan recorded':count===1?'Hours approved':`Hours approved for ${count} sessions`,{type:'success'});
    } catch (cause) {
      if(cause instanceof HttpError&&cause.status===409){
        setDraft(null);setSelected([]);setError('A selected session is no longer pending. Review the refreshed list');
        await refresh();
      } else setError('Could not confirm the decision. Refresh before trying again');
    } finally { setBusy(false); }
  }
  return <Flex asChild direction="column" gap="4"><section aria-label="Attendance reviews" data-reload-busy={busy} data-reload-dirty={draft!==null}>
    <Flex align="center" justify="between" wrap="wrap" gap="3">
      <SegmentedControl.Root size="2" aria-label="Review status" value={resolved?'resolved':'pending'} onValueChange={value=>{
        setResolved(value==='resolved');setPage(1);setSelected([]);setError('');
      }}>
        <SegmentedControl.Item value="pending">Pending</SegmentedControl.Item>
        <SegmentedControl.Item value="resolved">Resolved</SegmentedControl.Item>
      </SegmentedControl.Root>
      <TabRefreshButton onClick={()=>void refresh()} disabled={list.isFetching||busy} updatedAt={list.meta?.loadedAt}/>
    </Flex>
    {!resolved&&chosen.length>0&&<Card size="1"><Flex align="center" justify="between" gap="2" wrap="wrap">
      <Text size="2">{chosen.length} selected</Text>
      <Flex gap="2" wrap="wrap">
        <AdminButton size="2" onClick={()=>setSelected([])}>Clear selection</AdminButton>
        <AdminButton size="2" color="orange" variant="solid" highContrast onClick={()=>choose('bulk',chosen)}>Approve selected</AdminButton>
      </Flex>
    </Flex></Card>}
    {!draft&&error&&<AdminError>{error}</AdminError>}
    {list.isPending&&!list.error?<Flex align="center" gap="2" role="status"><Spinner/><Text>Loading reviews</Text></Flex>:
      list.error?<AdminError>Could not load reviews. Try refreshing</AdminError>:
        rows.length===0?<Text color="gray">{resolved?'No resolved reviews':'No missed checkouts to review'}</Text>:
          <Grid columns={{initial:'1',md:'2'}} gap="3">{rows.map(row=><ReviewCard key={row.id} row={row} selected={selected.includes(row.id)}
            onSelection={checked=>setSelected(current=>checked?[...new Set([...current,row.id])]:current.filter(id=>id!==row.id))}
            onReview={()=>choose('individual',[row])} onDismiss={()=>choose('stray_scan',[row])}/>)}</Grid>}
    {(page>1||list.pageInfo?.hasNextPage)&&<Flex justify="between" align="center" gap="2">
      <AdminButton disabled={page===1||list.isFetching} onClick={()=>{setPage(page-1);setSelected([]);}}>Previous</AdminButton>
      <Text size="2">Page {page}</Text>
      <AdminButton disabled={!list.pageInfo?.hasNextPage||list.isFetching} onClick={()=>{setPage(page+1);setSelected([]);}}>Next</AdminButton>
    </Flex>}
    {draft&&<AdminDialog id="attendance-review-decision" title={draft.kind==='stray_scan'?'Mark as a stray scan':draft.kind==='bulk'?'Approve selected sessions':'Approve hours'}
      description={draft.kind==='stray_scan'?`${draft.rows[0]?.studentName} will receive no hours for this check-in`:
        draft.kind==='bulk'?`Apply the same hours to ${draft.rows.length} ${draft.rows.length===1?'session':'sessions'} for ${studentsLabel(new Set(draft.rows.map(row=>row.studentId)).size)}`:
        `Set credited hours for ${draft.rows[0]?.studentName}. The original check-in stays unchanged.`}
      onDismiss={()=>{if(!busy){setDraft(null);setError('');}}}>
      {draft.kind!=='stray_scan'&&<AdminSelectField label="Credited hours" value={hours} onValueChange={setHours} disabled={busy}>
        {Array.from({length:8},(_,index)=><option key={index} value={String(index+1)}>{hoursLabel(index+1)}</option>)}
      </AdminSelectField>}
      {error&&<AdminError>{error}</AdminError>}
      <Flex justify="end" gap="2">
        <AdminButton disabled={busy} onClick={()=>{setDraft(null);setError('');}}>Cancel</AdminButton>
        <AdminButton color="orange" variant="solid" highContrast loading={busy} onClick={()=>void submit()}>
          {draft.kind==='stray_scan'?'Mark stray':'Approve '+hoursLabel(Number(hours))}
        </AdminButton>
      </Flex>
    </AdminDialog>}
  </section></Flex>;
}
