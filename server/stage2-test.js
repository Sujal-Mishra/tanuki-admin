import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { randomBytes, createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import pg from "pg";
import { createApp } from "./app.js";
import { createDatabase } from "./database.js";
import { combineRounds } from "./rounds.js";
import { createPostgresAdminStore } from "./postgres-reviews.js";
import { createReviewStore } from "./reviews.js";
import { catalogForScope, summarize, criteria } from "../shared/cases.js";
const scope="rehearsal-stage2:event-google", history="historical:event-google";
const code=role=>"synthetic-admin-"+role;
const scores=Object.fromEntries(criteria.map(c=>[c.key,c.max]));
const doc="https://docs.google.com/document/d/stage2-fixture/edit";
const records=(n)=>Array.from({length:10},(_,i)=>({id:i+1,attempts:i<n?1:0,hints:[],solved:i<n?Date.now():0,notes:"",link:i<n?doc:"",filed:i<n?Date.now():0}));
const url=process.env.TANUKI_STAGE2_ADMIN_TEST_DATABASE_URL;
const safe=url&&new URL(url).hostname==="127.0.0.1"&&new URL(url).pathname==="/tanuki_stage2_admin_fixture";

test("expanded catalog includes document 13 and scoring remains consistent",()=>{
 assert.equal(catalogForScope(scope).length,10);
 assert.equal(catalogForScope(scope)[9].documentNumber,13);
 let player=summarize({cases:records(10).map(r=>({...r,reportFiled:!!r.link,hints:0}))});
 assert.equal(player.score,8300);assert.equal(player.labSolved,4);assert.equal(player.totalSolved,10);
 assert.equal(player.labUnlocked,true);
 assert.equal(catalogForScope(history).length,6);
});

test("new round organizer role sees ten cases, not private solutions; reviews and deadline stay in their own scope",{skip:!safe},async(t)=>{
 const owner=new pg.Pool({connectionString:url,max:3});t.after(()=>owner.end());
 const participantRoot=process.env.TANUKI_PARTICIPANT_TEST_ROOT;assert.ok(participantRoot);
 for (const name of ["001_evaluator_progress.sql","002_round_deadline.sql","003_close_round_hints.sql","004_restricted_instances.sql"])
   await owner.query(await readFile(path.join(participantRoot,"server/migrations",name),"utf8"));
 for (const name of ["003_absolute_deadline.sql","004_stage2_evaluator.sql"])
   await owner.query(await readFile(new URL("./migrations/"+name,import.meta.url),"utf8"));
 const role="tanuki_admin_app_"+randomBytes(6).toString("hex"), password=randomBytes(32).toString("base64url");
 await owner.query(`CREATE ROLE "${role}" LOGIN NOINHERIT NOSUPERUSER NOCREATEROLE NOCREATEDB NOREPLICATION PASSWORD '${password}'`);
 await owner.query(`GRANT USAGE ON SCHEMA tanuki_admin TO "${role}";
 GRANT SELECT ON tanuki_admin.event_scopes,tanuki_admin.participants,tanuki_admin.participant_details,tanuki_admin.organizer_student_names TO "${role}";
 GRANT SELECT,INSERT,UPDATE ON tanuki_admin.reviews TO "${role}";
 GRANT EXECUTE ON FUNCTION tanuki_admin.round_timer_status(text),tanuki_admin.change_round_timer(text,integer,text,integer),tanuki_admin.set_round_deadline(text,integer,bigint) TO "${role}";`);
 await owner.query("INSERT INTO tanuki_admin.round_timer_permissions(role_name,scope) VALUES($1,$2)",[role,scope]);
 const activeRecords=records(10);activeRecords[9].flagSubmissions=[{valueDigest:"a".repeat(64),at:Date.now(),correct:true,value:"DO_NOT_EXPORT_GENERATED_PROOF"}];
 await owner.query("INSERT INTO public.tanuki_players(scope,token,data) VALUES($1,$2,$3),($1,$4,$5),($6,$7,$8)",[
 scope,"synthetic-a",{campaign:"restricted",id:"A",name:"Agent A",organizerGoogleName:"Fixture Student",start:Date.now(),cases:activeRecords},
 "synthetic-b",{campaign:"restricted",id:"B",name:"Agent B",start:Date.now(),cases:records(5)},history,"old-fixture",{id:"OLD",name:"Old record",start:Date.now(),cases:records(6).slice(0,6)}]);
 await owner.query("INSERT INTO public.tanuki_case_instances(scope,token,case_index,instance_id,data,pack,created_at) VALUES($1,$2,9,$3,$4,$5,$6)",[scope,"synthetic-a","MA1234567890ABCDEF",{record:{answer:"DO_NOT_EXPORT_PRIVATE_ANSWER",guide:"DO_NOT_EXPORT_GUIDE"},history:[{},{}]},Buffer.from([1]),Date.now()]);
 const restrictedUrl=new URL(url);restrictedUrl.username=role;restrictedUrl.password=password;
 const pool=new pg.Pool({connectionString:restrictedUrl.toString(),max:2});t.after(()=>pool.end());
 for(const table of ["public.tanuki_players","public.tanuki_case_instances","public.tanuki_round_deadlines","tanuki_admin.round_timer_permissions"])
   await assert.rejects(pool.query("SELECT * FROM "+table),e=>e.code==="42501");
 await assert.rejects(pool.query("SELECT * FROM tanuki_admin.set_round_deadline($1,0,$2)",[history,Math.ceil(Date.now()/60000)*60000]),e=>e.code==="42501");
 const active=createDatabase(restrictedUrl.toString(),scope,{restricted:true,pool});
 const activeReviews=createPostgresAdminStore(pool), oldReviews=createReviewStore();
 t.after(()=>oldReviews.close());
 const oldPlayers=[summarize({key:"old-key",id:"OLD",name:"Old record",cases:records(6).slice(0,6).map(c=>({...c,hints:0,reportFiled:!!c.link}))})];
 const oldDb={defaultScope:history,scopes:async()=>[{scope:history,entrants:1}],players:async()=>oldPlayers,participantDetails:async()=>[],close:async()=>{}};
 const legacyReviews={...oldReviews,consumeLogin:async()=>true,clearLogin:async()=>{}};
 const {database,reviews}=combineRounds(oldDb,active,legacyReviews,activeReviews);
 const app=createApp({database,reviews,accounts:["admin","reviewer","observer"].map(role=>({id:role,name:role,role,codeHash:createHash("sha256").update(code(role)).digest("hex")})),secret:randomBytes(32).toString("hex"),serveStatic:false});
 const server=app.listen(0,"127.0.0.1");await once(server,"listening");t.after(()=>new Promise(r=>server.close(r)));
 function client(){
  let cookie="";return async(route,body)=>{const r=await fetch("http://127.0.0.1:"+server.address().port+"/api/"+route,{method:body===undefined?"GET":"POST",headers:{"content-type":"application/json",cookie},body:body===undefined?undefined:JSON.stringify(body)});if(r.headers.has("set-cookie"))cookie=r.headers.get("set-cookie").split(";")[0];return {status:r.status,body:await r.json()};};
 }
 const admin=client(),observer=client(),reviewer=client();
 for(const [c,role] of [[admin,"admin"],[observer,"observer"],[reviewer,"reviewer"]])assert.equal((await c("login",{code:code(role)})).status,200);
 const snap=(await admin("snapshot?source=live")).body;
 assert.equal(snap.scope,scope);assert.equal(snap.players.length,2);
 assert.ok(snap.scopes.some(x=>x.scope===history));
 const a=snap.players.find(p=>p.id==="A"),b=snap.players.find(p=>p.id==="B");
 assert.equal(a.score,8300);assert.equal(a.labSolved,4);assert.equal(a.cases[9].documentNumber,13);assert.equal(a.cases[9].actionsUsed,2);assert.equal(a.cases[9].instanceId,"MA1234567890ABCDEF");
 assert.equal(b.labUnlocked,false);
 assert.equal(a.studentName,"Fixture Student");
 assert.doesNotMatch(JSON.stringify(snap),/DO_NOT_EXPORT|synthetic-a/);
 const detail=(await reviewer("participant?source=live&scope="+encodeURIComponent(scope)+"&key="+a.key)).body.details;
 assert.equal(detail.length,10);assert.equal(detail[9].submissions[0].proofRecorded,true);
 assert.doesNotMatch(JSON.stringify(detail),/DO_NOT_EXPORT|aaaaaaaaaaaaaaaaaaaa/);
 const ob=(await observer("snapshot?source=live")).body;
 assert.equal(ob.players[0].studentName,undefined);
 for(const p of ob.players)for(const c of p.cases){assert.equal(c.reportUrl,null);assert.equal(c.instanceId,null);}
 assert.equal((await observer("participant?source=live&scope="+encodeURIComponent(scope)+"&key="+a.key)).status,403);
 const review={source:"live",scope,key:a.key,caseId:10,status:"reviewed",scores,notes:"Synthetic review",viva:"",followUp:false};
 assert.equal((await reviewer("reviews",review)).status,200);
 assert.equal((await activeReviews.list(scope))[0].caseId,10);
 assert.equal((await observer("reviews",review)).status,403);
 assert.equal((await reviewer("reviews",{...review,key:b.key})).status,400);
 const old=(await admin("snapshot?source=live&scope="+encodeURIComponent(history))).body;
 assert.equal(old.players[0].cases.length,6);
 assert.equal((await reviewer("reviews",{...review,scope:history,key:"old-key"})).status,400);
 const timer=(await admin("timer")).body;assert.equal(timer.scope,scope);assert.equal(timer.round.deadline,null);
 const deadline=Math.ceil(Date.now()/60000)*60000+3*60000;
 for(const c of [observer,reviewer])assert.equal((await c("timer",{scope,action:"set_deadline",expectedRevision:0,deadline})).status,403);
 assert.equal((await admin("timer",{scope:history,action:"set_deadline",expectedRevision:0,deadline})).status,400);
 const changed=await admin("timer",{scope,action:"set_deadline",expectedRevision:0,deadline});assert.equal(changed.status,200);assert.equal(changed.body.round.deadline,deadline);
 assert.equal((await owner.query("SELECT scope FROM public.tanuki_round_deadlines")).rows[0].scope,scope);
 assert.equal((await owner.query("SELECT count(*)::int n FROM public.tanuki_players WHERE scope=$1",[history])).rows[0].n,1);
});
