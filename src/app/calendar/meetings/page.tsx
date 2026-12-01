"use client";
import { useState } from 'react';
import Link from 'next/link';
import Icon from '@/components/ui/Icon';
import Avatar from '@/components/ui/Avatar';
import { useCachedApi } from '@/lib/useCachedApi';
import { useSession } from 'next-auth/react';
type Person={_id:string;name:string;email:string};
type Meeting={_id:string;title:string;description?:string;meetingUrl?:string;startTime:string;endTime:string;organizerId:string;googleEventPublishedAt?:string;attendeeIds:string[];invites?:Array<{userId:string;status:string}>};
type Payload={people:Person[];meetings:Meeting[]};
const blank={title:'',description:'',meetingUrl:'',startTime:'',endTime:''};
export default function MeetingsPage(){
  const {data:session}=useSession();
  const {data,loading,error,refresh}=useCachedApi<Payload>({cacheKey:'meetings-v1',initialData:{people:[],meetings:[]},ttlMs:30000,fetcher:async()=>{const r=await Promise.all([fetch('/api/users'),fetch('/api/meetings')]);const j=await Promise.all(r.map(x=>x.json()));if(j.some(x=>!x.success))throw Error('Could not load meetings');return {people:j[0].data,meetings:j[1].data};}});
  const [show,setShow]=useState(false),[form,setForm]=useState(blank),[attendees,setAttendees]=useState<string[]>([]),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[requestId,setRequestId]=useState('');
  const field=(name:keyof typeof blank,value:string)=>{setForm(p=>({...p,[name]:value}));setRequestId('');};
  const person=(id:string)=>data.people.find(p=>p._id===id)?.name||'Team member';
  async function create(e:React.FormEvent){e.preventDefault();setBusy(true);setMessage('');const id=requestId||crypto.randomUUID();setRequestId(id);try{
    const r=await fetch('/api/meetings',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...form,startTime:new Date(form.startTime).toISOString(),endTime:new Date(form.endTime).toISOString(),attendeeIds:attendees,requestId:id})});const j=await r.json();if(!r.ok||!j.success)throw Error(j.error||'Unable to create meeting');
    const sent=(j.data.invites||[]).filter((i:{status:string})=>i.status==='SENT').length;
    setMessage(`Meeting created. ${sent} of ${attendees.length} invitation emails accepted by the email provider.`);setForm(blank);setAttendees([]);setRequestId('');setShow(false);await refresh();window.dispatchEvent(new Event('dreamshift:refresh-all'));
  }catch(e){setMessage(e instanceof Error?e.message:'Unable to create meeting');}finally{setBusy(false);}}
  async function retry(id:string){setBusy(true);try{const r=await fetch('/api/meetings',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({id})});const j=await r.json();if(!r.ok||!j.success)throw Error(j.error||'Retry failed');setMessage('Invitation delivery updated.');await refresh();}catch(e){setMessage(e instanceof Error?e.message:'Retry failed');}finally{setBusy(false);}}
  async function publish(m:Meeting){if(!confirm('Publish this meeting to your connected Google work calendar and send Google Calendar invitations to the selected employees? They may already have received an EMS email.'))return;setBusy(true);try{const r=await fetch('/api/meetings/'+m._id+'/google',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({confirm:true,createMeet:!m.meetingUrl})});const j=await r.json();if(!r.ok||!j.success)throw Error(j.error||'Publication failed');setMessage(j.data.meetingUrl?'Google event published and Meet link saved.':j.data.conferenceStatus==='pending'?'Google event published. Meet creation is pending; use Refresh Google meeting shortly.':'Google event published; no new Meet link was returned.');await refresh();window.dispatchEvent(new Event('dreamshift:refresh-all'));}catch(e){setMessage(e instanceof Error?e.message:'Publication failed');}finally{setBusy(false);}}
  const now=Date.now();
  const upcoming=data.meetings.filter(m=>Date.parse(m.endTime)>=now).sort((a,b)=>a.startTime.localeCompare(b.startTime));
  const past=data.meetings.filter(m=>Date.parse(m.endTime)<now).sort((a,b)=>b.startTime.localeCompare(a.startTime)).slice(0,10);
  const when=(m:Meeting)=>{const s=new Date(m.startTime),e=new Date(m.endTime);return `${s.toLocaleDateString(undefined,{weekday:'short',day:'numeric',month:'short'})} · ${s.toLocaleTimeString([],{hour:'numeric',minute:'2-digit'})} – ${e.toLocaleTimeString([],{hour:'numeric',minute:'2-digit'})}`;};
  const row=(m:Meeting)=>{const mineM=m.organizerId===session?.user?.id;const sent=m.invites?.filter(i=>i.status==='SENT').length||0;const failed=m.invites?.filter(i=>i.status==='FAILED'||i.status==='PENDING').length||0;return(
    <article id={m._id} key={m._id} className="w-row w-meet">
      <span className="w-meet-date"><b>{new Date(m.startTime).getDate()}</b><small>{new Date(m.startTime).toLocaleDateString(undefined,{month:'short'})}</small></span>
      <span className="t"><b>{m.title}</b><small>{when(m)} · {mineM?'You organise':`Organiser: ${person(m.organizerId)}`} · {m.attendeeIds.length} invited{m.invites?` · ${sent}/${m.invites.length} emails sent`:''}</small>{m.description&&<small className="w-meet-agenda">{m.description}</small>}
        {(mineM||failed>0)&&<span className="w-meet-act">{mineM&&<button type="button" className="btn btn-ghost" disabled={busy} onClick={()=>void publish(m)}>{m.googleEventPublishedAt?'Update in Google Calendar':'Add to Google Calendar & invite'}</button>}{failed>0&&<button type="button" className="btn btn-ghost" disabled={busy} onClick={()=>void retry(m._id)}>Resend {failed} invitation{failed===1?'':'s'}</button>}</span>}
      </span>
      <a className="btn" href={`/api/meetings/${m._id}/ics`} download><Icon name="calendar" size={15}/>Add to calendar</a>
      {m.meetingUrl&&<a className="btn btn-primary" href={m.meetingUrl} target="_blank" rel="noreferrer"><Icon name="video" size={15}/>Join</a>}
    </article>);};
  return <div className="page-wrapper">
    <Link href="/calendar" className="w-crumb"><Icon name="left" size={16}/>Calendar</Link>
    <div className="w-hd"><div><h1>Meetings</h1><p>Schedule a meeting, invite the team by email, and add it to Google Calendar with a Meet link.</p></div><div className="act"><button type="button" className="btn btn-primary" onClick={()=>setShow(v=>!v)}><Icon name={show?'close':'plus'} size={16}/>{show?'Close':'New meeting'}</button></div></div>
    {show&&<form className="w-card p w-form w-sec" style={{marginTop:0,marginBottom:16}} onSubmit={create}>
      <h2>New meeting</h2>
      <label className="f" htmlFor="mt-title">Title</label><input id="mt-title" className="input" required maxLength={200} value={form.title} onChange={e=>field('title',e.target.value)} placeholder="e.g. Weekly team sync"/>
      <label className="f" htmlFor="mt-agenda">Agenda <span className="text-muted">(optional)</span></label><textarea id="mt-agenda" className="input" rows={3} value={form.description} onChange={e=>field('description',e.target.value)}/>
      <div className="w-form3" style={{gridTemplateColumns:'1fr 1fr 1.3fr'}}>
        <div><label className="f" htmlFor="mt-start">Starts</label><input id="mt-start" className="input" type="datetime-local" required value={form.startTime} onChange={e=>field('startTime',e.target.value)}/></div>
        <div><label className="f" htmlFor="mt-end">Ends</label><input id="mt-end" className="input" type="datetime-local" required value={form.endTime} onChange={e=>field('endTime',e.target.value)}/></div>
        <div><label className="f" htmlFor="mt-url">Meeting link <span className="text-muted">(optional)</span></label><input id="mt-url" className="input" type="url" placeholder="https://meet.google.com/…" value={form.meetingUrl} onChange={e=>field('meetingUrl',e.target.value)}/></div>
      </div>
      <span className="f">Invite <span className="text-muted">({attendees.length}/20)</span></span>
      <div className="w-people">{data.people.filter(p=>p._id!==session?.user?.id).map(p=><label key={p._id} className={attendees.includes(p._id)?'on':''}><input type="checkbox" checked={attendees.includes(p._id)} disabled={!attendees.includes(p._id)&&attendees.length>=20} onChange={()=>setAttendees(a=>a.includes(p._id)?a.filter(x=>x!==p._id):[...a,p._id])}/><Avatar name={p.name} seed={p.email}/><span>{p.name}</span></label>)}</div>
      <p className="w-hint">Each person gets an email with the details, a link to EMS and a calendar file. Add a Google Meet link above, or publish to Google Calendar after creating it.</p>
      <div className="ftr" style={{marginTop:14}}><button type="button" className="btn" onClick={()=>setShow(false)}>Cancel</button><button className="btn btn-primary" disabled={busy||!attendees.length}>{busy?'Sending…':'Create and invite'}</button></div>
    </form>}
    {message&&<div className="w-hint" role="status" style={{marginBottom:16}}>{message}</div>}{error&&<div className="w-err" role="alert">{error}</div>}
    <section className="w-card"><div className="w-ch"><h2>Upcoming</h2><span className="w-due">{upcoming.length}</span></div>{loading?<div className="w-empty"><span className="ds-shiny">Loading…</span></div>:upcoming.length?upcoming.map(row):<div className="w-empty"><b>No upcoming meetings</b>Use “New meeting” to schedule one.</div>}</section>
    {past.length>0&&<section className="w-card w-sec"><div className="w-ch"><h2>Recent</h2></div>{past.map(row)}</section>}
  </div>;
}
