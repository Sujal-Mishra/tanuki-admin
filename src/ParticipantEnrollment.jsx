import React,{useEffect,useState,useRef} from 'react';
import {UserPlus,RefreshCw} from 'lucide-react';
const labels={ready:'Ready',activated:'Assigned',pending:'Queued',leased:'Preparing',failed:'Failed',missing:'Not queued'};
export function ParticipantEnrollment({api,onUnauthorized}){
  const [email,setEmail]=useState(''),[result,setResult]=useState(null),[address,setAddress]=useState(''),
    [working,setWorking]=useState(false),[error,setError]=useState('');
  const busy=useRef(false),mounted=useRef(true);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  async function request(value,action,quiet=false){
    if(busy.current)return;
    busy.current=true;if(!quiet){setWorking(true);setError('');}
    try{
      const status=await api('enrollment',{email:value,action});
      if(mounted.current){setResult(status);setAddress(value);setError('');}
    }catch(e){if(mounted.current){setError(e.message);if(e.status===401)onUnauthorized();}}
    finally{busy.current=false;if(mounted.current&&!quiet)setWorking(false);}
  }
  const pending=result?.active&&result.cases.some(c=>['pending','leased'].includes(c.state));
  useEffect(()=>{
    if(!pending||!address)return;
    const interval=setInterval(()=>request(address,'status',true),5000);
    return()=>clearInterval(interval);
  },[pending,address]);
  return <>
    <div className="page-heading"><div><span className="kicker light">Super administrator · Round 2</span>
      <h1>Participant enrollment</h1><p>Grant competitive access and prepare personalized cases in the background.</p></div></div>
    <section className="paper section staff-access">
      <div className="section-header"><div><h2>Add a participant</h2><p>Use the exact VIT student Google email. Existing assignments and progress are never replaced.</p></div></div>
      <form className="staff-form" onSubmit={e=>{e.preventDefault();request(email.trim().toLowerCase(),'enroll');}}>
        <label>VIT student email address<input type="email" required maxLength={254} value={email}
          onChange={e=>setEmail(e.target.value)} placeholder="student@vitstudent.ac.in" autoComplete="off"/></label>
        <button className="primary" disabled={working}><UserPlus size={17}/> {working?'Please wait…':'Enroll & prepare'}</button>
        <button type="button" className="staff-action" disabled={working||!email.trim()} onClick={()=>request(email.trim().toLowerCase(),'status')}>Check status</button>
      </form>
      {error&&<p role="alert" className="error">{error}</p>}
      {result&&<div className="section-header staff-list-heading"><div aria-live="polite">
        <h2 style={{overflowWrap:'anywhere'}}>{address}</h2>
        <p>{!result.enrolled?'Not enrolled.':!result.active?'Access inactive. No changes made.':result.ready?'Ready for competition.':result.cases.some(c=>c.state==='failed')?'Enrolled. Preparation needs attention.':result.bound?'Google account linked. Preparation in progress.':'Enrolled. Preparation in progress.'}</p>
      </div><button className="icon-button" aria-label="Refresh enrollment" disabled={working} onClick={()=>request(address,'status')}><RefreshCw size={18}/></button></div>}
      {result?.enrolled&&<div className="staff-list">
        {result.cases.map(c=><div className="staff-member" key={c.id}><div className="staff-identity"><strong>Case {String(c.id).padStart(2,'0')}</strong><small>Personalized challenge</small></div>
        <span className={'staff-status '+(['ready','activated'].includes(c.state)?'granted':'')}>{labels[c.state]??'Unknown'}</span></div>)}
        {result.cases.some(c=>c.state==='failed')&&<p role="alert" className="error">A preparation job failed. Existing evidence is preserved; contact the organizer to investigate.</p>}
        {result.wakeAccepted===false&&<p className="fine">Jobs are saved. The recovery worker will retry the wake; you can also enroll this same email again without creating duplicate assignments.</p>}
        <p className="fine">Cases 01–05 use shared evidence. Cases 06–10 are prepared privately. No flags or seeds are displayed. The participant signs in with Google and follows the same progression and deadline as everyone else.</p>
      </div>}
    </section>
  </>;
}
