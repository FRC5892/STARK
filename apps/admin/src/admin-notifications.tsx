import { Alert, AlertTitle, useMediaQuery } from '@mui/material';
import { Notification, useCloseNotification, useNotify } from 'react-admin';

function InfoToast({title,detail}:{title:string;detail?:string}){
  const close=useCloseNotification();
  return <Alert severity="info" variant="outlined" role="status" onClose={close} closeText="Dismiss notification"
    sx={{
      width:'min(100%, 32rem)', boxSizing:'border-box',
      fontFamily:'var(--stark-font)', color:'var(--stark-fg)', background:'var(--stark-surface)',
      borderColor:'var(--stark-link)', borderInlineStartWidth:4, borderRadius:'var(--stark-panel-radius)',
      boxShadow:'0 8px 24px rgba(0, 0, 0, .3)',
      '& .MuiAlert-icon':{color:'var(--stark-link)'},
      '& .MuiAlert-message':{minWidth:0,overflowWrap:'anywhere'},
    }}>
    <AlertTitle sx={{fontWeight:700,marginBottom:detail?'var(--stark-space-1)':0}}>{title}</AlertTitle>
    {detail}
  </Alert>;
}

export function useAdminInfo(){
  const notify=useNotify();
  return (title:string,detail?:string)=>notify(<InfoToast title={title} detail={detail}/>,{type:'info'});
}

export function AdminNotifications(){
  const reduceMotion=useMediaQuery('(prefers-reduced-motion: reduce)');
  return <Notification autoHideDuration={8000} transitionDuration={reduceMotion?0:220} sx={{
    bottom:'calc(var(--stark-space-4) + env(safe-area-inset-bottom, 0px))',
    left:'var(--stark-space-4)', right:'var(--stark-space-4)', transform:'none',
    justifyContent:'center', pointerEvents:'none',
    '& > div':{maxWidth:'100%',pointerEvents:'auto'},
  }}/>;
}
