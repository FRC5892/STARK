import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium, expect } from '@playwright/test';
import { createServer } from 'vite';

const { values } = parseArgs({ options: {
  role: { type: 'string', default: 'system-admin' },
  check: { type: 'boolean', default: false },
  help: { type: 'boolean', short: 'h', default: false },
} });
if (values.help) {
  process.stdout.write('npm run dev:admin -- [--role system-admin|mentor] [--check]\n');
  process.exit(0);
}
if (values.role !== 'system-admin' && values.role !== 'mentor') {
  throw new Error('Choose --role system-admin or --role mentor');
}

// All preview records are synthetic, in memory, and per browser context.
// This handles requests only inside the preview browser, not on the Vite server.
async function installFixtures(context, origin, role) {
  const now = () => new Date().toISOString();
  const today = new Intl.DateTimeFormat('en-CA',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const accounts = [
    {id:randomUUID(),email:'admin@example.test',displayName:'Casey Example',role:'SYSTEM_ADMIN',active:true,bound:true},
    {id:randomUUID(),email:'mentor@example.test',displayName:'Jordan Example',role:'MENTOR',active:true,bound:true},
  ];
  const actor = accounts.find(account=>account.role===role);
  const students = [
    {id:randomUUID(),externalId:'0000123',firstName:'Taylor',lastName:'Sample',preferredName:null,graduationYear:2028,active:true,updatedAt:now()},
    {id:randomUUID(),externalId:'0000124',firstName:'Avery',lastName:'Sample',preferredName:null,graduationYear:2027,active:false,updatedAt:now()},
  ];
  const reviews=[{
    id:randomUUID(),studentId:students[0].id,studentName:'Taylor Sample',meetingDay:'2026-12-18',
    checkInAt:'2026-12-18T23:44:00.000Z',earlier:[{
      checkInAt:'2026-12-18T21:15:00.000Z',checkOutAt:'2026-12-18T23:42:00.000Z',
    }],decision:null,
  }];
  // Keep a recorded session in today's reporting range independently of the pending review.
  const recorded = {studentId:students[0].id,meetingDay:today,completedMs:7200000,decision:{kind:'recorded',hours:0}};
  const sessions=()=>[recorded,...reviews];
  const countedSessions=(from,to)=>sessions().filter(row=>row.meetingDay>=from&&row.meetingDay<=to&&row.decision?.kind!=='stray_scan');
  const totalsFor=(student,from,to)=>{
    const counted=countedSessions(from,to).filter(row=>row.studentId===student.id);
    const completedMs=counted.reduce((sum,row)=>sum+(row.completedMs??0),0);
    const approvedMs=counted.reduce((sum,row)=>sum+(row.decision?.hours??0)*3600000,0);
    return {completedMs,approvedMs,totalMs:completedMs+approvedMs,pendingCount:counted.filter(row=>!row.decision).length,
      meetingCount:new Set(counted.map(row=>row.meetingDay)).size,sessionCount:counted.length,
      lastAttendedDay:counted.map(row=>row.meetingDay).sort().at(-1)??null};
  };
  const devices = [
    {id:randomUUID(),label:'Main kiosk',status:'active',registeredAt:now(),lastSeenAt:now(),revokedAt:null,activation:{id:randomUUID(),openedAt:now()},test:null},
    {id:randomUUID(),label:'Backup kiosk',status:'standby',registeredAt:now(),lastSeenAt:null,revokedAt:null,activation:null,test:null},
  ];
  const securityLogs=[], kioskLogs=[], studentLogs=new Map();
  let signedIn=true,syncDraft=null,sampleStatus=null,liveSync=null;
  const transferLogs=[];
  await context.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url()),method=request.method();
    if(url.origin!==origin)return route.abort('blockedbyclient');
    if(!url.pathname.startsWith('/api/'))return route.continue();
    const reply=(json,status=200)=>route.fulfill({status,json,headers:{'Cache-Control':'no-store'}});
    const fail=(error,status=400)=>reply({error},status);
    const path=url.pathname.replace(/^\/api\/v1\//,'');
    if(path==='version'&&method==='GET')return reply({version:'local'});
    if(path==='auth/me'&&method==='GET')return signedIn&&actor.active?reply({user:actor}):fail('not_authenticated',401);
    if(path==='auth/logout'&&method==='POST'){signedIn=false;return reply({ok:true});}
    if(!path.startsWith('admin/'))return fail('not_found',404);
    if(!signedIn||!actor.active)return fail('not_authenticated',401);
    const [,resource,id,action]=path.split('/');
    if(path==='admin/attendance/reviews/count'&&method==='GET'){
      return reply({count:reviews.filter(review=>!review.decision).length});
    }
    if(path==='admin/attendance/reviews/scans'&&method==='GET'){
      return reply({scans:[{id:randomUUID(),studentName:'ID 000125',kiosk:'Main kiosk',reason:'scan_time',
        capturedAt:'2026-12-18T23:50:00.000Z',receivedAt:'2026-12-18T23:52:00.000Z',attendedThatDay:false}],hasMore:false,total:1,windowDays:14});
    }
    if(path==='admin/attendance/reviews'){
      if(method==='GET'){
        const resolved=url.searchParams.get('state')==='resolved';
        return reply({reviews:reviews.filter(review=>Boolean(review.decision)===resolved),hasMore:false});
      }
      if(method==='POST'){
        const {sessionIds,hours,kind}=request.postDataJSON();
        const selected=reviews.filter(review=>sessionIds.includes(review.id)&&!review.decision);
        if(selected.length!==sessionIds.length)return fail('stale_reviews',409);
        for(const review of selected)review.decision={hours,kind,reviewedAt:now(),actor:actor.displayName};
        return reply({resolved:selected.length});
      }
    }
    if(path==='admin/attendance/reports/days/calendar'&&method==='GET'){
      const month=url.searchParams.get('month');
      const days=[...new Set(sessions().filter(row=>row.meetingDay.startsWith(month)&&row.decision?.kind!=='stray_scan').map(row=>row.meetingDay))].sort();
      return reply({days:days.map(day=>({id:day,day}))});
    }
    if(path==='admin/attendance/reports/days'&&method==='GET'){
      const from=url.searchParams.get('from'),to=url.searchParams.get('to');
      const grouped=new Map();
      for(const session of countedSessions(from,to)){
        const id=session.meetingDay+':'+session.studentId;
        const student=students.find(row=>row.id===session.studentId);
        const row=grouped.get(id)??{id,studentId:session.studentId,studentName:[student.preferredName||student.firstName,student.lastName].filter(Boolean).join(' '),
          meetingDay:session.meetingDay,totalMs:0,sessionCount:0,status:'recorded'};
        row.totalMs+=(session.completedMs??0)+(session.decision?.hours??0)*3600000;
        row.sessionCount++;
        if(!session.decision)row.status='missed_checkout';
        grouped.set(id,row);
      }
      const rows=[...grouped.values()].sort((a,b)=>b.meetingDay.localeCompare(a.meetingDay)||a.studentName.localeCompare(b.studentName));
      const page=Number(url.searchParams.get('page')??1);
      const entries=rows.slice((page-1)*25,page*25).map(row=>({...row,attendeeCount:rows.filter(other=>other.meetingDay===row.meetingDay).length,maxTotalMs:Math.max(0,...rows.filter(other=>other.meetingDay===row.meetingDay).map(other=>other.totalMs)),checkedInCount:0}));
      return reply({entries,hasMore:rows.length>page*25});
    }
    if(path==='admin/attendance/reports'&&method==='GET'){
      const from=url.searchParams.get('from'),to=url.searchParams.get('to');
      const rows=students.filter(student=>student.active).map(student=>{
        return {id:student.id,studentName:[student.preferredName||student.firstName,student.lastName].filter(Boolean).join(' '),
          ...totalsFor(student,from,to)};
      });
      const sort=url.searchParams.get('sort');
      if(sort==='date-desc'||sort==='date-asc')rows.sort((a,b)=>{
        const order=(a.lastAttendedDay??'').localeCompare(b.lastAttendedDay??'');
        return (sort==='date-desc'?-order:order)||a.studentName.localeCompare(b.studentName);
      });
      return reply({students:rows,hasMore:false,maxTotalMs:Math.max(0,...rows.map(row=>row.totalMs))});
    }
    if(path==='admin/enrollment/sessions/open'&&method==='GET')return reply({sessions:[],pendingReviewCount:0});
    if(path==='admin/enrollment/sessions'&&method==='GET')return reply({sessions:[],pending:[],activity:[]});
    if(resource!=='students'&&actor.role!=='SYSTEM_ADMIN')return fail('forbidden',403);
    const body=request.postDataJSON()??{};
    if(path==='admin/sync/configuration'){
      if(method==='GET')return reply({draft:syncDraft,live:liveSync,publicationAvailable:true,serviceAccountEmail:'stark-sync@fixture.iam.gserviceaccount.com',sample:sampleStatus});
      if(method==='PUT'){
        if((syncDraft?.revision??null)!==body.expectedRevision)return fail('stale_configuration',409);
        const {workbookUrl,seasonLabel,from,to}=body;
        if(!workbookUrl||!seasonLabel||!from||!to||from>to)return fail('invalid_input');
        syncDraft={seasonId:syncDraft?.seasonId??randomUUID(),workbookUrl,seasonLabel,from,to,revision:(syncDraft?.revision??0)+1};
        sampleStatus={rosterTitle:'STARK Sample '+seasonLabel+' Roster',dailyTitle:'STARK Sample '+seasonLabel+' Daily hours',state:'idle',lastSuccessfulAt:null,error:null};
        transferLogs.unshift({id:randomUUID(),actor:actor.displayName,action:'SHEETS_DRAFT_SAVED',from,to,rowCount:null,occurredAt:now()});
        return reply({draft:syncDraft,live:liveSync,publicationAvailable:true,serviceAccountEmail:'stark-sync@fixture.iam.gserviceaccount.com',sample:sampleStatus});
      }
    }
    if(path.startsWith('admin/sync/live/')&&method==='POST'){
      const operation=path.split('/').at(-1);
      if(operation==='audience'){
        const selected=body.kind==='draft'?syncDraft:liveSync;
        if(!selected||selected.seasonId!==body.seasonId||selected.revision!==body.expectedRevision)return fail('stale_configuration',409);
        return reply({approval:{workbookId:new URL(selected.workbookUrl).pathname.split('/')[3],ownerEmail:'school.owner@example.test',members:[{email:'school.mentor@example.test',role:'reader'}]}});
      }
      if(operation==='activate'){
        if(!syncDraft||syncDraft.seasonId!==body.seasonId||syncDraft.revision!==body.expectedRevision||!body.confirmSchoolApproval)return fail('stale_configuration',409);
        liveSync={...syncDraft,revision:(liveSync?.revision??0)+1,enabled:true,state:'idle',lastSuccessfulAt:null,error:null};syncDraft=null;sampleStatus=null;
      }else{
        if(!liveSync||liveSync.revision!==body.expectedRevision)return fail('stale_configuration',409);
        if(operation==='pause')liveSync={...liveSync,enabled:false,revision:liveSync.revision+1};
        else if(operation==='resume'&&body.confirmSchoolApproval)liveSync={...liveSync,enabled:true,revision:liveSync.revision+1};
        else if(operation==='sync'&&liveSync.enabled)liveSync={...liveSync,state:'succeeded',lastSuccessfulAt:now()};
        else return fail('invalid_input',400);
      }
      return reply({live:liveSync});
    }
    if(path==='admin/sync/sample-sync'&&method==='POST'){
      if(!syncDraft||body.expectedRevision!==syncDraft.revision||body.confirmSample!==true)return fail('stale_configuration',409);
      sampleStatus={...sampleStatus,state:'succeeded',lastSuccessfulAt:now(),error:null};
      return reply({result:'published',revision:syncDraft.revision,sample:sampleStatus});
    }
    if(path==='admin/sync/test-connection'&&method==='POST')return reply({result:'write_access_verified',revision:syncDraft?.revision??null});
    if(path==='admin/sync/history'&&method==='GET')return reply({logs:transferLogs,hasMore:false});
    if((path==='admin/students/export.csv'||path.startsWith('admin/students/import/'))&&actor.role!=='SYSTEM_ADMIN')return fail('forbidden',403);
    if(resource==='students'){
      if((!id&&method==='GET')||(id==='search'&&method==='POST')){
        const {search='',status='all',sort='name',page=1,attendance}=body;
        const q=String(search).toLowerCase();
        const matches=students.filter(student=>(status==='all'||student.active===(status==='active'))&&
          [student.externalId,[student.firstName,student.lastName].join(' '),[student.lastName,student.firstName].join(' '),
            [student.preferredName||student.firstName,student.lastName].join(' '),String(student.graduationYear??'')].some(v=>v.toLowerCase().includes(q)))
          .map(student=>attendance?{...student,...totalsFor(student,attendance.from,attendance.to)}:student)
          .filter(student=>!attendance||(student.totalMs>=Number(attendance.minHours??0)*3600000&&
            (attendance.maxHours===undefined||student.totalMs<=Number(attendance.maxHours)*3600000)))
          .sort((a,b)=>{
            const name=(a.lastName??'').localeCompare(b.lastName??'')||(a.firstName??'').localeCompare(b.firstName??'');
            const direction=sort.endsWith('-desc')?-1:1;
            if(sort.startsWith('id'))return direction*a.externalId.localeCompare(b.externalId)||name;
            if(sort.startsWith('year'))return direction*((a.graduationYear??9999)-(b.graduationYear??9999))||name;
            if(sort.startsWith('status'))return direction*(Number(b.active)-Number(a.active))||name;
            if(sort.startsWith('total'))return direction*(a.totalMs-b.totalMs)||name;
            if(sort.startsWith('recorded'))return direction*(a.completedMs-b.completedMs)||name;
            if(sort.startsWith('approved'))return direction*(a.approvedMs-b.approvedMs)||name;
            if(sort.startsWith('pending'))return direction*(a.pendingCount-b.pendingCount)||name;
            if(sort.startsWith('participation'))return direction*(a.meetingCount-b.meetingCount)||direction*(a.sessionCount-b.sessionCount)||name;
            if(sort.startsWith('date'))return direction*(a.lastAttendedDay??'').localeCompare(b.lastAttendedDay??'')||name;
            return direction*name;
          });
        const rows=matches.slice((page-1)*25,page*25).map(s=>{const visible=Math.min(4,Math.max(0,s.externalId.length-2));return {...s,externalId:'••••'+(visible?s.externalId.slice(-visible):'')};});
        return reply({students:rows,total:students.length,matched:matches.length,hasMore:matches.length>page*25,
          ...(attendance?{maxTotalMs:Math.max(0,...matches.map(row=>row.totalMs))}:{})});
      }
      if(!id&&method==='POST'){
        if(students.some(s=>s.externalId===body.externalId))return fail('duplicate_id',409);
        const student={...body,id:randomUUID(),updatedAt:now()};
        students.push(student);
        return reply({student},201);
      }
      const student=students.find(s=>s.id===id);
      if(!student)return fail('not_found',404);
      if(!action&&method==='GET')return reply({student});
      if(action==='audit'&&method==='GET')return reply({logs:studentLogs.get(id)??[]});
      if(!action&&method==='PATCH'){
        const {expectedUpdatedAt,...changes}=body;
        if(expectedUpdatedAt!==student.updatedAt)return fail('stale_student',409);
        if(changes.externalId&&students.some(s=>s.id!==id&&s.externalId===changes.externalId))return fail('duplicate_id',409);
        const before={...student};
        Object.assign(student,changes,{updatedAt:now()});
        const log={id:randomUUID(),action:'UPDATED',actor:actor.displayName,occurredAt:now(),before,after:{...student}};
        studentLogs.set(id,[log,...(studentLogs.get(id)??[])]);
        return reply({student});
      }
    }
    if(resource==='security-logs'&&!id&&method==='GET')return reply({logs:securityLogs});
    if(resource==='users'){
      if(!id&&method==='GET')return reply({users:accounts});
      if(!id&&method==='POST'){
        if(accounts.some(account=>account.email===body.email))return fail('already_exists',409);
        const user={id:randomUUID(),email:body.email,displayName:null,role:body.role,active:true,bound:false};
        accounts.push(user);
        securityLogs.unshift({id:randomUUID(),actorId:actor.id,targetUserId:user.id,action:'USER_ADDED_'+user.role,occurredAt:now()});
        return reply({user},201);
      }
      const user=accounts.find(account=>account.id===id);
      if(!user)return fail('not_found',404);
      if(!action&&method==='PATCH'){
        const oldRole=user.role;
        if(user.role==='SYSTEM_ADMIN'&&(body.role==='MENTOR'||body.active===false)&&
          !accounts.some(other=>other!==user&&other.active&&other.bound&&other.role==='SYSTEM_ADMIN'))return fail('last_admin',409);
        Object.assign(user,{role:body.role??user.role,active:body.active??user.active});
        securityLogs.unshift({id:randomUUID(),actorId:actor.id,targetUserId:user.id,
          action:oldRole!==user.role?'USER_ROLE_'+oldRole+'_TO_'+user.role:user.active?'USER_REACTIVATED':'USER_DEACTIVATED',occurredAt:now()});
        return reply({user});
      }
    }
    if(resource==='kiosks'){
      if(!id&&method==='GET')return reply({devices});
      if(id==='audit'&&method==='GET')return reply({logs:kioskLogs});
      if(id==='pair'&&method==='POST'){
        if(body.code!=='DEADBEEF01')return fail('pairing_invalid',409);
        const device={id:randomUUID(),label:body.label,status:'standby',registeredAt:now(),lastSeenAt:null,revokedAt:null,activation:null,test:null};
        devices.push(device);
        return reply({device},201);
      }
      const device=devices.find(item=>item.id===id&&item.status!=='revoked');
      if(!device)return fail('not_found',404);
      if(!action&&method==='PATCH'){
        device.label=body.label;
        return reply({device});
      }
      if(action==='test'&&method==='POST'){
        if(body.expectedTestId!==(device.test?.id??null))return fail('test_changed',409);
        device.test=body.enabled?{id:randomUUID(),expiresAt:new Date(Date.now()+30*60000).toISOString()}:null;
        return reply({test:device.test});
      }
      if(['activate','deactivate','revoke'].includes(action)&&method==='POST'){
        if(body.expectedActivationId!==(device.activation?.id??null))return fail('activation_changed',409);
        if(action==='activate'){
          if(device.activation)return reply({ok:true});
          Object.assign(device,{status:'active',activation:{id:randomUUID(),openedAt:now()}});
        }else{
          Object.assign(device,{status:action==='revoke'?'revoked':'standby',activation:null});
          if(action==='revoke')Object.assign(device,{revokedAt:now(),test:null});
        }
        kioskLogs.unshift({id:randomUUID(),actorId:actor.id,deviceId:device.id,action,detail:null,occurredAt:now()});
        return reply({ok:true});
      }
    }
    return fail('not_found',404);
  });
}

async function checkPreview(page, role) {
  const label=role==='SYSTEM_ADMIN'?'System Admin':'Mentor';
  await expect(page.locator('.admin-role-badge')).toHaveText(label);
  await page.getByRole('link',{name:/^Pending/}).click();
  await expect(page.getByText('5:44 PM',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Dismiss',exact:true}).click();
  await page.getByRole('dialog').getByRole('button',{name:'Dismiss',exact:true}).click();
  // The dismissal removes the actionable review without removing the separate unrecorded scan.
  await expect(page.getByRole('button',{name:'Approve',exact:true})).toHaveCount(0);
  const scan=page.getByRole('region',{name:'Scans not recorded'}).getByRole('row',{name:'ID 000125 scan'});
  await expect(scan).toBeVisible();
  await expect(scan.getByText('Main kiosk',{exact:true})).toBeVisible();
  await expect(scan.getByText('No attendance',{exact:true})).toBeVisible();
  await expect(scan.getByRole('button')).toHaveCount(0);
  await page.getByRole('link',{name:'Students',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Students',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Student roster operations',exact:true}).click();
  await page.getByRole('menuitem',{name:'Add student',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Add student'});
  await dialog.getByLabel('Student ID',{exact:true}).fill('0000777');
  await dialog.getByLabel('First name',{exact:true}).fill('Morgan');
  await dialog.getByLabel('Last name',{exact:true}).fill('Fixture');
  const add=dialog.getByRole('button',{name:'Add',exact:true});
  await expect(add).toBeDisabled();
  const graduationYear=dialog.getByRole('combobox',{name:'Graduation year',exact:true});
  await graduationYear.click();
  const year=String(new Date().getFullYear()+1);
  await page.getByRole('option',{name:year,exact:true}).click();
  await expect(graduationYear).toHaveText(year);
  await add.click();
  await expect(page.getByRole('button',{name:'Edit Morgan Fixture (••••0777)'})).toBeVisible();
  const roster=page.getByRole('region',{name:'Student roster'});
  const taylor=roster.getByRole('row').filter({has:page.getByText('Taylor Sample',{exact:true})});
  await expect(taylor.getByText('2.00',{exact:true})).toBeVisible();
  await expect(taylor.getByRole('button',{name:'Attendance history for Taylor Sample'})).toBeVisible();
  const reports=page.getByRole('link',{name:'Attendance',exact:true});
  await expect(reports).toHaveAttribute('href','/admin/?view=reports');
  await reports.click();
  const daily=page.getByRole('region',{name:'Attendance by day'});
  const attendee=daily.getByRole('row').filter({has:page.getByText('Taylor Sample',{exact:true})});
  await expect(attendee.getByText('2.00',{exact:true})).toBeVisible();
  await expect(attendee.getByRole('button',{name:'Attendance history for Taylor Sample'})).toBeVisible();
  await page.getByRole('link',{name:'Students',exact:true}).click();
  if(role==='MENTOR'){
    await expect(page.getByRole('link',{name:'Settings',exact:true})).toHaveCount(0);
    await expect(page.getByRole('radio',{name:'Users',exact:true})).toHaveCount(0);
    await expect(page.getByRole('radio',{name:'Kiosks',exact:true})).toHaveCount(0);
    await expect(page.getByRole('radio',{name:'Sync',exact:true})).toHaveCount(0);
    return;
  }
  await page.getByRole('navigation',{name:'Admin navigation'}).getByRole('link',{name:'Settings',exact:true}).click();
  await expect(page.getByRole('navigation',{name:'Settings navigation'}).getByRole('radio',{name:'Users',exact:true})).toHaveAttribute('aria-checked','true');
  await expect(page.getByText('mentor@example.test')).toBeVisible();
  await page.getByRole('button',{name:'Edit mentor@example.test'}).click();
  const adminEdit=page.getByRole('dialog',{name:'Edit user'});
  await expect(adminEdit.getByRole('switch',{name:'Account status'})).toBeChecked();
  await adminEdit.getByRole('button',{name:'Cancel'}).click();
  await page.getByRole('radio',{name:'Kiosks',exact:true}).click();
  const backup=page.locator('[data-kiosk-record]').filter({hasText:'Backup kiosk'});
  const mode=backup.getByRole('switch',{name:'Test mode'});
  await expect(mode).not.toBeChecked();
  await mode.click();
  await expect(mode).toBeChecked();
  await expect(backup.getByRole('button',{name:'Show test barcodes'})).toBeVisible();
  await mode.click();
  await expect(mode).not.toBeChecked();
  await expect(backup.getByRole('button',{name:'Show test barcodes'})).toHaveCount(0);
  await backup.getByRole('button',{name:'Edit Backup kiosk'}).click();
  const kioskEdit=page.getByRole('dialog',{name:'Edit kiosk'});
  await kioskEdit.getByLabel('Kiosk name',{exact:true}).fill('Workshop fixture');
  await kioskEdit.getByRole('button',{name:'Save',exact:true}).click();
  await expect(page.getByText('Workshop fixture',{exact:true})).toBeVisible();
  await page.getByRole('radio',{name:'Sync',exact:true}).click();
  const syncSetup=page.getByRole('region',{name:'Google Sheets setup'});
  await expect(syncSetup.getByRole('button',{name:'Edit',exact:true})).toBeEnabled();
  await expect(syncSetup.getByRole('button',{name:'Sync',exact:true})).toBeDisabled();
  await expect(page.getByRole('region',{name:'Student roster CSV'})).toBeVisible();
}

const server=await createServer({
  root:fileURLToPath(new URL('../apps/admin/',import.meta.url)),
  configFile:false,envDir:false,base:'/admin/',
  define:{__STARK_BUILD_VERSION__:JSON.stringify('local')},
  server:{host:'127.0.0.1',port:0,strictPort:true,open:false},
});
let browser;
try{
  await server.listen();
  const {port}=server.httpServer.address();
  const origin='http://127.0.0.1:'+port;
  browser=await chromium.launch({headless:values.check,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH});
  if(values.check){
    const outside=await fetch(origin+'/api/v1/auth/me');
    expect(outside.headers.get('content-type')??'').not.toMatch(/application\/json/);
    for(const role of ['MENTOR','SYSTEM_ADMIN']){
      const context=await browser.newContext({serviceWorkers:'block'});
      try{
        await installFixtures(context,origin,role);
        const page=await context.newPage();
        await page.goto(origin+'/admin/?view=students');
        await checkPreview(page,role);
      }finally{await context.close();}
    }
    process.stdout.write('Admin preview smoke check passed for Mentor and System Admin\n');
  }else{
    const context=await browser.newContext({serviceWorkers:'block'});
    const role=values.role==='mentor'?'MENTOR':'SYSTEM_ADMIN';
    await installFixtures(context,origin,role);
    const page=await context.newPage();
    process.stdout.write('STARK Admin fixture preview ('+values.role+'). All changes are temporary. Pairing code: DEADBEEF01\n');
    const finished=new Promise(resolve=>{
      page.once('close',()=>resolve());
      browser.once('disconnected',()=>resolve());
      process.once('SIGINT',()=>resolve());
    });
    await page.goto(origin+'/admin/?view=students');
    await finished;
  }
}finally{
  await browser?.close();
  await server.close();
}
