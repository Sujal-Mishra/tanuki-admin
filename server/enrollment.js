import {createHmac,randomBytes} from 'node:crypto';
const SCOPE='csi-round2-stage2:event-google';
export function normalizeParticipantEmail(value){
  if(typeof value!=='string')return null;
  const email=value.trim().toLowerCase();
  return /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@vitstudent\.ac\.in$/.test(email)
    &&email.length<=254&&!email.startsWith('.')&&!email.includes('..')&&!email.includes('.@')?email:null;
}
export function createEnrollmentStore(pool,{lookupKey,kickWorker}){
  if(typeof lookupKey!=='string'||!/^[a-f0-9]{64}$/i.test(lookupKey)||new Set(lookupKey.toLowerCase()).size<8)
    throw Error('Invalid enrollment lookup key');
  const key=Buffer.from(lookupKey,'hex');
  const hmac=value=>createHmac('sha256',key).update(JSON.stringify(value)).digest();
  const check=hmac(['tanuki-round2-key-verification',SCOPE]);
  return {async ready(){
    const {rows}=await pool.query("SELECT has_function_privilege(current_user,'tanuki_staff.participant_enrollment(text,bigint,text,bytea,bytea,text,bytea[],boolean)','EXECUTE') AS ready");
    return rows[0]?.ready===true;
  },async check(actor,email,enroll){
    const lookup=hmac(['tanuki-round2-roster-v1',SCOPE,email]);
    const seeds=enroll?Array.from({length:5},()=>randomBytes(32)):null;
    const {rows}=await pool.query('SELECT * FROM tanuki_staff.participant_enrollment($1,$2,$3,$4,$5,$6,$7,$8)',
      [actor.digest,actor.generation,SCOPE,check,lookup,email,seeds,enroll]);
    const first=rows[0];
    if(!first?.enrolled)return {enrolled:false,active:false,bound:false,created:false,cases:[],ready:false};
    const cases=rows.map(row=>({id:row.case_id,state:row.state}));
    const ready=first.active&&cases.length===5&&cases.every(c=>['ready','activated'].includes(c.state));
    let wakeAccepted=null;
    // Durable jobs already committed; a failed wake never undoes enrollment.
    if(enroll&&first.active&&cases.some(c=>['pending','leased'].includes(c.state))){
      try{wakeAccepted=await kickWorker();}catch{wakeAccepted=false;}
    }
    return {enrolled:true,active:first.active,bound:first.bound,created:first.created,cases,ready,wakeAccepted};
  }};
}
export function enrollmentFromEnv(pool,env){
  if(!env.ADMIN_ROUND2_LOOKUP_KEY)return undefined;
  const uri=new URL(env.ADMIN_ROUND2_WORKER_URL),token=env.ADMIN_ROUND2_WORKER_TOKEN;
  if(uri.protocol!=='https:'||uri.username||uri.password||uri.search||uri.hash||uri.pathname!=='/kick'||
    typeof token!=='string'||token.length<43)throw Error('Invalid enrollment worker configuration');
  return createEnrollmentStore(pool,{lookupKey:env.ADMIN_ROUND2_LOOKUP_KEY,
    kickWorker:async()=> (await fetch(uri,{method:'POST',headers:{Authorization:'Bearer '+token},
      redirect:'error',signal:AbortSignal.timeout(7000)})).status===202});
}
