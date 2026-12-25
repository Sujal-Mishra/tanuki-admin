import {createHash,createHmac,timingSafeEqual,randomBytes,randomUUID} from 'node:crypto';
import {isIP} from 'node:net';
import * as oidc from 'openid-client';

const issuer='https://accounts.google.com';
const flowCookie='__Host-tanuki-admin-oauth-flow';
const sessionCookie='__Host-tanuki-admin-google';
const callback='/api/auth/google/callback';
const start='/api/auth/google/start';
const failure='/?auth=google-failed';
const denied='/?auth=not-authorized';
const cookieOptions={httpOnly:true,secure:true,sameSite:'lax',path:'/'};
const flowTTL=600000,sessionTTL=8*3600000;
const hex=/^[a-f0-9]{64}$/;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const gen=/^[1-9][0-9]{0,18}$/;
const opaque=/^[A-Za-z0-9_-]{32,128}$/;
const equal=(a,b)=>typeof a==='string'&&typeof b==='string'&&
  timingSafeEqual(createHash('sha256').update(a).digest(),createHash('sha256').update(b).digest());
const validEmail=email=>typeof email==='string'&&email.length<=254&&/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email);
const random=()=>randomBytes(32).toString('base64url');
const readCookie=(req,name)=>{
  const matches=(req.headers.cookie??'').split(';').map(s=>s.trim()).filter(s=>s.startsWith(name+'='));
  return matches.length===1?matches[0].slice(name.length+1):'';
};

// Vercel sets its own x-vercel-forwarded-for value. Only use it when the
// app was built for the Vercel adapter; never trust arbitrary forwarded
// headers from the local preview or direct HTTP tests.
export function adminClientNetwork(req,vercel=false){
  const raw=vercel?req.get('x-vercel-forwarded-for'):req.socket?.remoteAddress;
  if(typeof raw!=='string'||raw!==raw.trim()||raw.length>80||!isIP(raw))return null;
  if(isIP(raw)===4)return 'v4:'+raw;
  // Group IPv6 privacy-address rotations within a normal /64 network.
  const canonical=new URL('http://['+raw+']/').hostname.slice(1,-1);
  const halves=canonical.split('::');
  const left=halves[0].split(':').filter(Boolean);
  const right=halves.length===2?halves[1].split(':').filter(Boolean):[];
  const parts=halves.length===2?[...left,...Array(8-left.length-right.length).fill('0'),...right]:left;
  if(parts.length!==8)return null;
  const nums=parts.map(x=>Number.parseInt(x,16));
  if(nums.some(x=>!Number.isInteger(x)||x<0||x>65535))return null;
  if(nums.slice(0,5).every(x=>x===0)&&nums[5]===65535)
    return 'v4:'+[(nums[6]>>8)&255,nums[6]&255,(nums[7]>>8)&255,nums[7]&255].join('.');
  return 'v6:'+nums.slice(0,4).map(x=>x.toString(16)).join(':')+'::/64';
}

export function adminGoogleSettings(env){
  const {ADMIN_GOOGLE_CLIENT_ID:clientId,ADMIN_GOOGLE_CLIENT_SECRET:clientSecret,ADMIN_PUBLIC_ORIGIN:origin}=env;
  if(!/^https:\/\/[a-z0-9.-]+$/.test(origin??''))throw Error('Configure exact HTTPS administrator origin.');
  const parsed=new URL(origin);
  if(parsed.origin!==origin||parsed.hostname==='localhost')throw Error('Configure exact HTTPS administrator origin.');
  if(env.ADMIN_AUTH_BROKER==='1'){
    if(origin!=='https://ctf-admin.sujikadosa.cv')throw Error('Invalid first-party administrator broker origin.');
    return {origin,clientId:'csi-broker-v1',broker:true};
  }
  if(!/^[A-Za-z0-9-]+\.apps\.googleusercontent\.com$/.test(clientId??'')||
     typeof clientSecret!=='string'||clientSecret.length<16)throw Error('Configure administrator Google authentication.');
  return {clientId,clientSecret,origin};
}

export function verifiedGoogleIdentity(claims,clientId,nonce){
  if(claims?.iss!==issuer||
    (claims.aud!==clientId&&!(Array.isArray(claims.aud)&&claims.aud.length===1&&claims.aud[0]===clientId))||
    (claims.azp!==undefined&&claims.azp!==clientId)||!Number.isSafeInteger(claims.exp)||claims.exp*1000<=Date.now()||
    !equal(claims.nonce,nonce)||typeof claims.sub!=='string'||! /^[!-~]{1,255}$/.test(claims.sub)||
    claims.email_verified!==true||!validEmail(claims.email)) return null;
  return {email:claims.email.toLowerCase(), digest:createHash('sha256').update(claims.sub,'utf8').digest('hex')};
}

export function createAdminGoogle(settings,secret,staff,{fetcher}={}){
  const {clientId,clientSecret,origin,broker,requireHardening=false,vercel=false}=settings;
  const persistent=['openAdminSession','currentAdminSession','revokeAdminSession'].every(k=>typeof staff[k]==='function');
  if(requireHardening&&(!persistent||(broker&&typeof staff.startAdminFlow!=='function')||(!broker&&typeof staff.consumeAdminStart!=='function')))throw Error('Persistent administrator security store unavailable');
  // Only non-hosted synthetic mock stores may use in-memory session state. Real
  // Postgres stores always implement persistent sessions; errors fail closed.
  const localSessions=new Map();
  const host=new URL(origin).host;
  let pending;
  function config(){
    return pending??=oidc.discovery(new URL(issuer),clientId,
      {client_secret:clientSecret,id_token_signed_response_alg:'RS256'},oidc.ClientSecretPost(clientSecret),
      fetcher?{[oidc.customFetch]:fetcher}:undefined)
      .then(c=>{oidc.enableNonRepudiationChecks(c);return c;})
      .catch(e=>{pending=undefined;throw e;});
  }
  const sign=(purpose,body)=>createHmac('sha256',secret)
    .update(JSON.stringify(['tanuki-admin-google-v1',origin,clientId,purpose,body])).digest('hex');
  function pack(purpose,value){
    const body=Buffer.from(JSON.stringify(value)).toString('base64url');
    return body+'.'+sign(purpose,body);
  }
  function unpack(req,purpose,name){
    if(req.get('host')!==host)return null;
    const raw=readCookie(req,name);
    if(raw.length>1400)return null;
    const [body,sig,...rest]=raw.split('.');
    if(rest.length||!hex.test(sig??'')||!equal(sig,sign(purpose,body)))return null;
    try{return JSON.parse(Buffer.from(body,'base64url').toString('utf8'));}catch{return null;}
  }
  function clearSession(res){
    res.clearCookie(sessionCookie,cookieOptions);
  }
  function sessionValue(req){
    const value=unpack(req,'session',sessionCookie);
    if(!value||!hex.test(value.digest??'')||!uuid.test(value.id??'')||!gen.test(value.generation??'')||
      !opaque.test(value.rotation??'')||!Number.isSafeInteger(value.created)||Date.now()-value.created<0||
      Date.now()-value.created>=sessionTTL)return null;
    return value;
  }
  const nonceDigest=value=>createHash('sha256').update(value,'utf8').digest('hex');
  async function session(req){
    const value=sessionValue(req);
    if(!value)return null;
    const key=nonceDigest(value.rotation);
    let member;
    if(persistent)member=await staff.currentAdminSession(key,value.id,value.digest,value.generation);
    else {
      const stored=localSessions.get(key);
      if(!stored||stored.id!==value.id||stored.digest!==value.digest||stored.generation!==value.generation||
        Date.now()-stored.lastSeen>=30*60000||Date.now()-stored.created>=sessionTTL)return null;
      stored.lastSeen=Date.now();member=await staff.current(value.digest);
    }
    if(!member||member.id!==value.id||String(member.generation)!==value.generation)return null;
    return {...member,digest:value.digest,generation:value.generation,
      name:member.role==='superadmin'?'Super administrator':'Administrator'};
  }
  async function issueSession(req,res,member,subject){
    const previous=sessionValue(req);
    const value={digest:subject,id:member.id,generation:String(member.generation),created:Date.now(),rotation:random()};
    const key=nonceDigest(value.rotation),oldKey=previous?nonceDigest(previous.rotation):null;
    if(persistent){
      if(!await staff.openAdminSession(key,value.id,subject,value.generation,oldKey))
        throw Error('Session unavailable');
    }else{
      for(const [id,s] of localSessions)if(Date.now()-s.created>=sessionTTL) localSessions.delete(id);
      localSessions.set(key,{...value,lastSeen:value.created});
      if(oldKey)localSessions.delete(oldKey);
    }
    // Leave existing valid cookie untouched until durable grant succeeds.
    res.clearCookie(flowCookie,cookieOptions);
    res.cookie(sessionCookie,pack('session',value),{...cookieOptions,maxAge:sessionTTL});
  }
  async function logout(req,res){
    const value=sessionValue(req);
    if(value){
      const key=nonceDigest(value.rotation);
      if(persistent){if(!await staff.revokeAdminSession(key))throw Error('Session revocation unavailable');}
      else localSessions.delete(key);
    }
    clearSession(res);
  }
  function mount(app){
    app.get(start,async(req,res)=>{
      res.set('Cache-Control','private, no-store');
      if(req.get('host')!==host)return res.sendStatus(400);
      if(req.method!=='GET')return res.sendStatus(405);
      const site=req.get('sec-fetch-site');
      if(site&&!['same-origin','none'].includes(site))return res.sendStatus(403);
      const network=adminClientNetwork(req,vercel);
      if(!network)return res.status(503).send('Administrator sign-in temporarily unavailable.');
      const client=sign('client-admission',network);
      const limited=()=>res.set('Retry-After','60').status(429).type('text').send('Too many administrator sign-in attempts. Try again shortly.');
      try{
        if(broker){
          const attempt={flowId:randomUUID(),verifier:random(),created:Date.now()};
          const digest=createHash('sha256').update(attempt.verifier,'utf8').digest('hex');
          const old=unpack(req,'flow',flowCookie);
          const previous=old&&uuid.test(old.flowId??'')&&opaque.test(old.verifier??'')?old:null;
          if(!await staff.startAdminFlow(attempt.flowId,digest,client,previous?.flowId??null,previous?nonceDigest(previous.verifier):null))
            return limited();
          res.cookie(flowCookie,pack('flow',attempt),{...cookieOptions,maxAge:flowTTL});
          return res.redirect(303,'https://ctf.csivit.com/api/auth/google/start?admin-flow='+attempt.flowId);
        }
        if(typeof staff.consumeAdminStart==='function'&&!await staff.consumeAdminStart(client))return limited();
        const attempt={state:oidc.randomState(),nonce:oidc.randomNonce(),verifier:oidc.randomPKCECodeVerifier(),created:Date.now()};
        const url=oidc.buildAuthorizationUrl(await config(),{redirect_uri:origin+callback,scope:'openid email',
          state:attempt.state,nonce:attempt.nonce,code_challenge:await oidc.calculatePKCECodeChallenge(attempt.verifier),
          code_challenge_method:'S256',prompt:'select_account'});
        res.cookie(flowCookie,pack('flow',attempt),{...cookieOptions,maxAge:flowTTL});
        return res.redirect(303,url.href);
      }catch{
        return res.redirect(303,failure);
      }
    });
    app.get(callback,async(req,res)=>{
      res.set('Cache-Control','private, no-store');
      if(req.get('host')!==host)return res.sendStatus(400);
      if(req.method!=='GET')return res.sendStatus(405);
      const attempt=unpack(req,'flow',flowCookie);
      if(broker){
        const rejectBroker=(reason)=>{console.warn('Admin Google handoff rejected:',reason);return res.redirect(303,failure);};
        if(!attempt||!uuid.test(attempt.flowId??'')||!opaque.test(attempt.verifier??'')||
          !Number.isSafeInteger(attempt.created)||Date.now()-attempt.created<0||Date.now()-attempt.created>=flowTTL)return rejectBroker('attempt');
        try{
          // The server adapter normalizes req.url after Vercel rewrites. Express
          // originalUrl can retain the internal /api/admin route and extra
          // routing metadata on the hosted runtime. Read only the normalized URL.
          const original=new URL(req.url,origin), params=original.searchParams;
          if(original.origin!==origin||original.pathname!==callback||original.search.length>1024)return rejectBroker('callback-path');
          if(params.getAll('flow').length!==1||params.getAll('ticket').length!==1)return rejectBroker('callback-parameters');
          if(!equal(params.get('flow'),attempt.flowId)||!/^[A-Za-z0-9_-]{43}$/.test(params.get('ticket')??''))return rejectBroker('callback-binding');
          // Unknown query metadata is inert: no redirect or authorization data
          // is read from it. Duplicate security parameters were rejected above.
          const digest=createHash('sha256').update(attempt.verifier,'utf8').digest('hex');
          const member=await staff.consumeAdminFlow(attempt.flowId,digest,params.get('ticket'));
          if(!member||!hex.test(member.subject_digest??'')||!uuid.test(member.id??'')||!gen.test(String(member.generation))||!['admin','superadmin'].includes(member.role))return res.redirect(303,denied);
          await issueSession(req,res,member,member.subject_digest);
          return res.redirect(303,'/');
        }catch(error){return rejectBroker('exchange-'+(/^[A-Z0-9]{5}$/.test(error?.code??'')?error.code:'failed'));}
      }
      if(!attempt||!opaque.test(attempt.state??'')||!opaque.test(attempt.nonce??'')||
        !opaque.test(attempt.verifier??'')||!Number.isSafeInteger(attempt.created)||
        Date.now()-attempt.created<0||Date.now()-attempt.created>=flowTTL)return res.redirect(303,failure);
      try{
        const original=new URL(req.originalUrl,origin);
        if(original.origin!==origin||original.pathname!==callback||original.search.length>4096||
          original.searchParams.has('error')||original.searchParams.getAll('code').length!==1||
          original.searchParams.getAll('state').length!==1||!original.searchParams.get('code')||
          !equal(original.searchParams.get('state'),attempt.state))return res.redirect(303,failure);
        const response=await oidc.authorizationCodeGrant(await config(),original,{pkceCodeVerifier:attempt.verifier,
          expectedState:attempt.state,expectedNonce:attempt.nonce,idTokenExpected:true});
        const identity=verifiedGoogleIdentity(response.claims(),clientId,attempt.nonce);
        if(!identity)return res.redirect(303,failure);
        const member=await staff.login(identity.email,identity.digest);
        if(!member)return res.redirect(303,denied);
        await issueSession(req,res,member,identity.digest);
        return res.redirect(303,'/');
      }catch{
        // No provider claims, authorization codes, email, or token in logs.
        return res.redirect(303,failure);
      }
    });
  }
  return {session,mount,clearSession,logout};
}
