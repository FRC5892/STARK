import { Badge, Card, Checkbox, DataList, Flex, Grid, Separator, Table, Text } from '@radix-ui/themes';
import { useState } from 'react';
import { HttpError, useNotify, useRecordSelection } from 'ra-core';
import { AdminResultBadge, AdminMenuFlow, AdminEmptyState, AdminLoading, AdminPrimaryButton, AdminButton, AdminError, AdminFormActions, AdminEvenControlPanel, AdminSelectField, AdminTableRow, AdminDataTable } from './admin-controls.js';
import { AdminHistoryMenu, HistoryPagination, AuditRecordDetails } from './admin-audit.js';
import { AdminDialog } from './admin-dialog.js';
import { adminQueryClient, attendanceReportsResource, kioskScanReviewsResource, pendingReviewsResource, resolveReviews, resolvedReviewsResource, useReviewPage } from './data-provider.js';
import { useMediaQuery } from './use-media-query.js';
import { KioskScanReviews } from './kiosk-scan-reviews.js';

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

type RowProps={
  row:ReviewRow;selected:boolean;onSelection:(checked:boolean)=>void;onReview:()=>void;onDismiss:()=>void;
};

const meetingDate=(row:ReviewRow)=>dateFormat.format(new Date(row.meetingDay+'T00:00:00Z'));

function ReviewIdentity({row,selected,onSelection,showDate=false}:Pick<RowProps,'row'|'selected'|'onSelection'>&{showDate?:boolean}) {
  const name=<Text weight="bold">{row.studentName}</Text>;
  return <Flex direction="column" gap="1">
    <Flex asChild align="center" gap="2"><label>
      <Checkbox aria-label={'Select '+row.studentName} checked={selected}
        onCheckedChange={value=>onSelection(value===true)}/>
      {name}
    </label></Flex>
    {showDate&&<Text size="2" color="gray">{meetingDate(row)}</Text>}
  </Flex>;
}

function ReviewStatus({row}:{row:ReviewRow}) {
  const resolved=row.decision;
  return <Badge color={resolved?.hours?'jade':resolved?'gray':'amber'} radius="full">
    {resolved?(resolved.hours?hoursLabel(resolved.hours)+' approved':'Dismissed'):'Missed checkout'}
  </Badge>;
}

function ReviewTime({value}:{value:string}) {
  return <time dateTime={value}>{timeFormat.format(new Date(value))}</time>;
}

function EarlierSessions({row,compact=false}:{row:ReviewRow;compact?:boolean}) {
  if(!row.earlier.length) return <Text color="gray">{compact?'None':'No earlier checkouts'}</Text>;
  return <Flex direction="column" gap="1">{row.earlier.map(session=><Text key={session.checkInAt}>
    In <ReviewTime value={session.checkInAt}/> · Out <ReviewTime value={session.checkOutAt}/>
  </Text>)}</Flex>;
}

function ReviewAudit({decision}:{decision:NonNullable<ReviewRow['decision']>}) {
  return <Flex direction="column" gap="1"><Text>{decision.actor}{decision.kind==='bulk'?' · Bulk approval':''}</Text>
    <Text size="1" color="gray">{reviewFormat.format(new Date(decision.reviewedAt))}</Text></Flex>;
}

function ReviewActions({onDismiss,onReview}:Pick<RowProps,'onDismiss'|'onReview'>) {
  return <Flex justify="end" gap="2" wrap="wrap">
    <AdminButton size="2" onClick={onDismiss}>Dismiss</AdminButton>
    <AdminButton size="2" onClick={onReview}>Approve</AdminButton>
  </Flex>;
}

function ReviewCard(props:RowProps) {
  const {row}=props;
  return <Card asChild size="2" variant="surface"><article aria-label={row.studentName+' on '+row.meetingDay}>
    <Flex direction="column" gap="3">
      <Grid columns="minmax(0,1fr) auto" align="start" gap="2">
        <ReviewIdentity {...props} showDate/><ReviewStatus row={row}/>
      </Grid>
      <Separator size="4" />
      <DataList.Root size="1" orientation={{initial:'vertical',sm:'horizontal'}}>
        <DataList.Item>
          <DataList.Label>Check-in</DataList.Label>
          <DataList.Value><Text weight="bold"><ReviewTime value={row.checkInAt}/></Text></DataList.Value>
        </DataList.Item>
        <DataList.Item>
          <DataList.Label>Earlier that day</DataList.Label>
          <DataList.Value><EarlierSessions row={row}/></DataList.Value>
        </DataList.Item>
      </DataList.Root>
      <ReviewActions {...props}/>
    </Flex>
  </article></Card>;
}

function ReviewTable({entries,onSelectPage}:{
  entries:RowProps[];onSelectPage:(checked:boolean)=>void;
}) {
  const picked=entries.filter(entry=>entry.selected).length;
  const checked=picked===entries.length?true:picked===0?false:'indeterminate';
  return <AdminDataTable caption="Pending reviews">
    <Table.Header><Table.Row>
      <Table.ColumnHeaderCell><Flex asChild align="center" gap="2">
        <label>
          <Checkbox aria-label="Select all on this page" checked={checked} onCheckedChange={value=>onSelectPage(value===true)}/>
          <Text>Student</Text>
        </label>
      </Flex></Table.ColumnHeaderCell>
      <Table.ColumnHeaderCell>Meeting date</Table.ColumnHeaderCell>
      <Table.ColumnHeaderCell>Check-in</Table.ColumnHeaderCell>
      <Table.ColumnHeaderCell>Earlier that day</Table.ColumnHeaderCell>
      <Table.ColumnHeaderCell>Status</Table.ColumnHeaderCell>
      <Table.ColumnHeaderCell justify="end">Actions</Table.ColumnHeaderCell>
    </Table.Row></Table.Header>
    <Table.Body>{entries.map(props=>{
      const {row}=props;
      return <AdminTableRow key={row.id} aria-label={row.studentName+' on '+row.meetingDay}>
        <Table.RowHeaderCell><ReviewIdentity {...props}/></Table.RowHeaderCell>
        <Table.Cell><Text wrap="nowrap">{meetingDate(row)}</Text></Table.Cell>
        <Table.Cell><Text weight="bold" wrap="nowrap"><ReviewTime value={row.checkInAt}/></Text></Table.Cell>
        <Table.Cell><EarlierSessions row={row} compact/></Table.Cell>
        <Table.Cell><ReviewStatus row={row}/></Table.Cell>
        <Table.Cell><ReviewActions {...props}/></Table.Cell>
      </AdminTableRow>;
    })}</Table.Body>
  </AdminDataTable>;
}

function ReviewHistory() {
  const [page,setPage]=useState(1);
  const list=useReviewPage<ReviewRow>(true,page);
  const rows=list.data??[];
  return <Flex asChild direction="column" gap="3"><section aria-label="Review history entries">
    {list.isPending&&!list.error?<AdminLoading>Loading review history…</AdminLoading>:
      list.error?<Flex align="start" direction="column" gap="2">
        <AdminError>Could not load review history</AdminError>
        <AdminButton size="2" onClick={()=>void list.refetch()}>Retry</AdminButton>
      </Flex>:
      rows.length===0?<AdminEmptyState>No reviews yet</AdminEmptyState>:
      rows.map((row,index)=>row.decision&&<Flex key={row.id} direction="column" gap="3">
        {index>0&&<Separator size="4"/>}
        <Flex asChild direction="column" gap="2"><article aria-label={row.studentName+' on '+row.meetingDay}>
          <Flex align="start" justify="between" gap="2" wrap="wrap">
            <Text weight="bold">{row.studentName}</Text><ReviewStatus row={row}/>
          </Flex>
          <AuditRecordDetails fields={[
            ['Meeting date',meetingDate(row)],
            ['Check-in',<ReviewTime value={row.checkInAt}/>],
            ...(row.earlier.length?[['Earlier that day',<EarlierSessions row={row}/>] as const]:[]),
            ['Reviewed by',<ReviewAudit decision={row.decision}/>],
          ]}/>
        </article></Flex>
      </Flex>)}
    <HistoryPagination page={page} busy={list.isFetching} hasNext={list.pageInfo?.hasNextPage} onPage={setPage}/>
  </section></Flex>;
}

export function AttendanceReviews() {
  const wide=useMediaQuery('(min-width: 900px)');
  const [page,setPage]=useState(1);
  // Bulk selections are scoped to this tab and never persisted.
  const [selected,{select,toggle,clearSelection}]=useRecordSelection<ReviewRow>({resource:pendingReviewsResource,disableSyncWithStore:true});
  const [draft,setDraft]=useState<Draft|null>(null);
  const [hours,setHours]=useState('1');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const notify=useNotify();
  const list=useReviewPage<ReviewRow>(false,page);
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
      clearSelection();setDraft(null);setPage(1);
      await Promise.all([
        adminQueryClient.invalidateQueries({queryKey:[pendingReviewsResource]}),
        adminQueryClient.invalidateQueries({queryKey:[resolvedReviewsResource]}),
        adminQueryClient.invalidateQueries({queryKey:[attendanceReportsResource]}),
        adminQueryClient.invalidateQueries({queryKey:[kioskScanReviewsResource]}),
        adminQueryClient.invalidateQueries({queryKey:reviewCountKey}),
      ]);
      notify(draft.kind==='stray_scan'?'Check-in dismissed':count===1?'Hours approved':`Hours approved for ${count} sessions`,{type:'success'});
    } catch (cause) {
      if(cause instanceof HttpError&&cause.status===409){
        setDraft(null);clearSelection();setError('A selected check-in no longer needs review. Check the updated list');
        await refresh();
      } else setError('Could not confirm the decision. Reload the app before trying again');
    } finally { setBusy(false); }
  }
  const entries=rows.map(row=>({
    row,selected:selected.includes(row.id),
    onSelection:()=>toggle(row.id),
    onReview:()=>choose('individual',[row]),onDismiss:()=>choose('stray_scan',[row]),
  }));
  return <Flex asChild direction="column" gap="4"><section aria-label="Attendance reviews" data-reload-busy={busy} data-reload-dirty={draft!==null}>
    <AdminMenuFlow label="Review actions" menu={<AdminHistoryMenu label="Review actions menu" title="Review history" disabled={busy}><ReviewHistory/></AdminHistoryMenu>}>
      {list.isPending&&!list.error?<AdminLoading page>Loading reviews…</AdminLoading>:
        list.error?<AdminError page>Could not load reviews. Try reloading the app</AdminError>:
        rows.length===0?<AdminEmptyState page>No missed checkouts to review</AdminEmptyState>:
          <AdminResultBadge>{rows.length} pending {rows.length===1?'review':'reviews'}{page>1||list.pageInfo?.hasNextPage?' on this page':''}</AdminResultBadge>}
    </AdminMenuFlow>
    {chosen.length>0&&<Card size="1"><Flex align="center" justify="between" gap="2" wrap="wrap">
      <Text size="2">{chosen.length} selected</Text>
      <Flex gap="2" wrap="wrap">
        <AdminButton size="2" onClick={()=>clearSelection()}>Clear selection</AdminButton>
        <AdminPrimaryButton size="2" onClick={()=>choose('bulk',chosen)}>Approve selected</AdminPrimaryButton>
      </Flex>
    </Flex></Card>}
    {!draft&&error&&<AdminError page>{error}</AdminError>}
    {!list.isPending&&!list.error&&rows.length>0&&(wide?<ReviewTable entries={entries} onSelectPage={checked=>checked?select(rows.map(row=>row.id)):clearSelection()}/>:
            entries.map(props=><ReviewCard key={props.row.id} {...props}/>))}
    <HistoryPagination page={page} busy={list.isFetching} hasNext={list.pageInfo?.hasNextPage}
      onPage={next=>{setPage(next);clearSelection();}}/>
    <KioskScanReviews/>
    {draft&&<AdminDialog formLayout={draft.kind!=='stray_scan'} id="attendance-review-decision" title={draft.kind==='stray_scan'?'Dismiss this check-in?':draft.kind==='bulk'?'Approve selected sessions':'Approve hours'}
      description={draft.kind==='stray_scan'?`${draft.rows[0]?.studentName} will receive zero hours. The original scan stays in History`:
        draft.kind==='bulk'?`Apply the same hours to ${draft.rows.length} ${draft.rows.length===1?'session':'sessions'} for ${studentsLabel(new Set(draft.rows.map(row=>row.studentId)).size)}`:
        `Approve hours for ${draft.rows[0]?.studentName}. The original check-in stays unchanged`}
      onDismiss={()=>{if(!busy){setDraft(null);setError('');}}}>
      {draft.kind==='stray_scan'?<>
        {error&&<AdminError>{error}</AdminError>}
        <AdminFormActions>
          <AdminButton disabled={busy} onClick={()=>{setDraft(null);setError('');}}>Cancel</AdminButton>
          <AdminButton color="red" variant="solid" loading={busy} onClick={()=>void submit()}>Dismiss</AdminButton>
        </AdminFormActions>
      </>:<AdminEvenControlPanel beforeActions={error&&<AdminError>{error}</AdminError>}
        actions={<><AdminButton disabled={busy} onClick={()=>{setDraft(null);setError('');}}>Cancel</AdminButton>
          <AdminPrimaryButton loading={busy} onClick={()=>void submit()}>Approve {hoursLabel(Number(hours))}</AdminPrimaryButton></>}>
        <AdminSelectField label="Hours to approve" value={hours} onValueChange={setHours} disabled={busy}>
          {Array.from({length:8},(_,index)=><option key={index} value={String(index+1)}>{hoursLabel(index+1)}</option>)}
        </AdminSelectField>
      </AdminEvenControlPanel>}
    </AdminDialog>}
  </section></Flex>;
}
