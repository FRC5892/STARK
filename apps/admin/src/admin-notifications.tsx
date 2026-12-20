import { Callout, Flex, IconButton, Text, Theme } from '@radix-ui/themes';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

type Info={title:string;detail?:string};
const AdminInfo=createContext<((title:string,detail?:string)=>void)|null>(null);

export function useAdminInfo(){
  const show=useContext(AdminInfo);
  if(!show)throw new Error('Missing Admin notifications provider');
  return show;
}

export function AdminNotifications({children}:{children:ReactNode}){
  const [info,setInfo]=useState<Info|null>(null);
  useEffect(()=>{
    if(!info)return;
    const timer=window.setTimeout(()=>setInfo(null),8000);
    return()=>clearTimeout(timer);
  },[info]);
  const close=()=>setInfo(null);
  return <AdminInfo.Provider value={(title,detail)=>setInfo({title,detail})}>
    {children}
    {info&&<div className="admin-notification-slot" data-stark-radix>
      <Theme appearance="light" accentColor="blue" hasBackground={false}>
        <Callout.Root role="status" variant="surface" color="blue" onClick={close}>
          <Callout.Icon aria-hidden="true">ⓘ</Callout.Icon>
          <Flex direction="column" gap="1">
            <Text weight="bold">{info.title}</Text>
            {info.detail&&<Callout.Text>{info.detail}</Callout.Text>}
          </Flex>
          <IconButton size="2" variant="ghost" color="blue" aria-label="Dismiss notification"
            onClick={event=>{event.stopPropagation();close();}}>×</IconButton>
        </Callout.Root>
      </Theme>
    </div>}
  </AdminInfo.Provider>;
}
