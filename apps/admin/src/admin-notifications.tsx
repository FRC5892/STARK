import * as Toast from '@radix-ui/react-toast';
import { Box, Card, Flex, IconButton, Text, Theme } from '@radix-ui/themes';
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';

import { adminAccessClearedEvent, currentAdminAccess } from './admin-access.js';

type Info={id:number;title:string;detail?:string};
const AdminInfo=createContext<((title:string,detail?:string)=>void)|null>(null);

export function useAdminInfo(){
  const show=useContext(AdminInfo);
  if(!show)throw new Error('Missing Admin notifications provider');
  const access=currentAdminAccess();
  return (title:string,detail?:string)=>{if(access===currentAdminAccess())show(title,detail);};
}

export function AdminNotifications({children}:{children:ReactNode}){
  const [info,setInfo]=useState<Info|null>(null);
  useEffect(()=>{
    const clear=()=>setInfo(null);
    window.addEventListener(adminAccessClearedEvent,clear);
    return()=>window.removeEventListener(adminAccessClearedEvent,clear);
  },[]);
  const sequence=useRef(0);
  const titleId=useId();
  const show=useCallback((title:string,detail?:string)=>setInfo({id:++sequence.current,title,detail}),[]);
  const dismiss=(id:number)=>setInfo(current=>current?.id===id?null:current);
  return <AdminInfo.Provider value={show}>
    <Toast.Provider duration={8000} swipeDirection="down">
      {children}
      {info&&<Toast.Root key={info.id} className="admin-notification" open type="background"
        onOpenChange={open=>{if(!open)dismiss(info.id);}} onClick={()=>dismiss(info.id)}>
        <Card role="group" aria-labelledby={titleId} size="2" variant="classic">
          <Flex align="start" gap="3">
            <Text size="3" color="blue" highContrast aria-hidden="true">ⓘ</Text>
            <Flex direction="column" gap="1" flexGrow="1" minWidth="0">
              <Toast.Title asChild><Text id={titleId} size="3" weight="bold" color="blue" highContrast>{info.title}</Text></Toast.Title>
              {info.detail&&<Toast.Description asChild><Text size="2">{info.detail}</Text></Toast.Description>}
            </Flex>
            <Box flexShrink="0">
              <Toast.Close asChild>
                <IconButton size="2" variant="ghost" color="gray" aria-label="Dismiss notification"
                  onClick={event=>event.stopPropagation()}>×</IconButton>
              </Toast.Close>
            </Box>
          </Flex>
        </Card>
      </Toast.Root>}
      <div className="admin-notification-slot" data-stark-radix>
        <Theme asChild appearance="light" accentColor="blue" panelBackground="solid" hasBackground={false}>
          <Box minHeight="0"><Toast.Viewport className="admin-notification-list" /></Box>
        </Theme>
      </div>
    </Toast.Provider>
  </AdminInfo.Provider>;
}
