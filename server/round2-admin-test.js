import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';
import {once} from 'node:events';
import http from 'node:http';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';
import {createApp} from './app.js';
import {createDatabase} from './database.js';
import {createPostgresAdminStore} from './postgres-reviews.js';
import {createStaffStore} from './staff.js';
import {createEnrollmentStore} from './enrollment.js';
import {combineRounds} from './rounds.js';
import {rewrittenAdminUrl} from './admin-route.js';
import {adminGoogleSettings} from './admin-google.js';
import {mockGoogle,origin,clientId,clientSecret} from './admin-google-fixture.js';
import {summarize,criteria} from '../shared/cases.js';

const scope='csi-round2-stage2:event-google',oldScope='historical:event-google',previousScope='rehearsal-stage2:event-google';
const url=process.env.TANUKI_ROUND2_ADMIN_TEST_DATABASE_URL;
const safe=url&&new URL(url).hostname==='127.0.0.1'&&new URL(url).pathname==='/tanuki_round2_admin_fixture';
const ownerEmail='owner-fixture@example.test',memberEmail='member-fixture@gmail.com';
const doc='https://docs.google.com/document/d/fixture/edit';
const digest=sub=>createHash('sha256').update(sub).digest('hex');
const records=Array.from({length:10},(_,i)=>({attempts:1,hints:[],solved:Date.now(),notes:'fixture note',link:doc,filed:Date.now()}));
const roleSql=n=>'"'+n+'"';

test('Google configuration must use a fixed HTTPS origin; Vercel rewrite supports only explicit OAuth routes',()=>{
 assert.throws(()=>adminGoogleSettings({ADMIN_GOOGLE_CLIENT_ID:clientId,ADMIN_GOOGLE_CLIENT_SECRET:clientSecret,ADMIN_PUBLIC_ORIGIN:'http://example.test'}));
 assert.equal(adminGoogleSettings({ADMIN_GOOGLE_CLIENT_ID:clientId,ADMIN_GOOGLE_CLIENT_SECRET:clientSecret,ADMIN_PUBLIC_ORIGIN:origin}).origin,origin);
 assert.equal(rewrittenAdminUrl('/api/admin?route=auth%2Fgoogle%2Fcallback&code=fixture&state=fixture'),
  '/api/auth/google/callback?code=fixture&state=fixture');
 assert.equal(rewrittenAdminUrl('/api/admin?route=auth%2Fother'),'/api/admin?route=auth%2Fother');
});
test('Round2 Google OAuth with actual scoped Postgres roles, staff lifecycle and historical round isolation',{skip:!safe},async(t)=>{
 const owner=new pg.Pool({connectionString:url,max:4});t.after(()=>owner.end());
 const participantRoot=process.env.TANUKI_PARTICIPANT_TEST_ROOT;assert.ok(participantRoot);
 for(const migration of ['001_evaluator_progress.sql','002_round_deadline.sql','003_close_round_hints.sql','004_restricted_instances.sql','005_request_rate_limits.sql','006_round2_roster_jobs.sql'])
   await owner.query(await readFile(path.join(participantRoot,'server/migrations',migration),'utf8'));
 for(const migration of ['003_absolute_deadline.sql','005_round2_evaluator.sql','007_round2_staff.sql'])
   await owner.query(await readFile(new URL('./migrations/'+migration,import.meta.url),'utf8'));
 for(const migration of ['009_admin_google_broker.sql','010_round2_enrollment.sql','011_admin_auth_hardening.sql'])await owner.query(await readFile(path.join(participantRoot,'server/migrations',migration),'utf8'));
 const {makeRound2Config,emailLookup}=await import(path.join(participantRoot,'server/round2.js'));
 const configKey=randomBytes(32).toString('hex'),config=makeRound2Config(scope,configKey);
 await owner.query('INSERT INTO public.tanuki_round2_config(scope,generator_version,template_version,release_sha256,lookup_key_check) VALUES($1,$2,$3,$4,$5)',[scope,config.generatorVersion,config.templateVersion,config.releaseSha256,config.keyCheck]);
 const adminRole='fixture_admin_'+randomBytes(5).toString('hex'),participantRole='fixture_player_'+randomBytes(5).toString('hex');
 for(const r of [adminRole,participantRole])await owner.query('CREATE ROLE '+roleSql(r)+' LOGIN NOINHERIT NOSUPERUSER NOCREATEROLE NOCREATEDB NOREPLICATION');
 await owner.query('GRANT USAGE ON SCHEMA tanuki_staff TO '+roleSql(adminRole)+','+roleSql(participantRole));
 await owner.query('GRANT EXECUTE ON FUNCTION tanuki_staff.login(text,text),tanuki_staff.current_member(text) TO '+roleSql(adminRole)+','+roleSql(participantRole));
 await owner.query('GRANT EXECUTE ON FUNCTION tanuki_staff.list_members(text,bigint),tanuki_staff.set_admin(text,bigint,text,boolean) TO '+roleSql(adminRole));
 await owner.query('GRANT USAGE ON SCHEMA tanuki_admin TO '+roleSql(adminRole));
 await owner.query('GRANT SELECT ON tanuki_admin.event_scopes,tanuki_admin.participants,tanuki_admin.participant_details,tanuki_admin.organizer_student_names TO '+roleSql(adminRole));
 await owner.query('GRANT SELECT,INSERT,UPDATE ON tanuki_admin.reviews TO '+roleSql(adminRole));
 await owner.query('GRANT EXECUTE ON FUNCTION tanuki_admin.round_timer_status(text),tanuki_admin.change_round_timer(text,integer,text,integer),tanuki_admin.set_round_deadline(text,integer,bigint) TO '+roleSql(adminRole));
 await owner.query('INSERT INTO tanuki_admin.round_timer_permissions(role_name,scope) VALUES($1,$2)',[adminRole,scope]);
 const ownerId=(await owner.query('SELECT tanuki_staff.bootstrap($1) id',[ownerEmail])).rows[0].id;
 assert.equal((await owner.query('SELECT tanuki_staff.bootstrap($1) id',[ownerEmail.toUpperCase()])).rows[0].id,ownerId);
 await assert.rejects(owner.query('SELECT tanuki_staff.bootstrap($1)',[memberEmail]),e=>e.code==='42501');
 const adminUrl=new URL(url);adminUrl.username=adminRole;
 const playerUrl=new URL(url);playerUrl.username=participantRole;
 const adminPool=new pg.Pool({connectionString:adminUrl.toString(),max:4}),playerPool=new pg.Pool({connectionString:playerUrl.toString(),max:2});
 t.after(()=>Promise.all([adminPool.end(),playerPool.end()]));
 const staff=createStaffStore(adminPool);
 await owner.query('GRANT EXECUTE ON FUNCTION tanuki_staff.participant_enrollment(text,bigint,text,bytea,bytea,text,bytea[],boolean),tanuki_staff.consume_admin_start(text),tanuki_staff.start_admin_flow(uuid,text,text,uuid,text),tanuki_staff.consume_admin_flow(uuid,text,text),tanuki_staff.open_admin_session(text,uuid,text,bigint,text),tanuki_staff.current_admin_session(text,uuid,text,bigint),tanuki_staff.revoke_admin_session(text) TO '+roleSql(adminRole));
 let wakes=0;
 const enrollment=createEnrollmentStore(adminPool,{lookupKey:configKey,kickWorker:async()=>{wakes++;return true;}});
 await assert.rejects(playerPool.query('SELECT * FROM tanuki_staff.participant_enrollment($1,1,$2,$3,$4,$5,NULL,false)',[digest('owner-sub'),scope,config.keyCheck,Buffer.alloc(32),'x@vitstudent.ac.in']),e=>e.code==='42501');
 await assert.rejects(adminPool.query('SELECT seed FROM public.tanuki_round2_jobs'),e=>e.code==='42501');
 for(const pool of [adminPool,playerPool]){
  await assert.rejects(pool.query('SELECT * FROM tanuki_staff.members'),e=>e.code==='42501');
  await assert.rejects(pool.query('SELECT * FROM tanuki_staff.audit'),e=>e.code==='42501');
  await assert.rejects(pool.query('SELECT * FROM public.tanuki_round2_roster'),e=>e.code==='42501');
  await assert.rejects(pool.query("SELECT tanuki_staff.bootstrap('bad@example.test')"),e=>e.code==='42501');
 }
 await assert.rejects(playerPool.query('SELECT * FROM tanuki_staff.list_members($1,1)',[digest('owner-sub')]),e=>e.code==='42501');
 await assert.rejects(playerPool.query('SELECT * FROM tanuki_staff.set_admin($1,1,$2,true)',[digest('owner-sub'),memberEmail]),e=>e.code==='42501');
 const rowData={campaign:'restricted',id:'FIXTURE',name:'Investigator fixture',organizerGoogleName:'Fixture Name',start:Date.now(),cases:records};
 await owner.query('INSERT INTO public.tanuki_players(scope,token,data) VALUES($1,$2,$3),($4,$5,$6)',
  [scope,'fixture-contestant',rowData,'csi-round2-stage2:practice','fixture-staff-preview',{...rowData,id:'STAFF-PREVIEW'}]);
 const active=createDatabase(adminUrl.toString(),scope,{restricted:true,pool:adminPool});
 const oldPlayer=summarize({key:'old-key',id:'OLD',name:'Old fixture',cases:records.slice(0,6).map(r=>({...r,hints:0,reportFiled:true}))});
 const prevPlayer=summarize({key:'previous-key',id:'PREVIOUS',name:'Previous fixture',cases:records.map(r=>({...r,hints:0,reportFiled:true}))});
 const history=(s,p)=>({defaultScope:s,scopes:async()=>[{scope:s,entrants:1}],players:async()=>[p],participantDetails:async()=>[],close:async()=>{}});
 const readOnlyReviews={list:async()=>[],put:async()=>{throw Error('Historical write called')},consumeLogin:async()=>true,clearLogin:async()=>{}};
 const old=combineRounds(history(oldScope,oldPlayer),history(previousScope,prevPlayer),readOnlyReviews,readOnlyReviews);
 const combined=combineRounds(old.database,active,old.reviews,createPostgresAdminStore(adminPool));
 const google=mockGoogle();
 const app=createApp({...combined,google:{clientId,clientSecret,origin,requireHardening:true,vercel:true},staff,enrollment,secret:randomBytes(32).toString('hex'),secure:true,serveStatic:false,googleFetcher:google.fetcher});
 const server=app.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(r=>server.close(r)));
 const base='http://127.0.0.1:'+server.address().port;
 let clientIndex=0;
 function client(){
  const ip='192.0.2.'+(++clientIndex);
  const cookies=new Map();
  async function request(route,body,extra={}){
   const response=await new Promise((resolve,reject)=>{
    const payload=body===undefined?undefined:JSON.stringify(body);
    const req=http.request(base+route,{method:body===undefined?'GET':'POST',headers:{
      host:new URL(origin).host,'x-vercel-forwarded-for':ip,'content-type':'application/json',cookie:[...cookies].map(([k,v])=>k+'='+v).join('; '),
      ...(payload!==undefined&&{'content-length':Buffer.byteLength(payload)}),...extra}},res=>{
      const chunks=[];res.on('data',chunk=>chunks.push(chunk));res.on('end',()=>{
        const x=Buffer.concat(chunks).toString();let parsed;try{parsed=JSON.parse(x);}catch{parsed=x;}
        resolve({status:res.statusCode,body:parsed,location:res.headers.location,setCookies:res.headers['set-cookie']??[]});
      });
    });req.on('error',reject);req.end(payload);
   });
   for(const line of response.setCookies){
    const first=line.split(';')[0],i=first.indexOf('='),name=first.slice(0,i),value=first.slice(i+1);
    if(!value)cookies.delete(name);else cookies.set(name,value);
   }
   return response;
  }
  async function login(claims,opts={}){
   const start=await request('/api/auth/google/start');
   assert.equal(start.status,303);assert.match(start.setCookies[0],/Secure; HttpOnly;|HttpOnly; Secure;/);
   const params=google.prepare(start.location,claims,opts.invalid);
   if(opts.tamper)params.state='incorrect-state';
   return request('/api/auth/google/callback?'+new URLSearchParams(params));
  }
  return {request,login,cookies};
 }
 const outsider=client(),superadmin=client(),member=client();
 assert.equal((await outsider.request('/api/snapshot')).status,401);
 assert.equal((await outsider.request('/api/session')).body.auth,'google');
 assert.equal((await outsider.request('/api/login',{code:'legacy-access-code'})).status,403);
 assert.equal((await outsider.request('/api/auth/google/start',undefined,{host:'wrong.example.test'})).status,400);
 assert.equal((await outsider.login({email:memberEmail,sub:'member-sub'})).location,'/?auth=not-authorized');
 assert.equal((await outsider.login({email:ownerEmail,sub:'owner-sub',email_verified:false})).location,'/?auth=google-failed');
 assert.equal((await outsider.login({email:ownerEmail,sub:'owner-sub'},{invalid:true})).location,'/?auth=google-failed');
 assert.equal((await outsider.login({email:ownerEmail,sub:'owner-sub'},{tamper:true})).location,'/?auth=google-failed');
 assert.equal((await superadmin.login({email:ownerEmail.toUpperCase(),sub:'owner-sub'})).location,'/');
 assert.equal((await superadmin.request('/api/session')).body.role,'superadmin');
 const existingSuperCookie=superadmin.cookies.get('__Host-tanuki-admin-google');
 const rejected=await superadmin.request('/api/auth/google/callback',undefined,{'sec-fetch-site':'cross-site'});
 assert.equal(rejected.location,'/?auth=google-failed');
 assert.equal(superadmin.cookies.get('__Host-tanuki-admin-google'),existingSuperCookie);
 assert.equal((await superadmin.request('/api/session')).body.authenticated,true);
 assert.equal((await outsider.login({email:ownerEmail,sub:'rival-owner-sub'})).location,'/?auth=not-authorized');
 assert.equal((await superadmin.request('/api/staff',{email:memberEmail,active:true},{origin:'https://evil.example.test'})).status,403);
 assert.equal((await superadmin.request('/api/staff',{email:memberEmail,active:true,role:'superadmin'})).status,400);
 const granted=await superadmin.request('/api/staff',{email:memberEmail.toUpperCase(),active:true});assert.equal(granted.status,200);
 assert.equal(granted.body.member.role,'admin');assert.equal(granted.body.member.bound,false);
 assert.equal((await member.login({email:memberEmail,sub:'member-sub'})).location,'/');
 assert.equal((await member.request('/api/session')).body.role,'admin');
 assert.equal((await member.request('/api/staff')).status,403);
 assert.equal((await member.request('/api/staff',{email:'evil@gmail.com',active:true})).status,403);
 assert.equal((await superadmin.request('/api/staff',{email:ownerEmail,active:false})).status,403);
 const list=(await superadmin.request('/api/staff')).body.members;
 assert.equal(list.length,2);assert.ok(list.every(m=>m.bound));assert.doesNotMatch(JSON.stringify(list),/subject_digest|owner-sub|member-sub/);
 const newEmail='enrollment-fixture@vitstudent.ac.in';
 const enrollmentBody={email:newEmail,action:'enroll'};
 assert.equal((await outsider.request('/api/enrollment',enrollmentBody)).status,401);
 assert.equal((await member.request('/api/enrollment',enrollmentBody)).status,403);
 assert.equal((await superadmin.request('/api/enrollment',enrollmentBody,{origin:'https://evil.example.test'})).status,403);
 assert.equal((await superadmin.request('/api/enrollment',{email:'notvit@gmail.com',action:'enroll'})).status,400);
 assert.equal((await superadmin.request('/api/enrollment',{...enrollmentBody,seed:'untrusted'})).status,400);
 assert.equal((await superadmin.request('/api/enrollment',{email:newEmail,action:'status'})).body.enrolled,false);
 const race=await Promise.all(Array.from({length:30},()=>superadmin.request('/api/enrollment',enrollmentBody)));
 assert.ok(race.every(x=>x.status===200));assert.equal(race.filter(x=>x.body.created).length,1);
 assert.ok(race.every(x=>x.body.cases.length===5&&!x.body.ready&&x.body.wakeAccepted));
 assert.ok(wakes>0);
 const roster=(await owner.query('SELECT roster_id FROM public.tanuki_round2_roster WHERE scope=$1 AND email_lookup=$2',[scope,emailLookup(config,newEmail)])).rows;
 assert.equal(roster.length,1);
 const jobs=async()=>(await owner.query('SELECT case_id,seed,state FROM public.tanuki_round2_jobs WHERE scope=$1 AND roster_id=$2 ORDER BY case_id',[scope,roster[0].roster_id])).rows;
 const before=await jobs();assert.equal(before.length,5);assert.equal(new Set(before.map(x=>x.seed.toString('hex'))).size,5);
 assert.equal((await owner.query('SELECT count(*)::int n FROM tanuki_staff.participant_enrollment_audit')).rows[0].n,1);
 assert.equal((await superadmin.request('/api/enrollment',{email:newEmail.toUpperCase(),action:'enroll'})).body.created,false);
 assert.deepEqual(await jobs(),before);
 assert.equal((await owner.query('SELECT count(*)::int n FROM public.tanuki_players WHERE scope=$1',[scope])).rows[0].n,1);
 const wrong=createEnrollmentStore(adminPool,{lookupKey:randomBytes(32).toString('hex'),kickWorker:async()=>true});
 await assert.rejects(wrong.check({digest:digest('owner-sub'),generation:1},newEmail,true),e=>e.code==='55000');
 if(process.env.TANUKI_PRIVATE_RUNTIME_DIR){
   const runtime=process.env.TANUKI_PRIVATE_RUNTIME_DIR;
   const {makeOrganizerAdapter}=await import(path.join(runtime,'organizer-adapter.mjs'));
   const {runWorker}=await import(path.join(participantRoot,'server/round2-worker.js'));
   const result=await runWorker(owner,scope,makeOrganizerAdapter({runtimeDir:runtime}),{concurrency:2});
   assert.equal(result.ready,5);assert.equal(result.failed,0);
   const status=await superadmin.request('/api/enrollment',{email:newEmail,action:'status'});
   assert.equal(status.body.ready,true);assert.ok(status.body.cases.every(c=>c.state==='ready'));
   assert.doesNotMatch(JSON.stringify(status.body),/seed|flag|pack|variant|roster_id/);
   const after=await jobs();assert.deepEqual(after.map(x=>x.seed),before.map(x=>x.seed));
   assert.equal((await superadmin.request('/api/enrollment',enrollmentBody)).body.ready,true);
 }
 const initial=(await member.request('/api/snapshot')).body;
 assert.equal(initial.scope,scope);assert.equal(initial.players.length,1);assert.equal(initial.players[0].studentName,'Fixture Name');
 assert.equal(initial.players[0].cases.length,10);assert.equal(initial.players[0].score,8300);assert.equal(initial.scopes.length,3);
 assert.doesNotMatch(JSON.stringify(initial),/STAFF-PREVIEW|fixture-contestant|subject_digest|@gmail/);
 const payload={source:'live',scope,key:initial.players[0].key,caseId:10,status:'reviewed',
  scores:Object.fromEntries(criteria.map(c=>[c.key,c.max])),notes:'fixture',viva:'',followUp:false};
 assert.equal((await member.request('/api/reviews',payload)).status,200);
 for(const s of [oldScope,previousScope]){
  assert.equal((await member.request('/api/snapshot?scope='+encodeURIComponent(s))).status,200);
  assert.equal((await member.request('/api/reviews',{...payload,scope:s})).status,403);
  assert.equal((await member.request('/api/timer',{scope:s,expectedRevision:0,action:'clear'})).status,400);
 }
 const deadline=Math.ceil(Date.now()/60000)*60000+180000;
 assert.equal((await superadmin.request('/api/timer',{scope,expectedRevision:0,action:'set_deadline',deadline})).status,200);
 const oldCookie=member.cookies.get('__Host-tanuki-admin-google');
 const oldGeneration=(await staff.current(digest('member-sub'))).generation;
 assert.equal((await superadmin.request('/api/staff',{email:memberEmail,active:false})).status,200);
 assert.equal((await member.request('/api/snapshot')).status,401);
 assert.equal((await member.login({email:memberEmail,sub:'member-sub'})).location,'/?auth=not-authorized');
 assert.equal((await superadmin.request('/api/staff',{email:memberEmail,active:true})).status,200);
 member.cookies.set('__Host-tanuki-admin-google',oldCookie);
 assert.equal((await member.request('/api/snapshot')).status,401);
 assert.equal((await outsider.login({email:memberEmail,sub:'different-sub'})).location,'/?auth=not-authorized');
 assert.equal((await member.login({email:memberEmail,sub:'member-sub'})).location,'/');
 assert.notEqual((await staff.current(digest('member-sub'))).generation,oldGeneration);
 assert.equal((await member.request('/api/snapshot')).status,200);
 // Verify the actual participant-side admission store sees the new HMAC roster entry.
 await owner.query('GRANT SELECT,INSERT,UPDATE ON public.tanuki_players TO '+roleSql(participantRole));
 await owner.query('GRANT SELECT,UPDATE ON public.tanuki_round2_roster TO '+roleSql(participantRole));
 await owner.query('GRANT SELECT ON public.tanuki_round2_config TO '+roleSql(participantRole));
 const {postgresStore}=await import(path.join(participantRoot,'server/postgres.js'));
 const playerStore=postgresStore(playerUrl.toString(),scope,{round2:config});t.after(()=>playerStore.close());
 const newPlayer={...structuredClone(rowData),id:'NEW-ENROLLMENT',name:'Investigator New',cases:[]};
 await assert.rejects(playerStore.registerEligible('unknown-token',newPlayer,'not-enrolled@vitstudent.ac.in'),e=>e.code==='ROUND2_INELIGIBLE');
 await playerStore.registerEligible('enrollment-fixture-token',newPlayer,newEmail);
 assert.equal(await playerStore.round2Member('enrollment-fixture-token'),roster[0].roster_id);
 assert.equal((await superadmin.request('/api/enrollment',{email:newEmail,action:'status'})).body.bound,true);
 await assert.rejects(playerStore.registerEligible('other-token',newPlayer,newEmail),e=>e.code==='ROUND2_INELIGIBLE');
 assert.deepEqual((await playerStore.get('enrollment-fixture-token')).cases,[]);
 const copiedSession=member.cookies.get('__Host-tanuki-admin-google');
 assert.equal((await member.request('/api/logout',{})).status,200);
 member.cookies.set('__Host-tanuki-admin-google',copiedSession);
 assert.equal((await member.request('/api/snapshot')).status,401);
 const audit=(await owner.query('SELECT action FROM tanuki_staff.audit ORDER BY id')).rows.map(r=>r.action);
 assert.deepEqual(audit,['bootstrap','bind','grant','bind','revoke','grant']);
 assert.equal((await owner.query('SELECT count(*)::int AS n FROM public.tanuki_round2_roster')).rows[0].n,1);
});
