"use client";
import {useState,useEffect} from 'react';
import Link from 'next/link';
import Icon from '@/components/ui/Icon';
type Device={_id:string;label:string;createdAt:string;lastError?:string};
function decode(value:string){return Uint8Array.from(atob(value.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(value.length/4)*4,'=')),c=>c.charCodeAt(0));}
export default function DeviceNotifications(){
 const [key,setKey]=useState(''),[devices,setDevices]=useState<Device[]>([]),[supported,setSupported]=useState(false),[enabled,setEnabled]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[loading,setLoading]=useState(true),[problem,setProblem]=useState<{text:string;env:string}|null>(null);
 async function call(body:Record<string,unknown>){const r=await fetch('/api/notifications/devices',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});const j=await r.json();if(!r.ok||!j.success)throw Error(j.error||'Request failed');}
 async function refresh(){try{const r=await fetch('/api/notifications/devices',{cache:'no-store'}),j=await r.json();if(!r.ok||!j.success)throw Error(j.error||'Settings unavailable');setKey(j.data.publicKey||'');setProblem(j.data.problem?{text:j.data.problem,env:j.data.environment||''}:null);setDevices(j.data.devices);if('serviceWorker'in navigator&&'PushManager'in window&&'Notification'in window){const registration=await navigator.serviceWorker.getRegistration('/');const sub=await registration?.pushManager.getSubscription();if(sub){const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(sub.endpoint));const hash=Array.from(new Uint8Array(bytes)).map(x=>x.toString(16).padStart(2,'0')).join('');setEnabled(j.data.devices.some((d:Device)=>d._id===hash));}else setEnabled(false);}}catch(e){setMessage(e instanceof Error?e.message:'Settings unavailable');}finally{setLoading(false);}}
 useEffect(()=>{setSupported('serviceWorker'in navigator&&'PushManager'in window&&'Notification'in window&&window.isSecureContext);void refresh();},[]);
 async function action(name:string,id?:string){setBusy(true);setMessage('');try{
  if(name==='remove'){await call({action:name,id});setMessage('Device removed.');await refresh();return;}
  if(name==='enable'){const permission=await Notification.requestPermission();if(permission!=='granted')throw Error('Notification permission was not granted. Check browser settings.');}
  const reg=await navigator.serviceWorker.getRegistration('/');if(!reg?.active)throw Error('Reload EMS to finish installing the service worker.');
  let sub=await reg.pushManager.getSubscription();
  if(name==='enable'){if(!key)throw Error('Push is not configured.');
   // A subscription made with an older server key is refused by the push service: replace it.
   const want=decode(key);const have=sub?.options?.applicationServerKey?new Uint8Array(sub.options.applicationServerKey):null;
   if(sub&&(!have||have.length!==want.length||have.some((b,i)=>b!==want[i]))){await sub.unsubscribe().catch(()=>{});sub=null;}
   if(!sub)sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:want});await call({action:name,subscription:sub.toJSON(),label:navigator.platform||'Browser'});setMessage('Device notifications enabled. Send a test to check delivery.');}
  else if(name==='disable'){if(sub){await call({action:name,endpoint:sub.endpoint});await sub.unsubscribe();}setMessage('Device notifications disabled.');}
  else if(name==='test'){if(!sub)throw Error('Enable notifications first.');await call({action:name,endpoint:sub.endpoint});setMessage('Test accepted by the push service. Check your device notification centre.');}
  await refresh();
 }catch(e){setMessage(e instanceof Error?e.message:'Request failed');}finally{setBusy(false);}}
 const ios=typeof navigator!=='undefined'&&/iPad|iPhone|iPod/.test(navigator.userAgent);
 return <div className="page-wrapper" style={{maxWidth:860}}>
  <Link href="/settings" className="w-crumb"><Icon name="left" size={16}/>Settings</Link>
  <div className="w-hd"><div><h1>Device notifications</h1><p>Alerts on this computer or phone, even when EMS is closed.</p></div></div>
  <section className="w-card p w-form">
   <div style={{display:'flex',alignItems:'center',gap:12,flexWrap:'wrap'}}>
    <span className="w-ib" data-type={enabled?'assignment':'system'} style={{width:40,height:40}}><Icon name="bell" size={20}/></span>
    <div style={{flex:1,minWidth:200}}><b style={{fontSize:15}}>{loading?'Checking this device…':enabled?'On for this device':'Off for this device'}</b><div className="text-muted" style={{fontSize:13}}>{enabled?'You will get alerts for assignments, mentions, deadlines and messages.':'Turn on to get alerts when EMS is not open.'}</div></div>
    {!loading&&supported&&key&&<div style={{display:'flex',gap:8}}><button className={enabled?'btn':'btn btn-primary'} disabled={busy} onClick={()=>void action(enabled?'disable':'enable')}>{enabled?'Turn off':'Turn on notifications'}</button>{enabled&&<button className="btn" disabled={busy} onClick={()=>void action('test')}>Send a test</button>}</div>}
   </div>
   {!loading&&!supported&&<p className="w-hint">{ios?'On iPhone and iPad: open EMS in Safari, tap Share → Add to Home Screen, then open EMS from the Home Screen and come back here.':'This browser cannot receive push notifications. Use Chrome, Edge, Firefox or Safari.'}</p>}
   {!loading&&supported&&!key&&<div className="w-hint"><b>Push notifications are not set up on the server yet.</b><br/>{problem?.text||'Ask an administrator to add the VAPID keys.'}{problem?.env==='preview'&&' You are on a Preview deployment: in Vercel, edit each variable and tick Preview as well as Production, then redeploy.'}{problem?.env==='production'&&' After fixing it in Vercel, redeploy the latest Production deployment.'}</div>}
   {message&&<div className="w-hint" role="status">{message}</div>}
  </section>
  <section className="w-card w-sec">
   <div className="w-ch"><h2>How it works</h2></div>
   <ol className="w-steps" style={{padding:16}}>
    <li><b>Turn it on once per device</b><span className="text-muted">Press “Turn on notifications” and choose Allow when the browser asks. Do this on each computer or phone you use.</span></li>
    <li><b>EMS sends alerts for your work</b><span className="text-muted">New assignments, @mentions, tasks due today or overdue, and new messages. For privacy, the alert shows a short summary; open it to see the details.</span></li>
    <li><b>The device needs to be online</b><span className="text-muted">Alerts arrive even when EMS is closed, as long as the browser can run in the background. Everything is also kept in your Inbox.</span></li>
    <li><b>Choose what you get</b><span className="text-muted">Email and reminder options are in <Link href="/settings" style={{textDecoration:'underline'}}>Settings</Link>. To stop alerts, turn them off here or remove the device below.</span></li>
   </ol>
  </section>
  <section className="w-card w-sec">
   <div className="w-ch"><h2>Your devices</h2><span className="w-due">{devices.length}</span></div>
   {devices.length===0?<div className="w-empty">No devices yet.</div>:devices.map(d=><div key={d._id} className="w-row"><span className="w-ib"><Icon name="online" size={15}/></span><span className="t"><b>{d.label}</b><small>Added {new Date(d.createdAt).toLocaleDateString(undefined,{day:'numeric',month:'short',year:'numeric'})}{d.lastError?` · ${d.lastError}`:''}</small></span><button className="btn btn-ghost" disabled={busy} onClick={()=>void action('remove',d._id)}>Remove</button></div>)}
  </section>
 </div>;
}
