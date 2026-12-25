import React,{useEffect,useState} from 'react';
import {ShieldCheck,UserPlus,RefreshCw} from 'lucide-react';
export function StaffAccess({api,onUnauthorized}){
  const [members,setMembers]=useState([]),[email,setEmail]=useState(''),[working,setWorking]=useState(false),
    [loading,setLoading]=useState(true),[notice,setNotice]=useState(''),[error,setError]=useState('');
  async function load(){
    setLoading(true);setError('');
    try{setMembers((await api('staff')).members);}catch(e){setError(e.message);if(e.status===401)onUnauthorized();}
    finally{setLoading(false);}
  }
  useEffect(()=>{load();},[]);
  async function change(address,active){
    setWorking(true);setNotice('');setError('');
    try{
      const {member}=await api('staff',{email:address,active});
      setMembers(previous=>previous.some(m=>m.id===member.id)
        ? previous.map(m=>m.id===member.id?member:m):[...previous,member]);
      if(active)setEmail('');
      setNotice(active?'Administrator access enabled. They can now sign in with Google.':'Administrator access revoked. Existing sessions are invalid.');
    }catch(e){setError(e.message);if(e.status===401)onUnauthorized();}
    finally{setWorking(false);}
  }
  return <>
    <div className="page-heading">
      <div><span className="kicker light">Super administrator</span><h1>Admin access</h1>
        <p>Grant and revoke organizer access without sharing access codes.</p></div>
    </div>
    <section className="paper section staff-access">
      <div className="section-header"><div><h2>Add an administrator</h2><p>Only the exact verified Google email will be admitted. This does not add a competition entrant.</p></div></div>
      <form className="staff-form" onSubmit={e=>{e.preventDefault();if(email.trim()&&!working)change(email.trim(),true);}}>
        <label>Google email address<input type="email" value={email} onChange={e=>setEmail(e.target.value)} required maxLength={254} placeholder="organizer@example.com" autoComplete="off"/></label>
        <button className="primary" disabled={working}><UserPlus size={17}/> Grant access</button>
      </form>
      {notice&&<p role="status" className="fine">{notice}</p>}
      {error&&<p role="alert" className="error">{error}</p>}
      <div className="section-header staff-list-heading"><div><h2>Authorized staff</h2><p>Access is checked on every protected request.</p></div>
        <button className="icon-button" title="Refresh staff" aria-label="Refresh staff" onClick={load} disabled={loading||working}><RefreshCw size={18}/></button>
      </div>
      {loading?<p>Loading staff…</p>:<div className="staff-list">
        {members.map(m=><div className="staff-member" key={m.id}>
          <div className="staff-identity"><strong>{m.email}</strong><small>{m.role==='superadmin'?'Super administrator':'Administrator'} · {m.bound?'Google account linked':'Awaiting first sign-in'}</small></div>
          <span className={'staff-status '+(m.active?'granted':'')}>{m.active?'Active':'Revoked'}</span>
          {m.role==='superadmin'?<span className="staff-owner"><ShieldCheck size={16}/> Owner</span>:
            <button type="button" className="staff-action" disabled={working} onClick={()=>{
              if(window.confirm((m.active?'Revoke':'Restore')+' access for '+m.email+'?'))change(m.email,!m.active);
            }}>{m.active?'Revoke':'Restore'}</button>}
        </div>)}
      </div>}
    </section>
  </>;
}
