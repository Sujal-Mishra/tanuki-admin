import {createHash,createHmac,timingSafeEqual,randomBytes,randomUUID} from 'node:crypto';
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
  const {clientId,clientSecret,origin,broker}=settings;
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
  async function session(req){
    const value=unpack(req,'session',sessionCookie);
    if(!value||!hex.test(value.digest??'')||!uuid.test(value.id??'')||!gen.test(value.generation??'')||
      !opaque.test(value.rotation??'')||!Number.isSafeInteger(value.created)||Date.now()-value.created<0||
      Date.now()-value.created>=sessionTTL)return null;
    const member=await staff.current(value.digest);
    if(!member||member.id!==value.id||String(member.generation)!==value.generation)return null;
    return {...member,digest:value.digest,generation:value.generation,
      name:member.role==='superadmin'?'Super administrator':'Administrator'};
  }
  function mount(app){
    app.get(start,async(req,res)=>{
      res.set('Cache-Control','private, no-store');
      if(req.get('host')!==host)return res.sendStatus(400);
      try{
        if(broker){
          const attempt={flowId:randomUUID(),verifier:random(),created:Date.now()};
          const digest=createHash('sha256').update(attempt.verifier,'utf8').digest('hex');
          if(!await staff.startAdminFlow(attempt.flowId,digest))throw Error('Flow unavailable');
          res.cookie(flowCookie,pack('flow',attempt),{...cookieOptions,maxAge:flowTTL});
          return res.redirect(303,'https://ctf.csivit.com/api/auth/google/start?admin-flow='+attempt.flowId);
        }
        const attempt={state:oidc.randomState(),nonce:oidc.randomNonce(),verifier:oidc.randomPKCECodeVerifier(),created:Date.now()};
        const url=oidc.buildAuthorizationUrl(await config(),{redirect_uri:origin+callback,scope:'openid email',
          state:attempt.state,nonce:attempt.nonce,code_challenge:await oidc.calculatePKCECodeChallenge(attempt.verifier),
          code_challenge_method:'S256',prompt:'select_account'});
        res.cookie(flowCookie,pack('flow',attempt),{...cookieOptions,maxAge:flowTTL});
        return res.redirect(303,url.href);
      }catch{
        res.clearCookie(flowCookie,cookieOptions);
        return res.redirect(303,failure);
      }
    });
    app.get(callback,async(req,res)=>{
      res.set('Cache-Control','private, no-store');
      if(req.get('host')!==host)return res.sendStatus(400);
      const attempt=unpack(req,'flow',flowCookie);
      res.clearCookie(flowCookie,cookieOptions);
      clearSession(res);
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
          res.cookie(sessionCookie,pack('session',{digest:member.subject_digest,id:member.id,generation:String(member.generation),created:Date.now(),rotation:random()}),{...cookieOptions,maxAge:sessionTTL});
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
        res.cookie(sessionCookie,pack('session',{digest:identity.digest,id:member.id,generation:String(member.generation),
          created:Date.now(),rotation:random()}),{...cookieOptions,maxAge:sessionTTL});
        return res.redirect(303,'/');
      }catch{
        // No provider claims, authorization codes, email, or token in logs.
        return res.redirect(303,failure);
      }
    });
  }
  return {session,mount,clearSession};
}
