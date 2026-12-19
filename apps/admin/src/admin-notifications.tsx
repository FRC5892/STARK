import { Alert, AlertTitle, Fade, useMediaQuery } from '@mui/material';
import { Notification, useCloseNotification, useNotify } from 'react-admin';

const infoAccent='#174f82';
const toastMotionMs=220;

function InfoToast({title,detail}:{title:string;detail?:string}){
  const close=useCloseNotification();
  return <Alert severity="info" role="status" onClose={close} closeText="Dismiss notification"
    sx={{
      width:'min(100%, 32rem)', boxSizing:'border-box',
      fontFamily:'var(--stark-font)', color:'#000', background:'#fff',
      border:0, borderRadius:'var(--stark-panel-radius)',
      boxShadow:'0 3px 8px rgba(0, 0, 0, .78), 0 10px 28px 8px rgba(0, 0, 0, .62)',
      '@keyframes stark-toast-slide-in':{
        from:{transform:'translateY(12px)'},
        to:{transform:'translateY(0)'},
      },
      '@media (prefers-reduced-motion: no-preference)':{
        animation:`${toastMotionMs}ms ease-out stark-toast-slide-in`,
      },
      '& .MuiAlert-icon':{color:infoAccent,opacity:1},
      '& .MuiAlert-message':{minWidth:0,overflowWrap:'anywhere'},
    }}>
    <AlertTitle sx={{color:infoAccent,fontWeight:700,marginBottom:detail?'var(--stark-space-1)':0}}>{title}</AlertTitle>
    {detail}
  </Alert>;
}

export function useAdminInfo(){
  const notify=useNotify();
  return (title:string,detail?:string)=>notify(<InfoToast title={title} detail={detail}/>,{type:'info'});
}

export function AdminNotifications(){
  const reduceMotion=useMediaQuery('(prefers-reduced-motion: reduce)');
  return <Notification autoHideDuration={8000} slots={{transition:Fade}} transitionDuration={reduceMotion?0:toastMotionMs} sx={{
    bottom:'calc(var(--stark-space-4) + env(safe-area-inset-bottom, 0px))',
    left:'var(--stark-space-4)', right:'var(--stark-space-4)', transform:'none',
    justifyContent:'center', pointerEvents:'none',
    '& > div':{maxWidth:'100%',pointerEvents:'auto'},
  }}/>;
}
