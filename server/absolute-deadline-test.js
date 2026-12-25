import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createHash, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import pg from "pg";
import { createApp } from "./app.js";
import { createDatabase } from "./database.js";
import { createReviewStore } from "./reviews.js";

const url=process.env.TANUKI_ABSOLUTE_TEST_DATABASE_URL;
const testOnly=url&&new URL(url).hostname==="127.0.0.1"&&new URL(url).pathname==="/tanuki_absolute_fixture";
const scope="absolute-fixture:event-google", other="absolute-other:event-google";
const sha=s=>createHash("sha256").update(s).digest("hex");
const minute=60_000;

test("absolute deadline API and DB preserve exact selected minute, permissions, timezone, revisions and past rejection",
 {skip:!testOnly&&"Use isolated loopback native PostgreSQL fixture",timeout:60_000},async()=>{
  const participantRoot=process.env.TANUKI_PARTICIPANT_TEST_ROOT;
  assert.ok(participantRoot&&path.isAbsolute(participantRoot));
  const owner=new pg.Pool({connectionString:url,max:2});
  let adminPool,db,reviews,server;
  const role="tanuki_admin_app_"+randomBytes(6).toString("hex"),password=randomBytes(24).toString("hex");
  try{
    await owner.query("CREATE TABLE public.tanuki_players(scope text not null, token text not null, data jsonb not null, primary key(scope,token))");
    await owner.query(await readFile(path.join(participantRoot,"server/migrations/002_round_deadline.sql"),"utf8"));
    const migration=await readFile(new URL("./migrations/003_absolute_deadline.sql",import.meta.url),"utf8");
    await owner.query(migration);await owner.query(migration);
    assert.equal((await owner.query("SELECT count(*)::int AS n FROM public.tanuki_round_deadlines")).rows[0].n,0);
    await owner.query(`CREATE ROLE "${role}" LOGIN NOINHERIT NOSUPERUSER NOCREATEROLE NOCREATEDB NOREPLICATION PASSWORD '${password}'`);
    await owner.query(`GRANT USAGE ON SCHEMA tanuki_admin TO "${role}"`);
    await owner.query(`GRANT EXECUTE ON FUNCTION tanuki_admin.round_timer_status(text),tanuki_admin.change_round_timer(text,integer,text,integer),tanuki_admin.set_round_deadline(text,integer,bigint) TO "${role}"`);
    await owner.query("INSERT INTO tanuki_admin.round_timer_permissions(role_name,scope) VALUES($1,$2)",[role,scope]);
    const adminUrl=new URL(url);adminUrl.username=role;adminUrl.password=password;
    adminPool=new pg.Pool({connectionString:adminUrl.toString(),max:3});
    await assert.rejects(adminPool.query("SELECT * FROM tanuki_admin.set_round_deadline($1,0,$2)",[other,Math.ceil(Date.now()/minute)*minute]),e=>e.code==="42501");
    await assert.rejects(adminPool.query("SELECT * FROM tanuki_admin.set_round_deadline($1,0,1)",[scope]),e=>e.code==="22023");
    await assert.rejects(adminPool.query("UPDATE public.tanuki_players SET data='{}'::jsonb WHERE false"),e=>e.code==="42501");
    await assert.rejects(adminPool.query("UPDATE public.tanuki_round_deadlines SET deadline_at=now()"),e=>e.code==="42501");
    db=createDatabase(adminUrl.toString(),scope,{restricted:true,pool:adminPool});
    reviews=createReviewStore();
    const roles=["admin","reviewer","observer"];
    const app=createApp({database:db,reviews,accounts:roles.map(role=>({id:role,name:role,role,codeHash:sha("synthetic-"+role)})),secret:randomBytes(32).toString("hex"),serveStatic:false});
    server=app.listen(0,"127.0.0.1");await once(server,"listening");
    function client(){
      let cookie="";
      return async(route,body)=>{const r=await fetch("http://127.0.0.1:"+server.address().port+"/api/"+route,{
        method:body===undefined?"GET":"POST",headers:{"Content-Type":"application/json",cookie},body:body===undefined?undefined:JSON.stringify(body)});
        if(r.headers.has("set-cookie"))cookie=r.headers.get("set-cookie").split(";")[0];return {status:r.status,body:await r.json()};};
    }
    const admin=client(),admin2=client(),observer=client(),reviewer=client();
    const set=(expectedRevision,deadline)=>({scope,expectedRevision,action:"set_deadline",deadline});
    assert.equal((await admin("timer")).status,401);
    await admin("login",{code:"synthetic-admin"});await admin2("login",{code:"synthetic-admin"});await observer("login",{code:"synthetic-observer"});await reviewer("login",{code:"synthetic-reviewer"});
    const current=(await admin("timer")).body.round, selected=Math.floor(current.serverNow/minute)*minute+3*minute;
    assert.equal(current.deadline,null);assert.equal(current.revision,0);
    assert.equal((await observer("timer",set(0,selected))).status,403);
    assert.equal((await reviewer("timer",set(0,selected))).status,403);
    assert.equal((await admin("timer",{...set(0,selected),scope:other})).status,400);
    assert.equal((await admin("timer",set(0,selected+1))).status,400);
    assert.equal((await admin("timer",{...set(0,selected),durationMinutes:1})).status,400);
    const past=await admin("timer",set(0,selected-5*minute));assert.equal(past.status,400);assert.equal(past.body.code,"DEADLINE_PAST");
    const far=await admin("timer",set(0,selected+8*24*60*minute));assert.equal(far.status,409);assert.equal(far.body.code,"DEADLINE_LIMIT");
    assert.equal((await owner.query("SELECT count(*)::int AS n FROM public.tanuki_round_deadlines")).rows[0].n,0);
    const choices=[selected,selected+minute];
    const replies=await Promise.all([admin("timer",set(0,choices[0])),admin2("timer",set(0,choices[1]))]);
    const accepted=replies.findIndex(r=>r.status===200), conflict=replies[1-accepted];
    assert.ok(accepted>=0);assert.equal(conflict.status,409);assert.equal(conflict.body.code,"ROUND_CHANGED");
    const saved=replies[accepted].body.round;
    assert.equal(saved.deadline,choices[accepted]);assert.equal(saved.revision,1);
    assert.equal(conflict.body.round.deadline,saved.deadline);
    const again=await admin("timer",set(1,saved.deadline));assert.equal(again.status,200);assert.equal(again.body.round.revision,1);
    // Absolute epoch minute is exact even if the PostgreSQL session uses
    // a DST-observing timezone or a zone on the opposite side of midnight.
    const zone=await adminPool.connect();
    try{await zone.query("SET TIME ZONE 'America/New_York'");const z=(await zone.query("SELECT * FROM tanuki_admin.set_round_deadline($1,1,$2)",[scope,selected+3*minute])).rows[0];assert.equal(Number(z.deadline),selected+3*minute);assert.equal(z.revision,2);
      await zone.query("SET TIME ZONE 'Pacific/Auckland'");const a=(await zone.query("SELECT * FROM tanuki_admin.set_round_deadline($1,2,$2)",[scope,selected+4*minute])).rows[0];assert.equal(Number(a.deadline),selected+4*minute);assert.equal(a.revision,3);
    }finally{await zone.query("RESET TIME ZONE");zone.release();}
    // Existing trigger still prevents writes after the cutoff; saving a new
    // future minute automatically reopens the same round without deleting data.
    await owner.query("INSERT INTO public.tanuki_players(scope,token,data) VALUES($1,'synthetic',$2)",[scope,{cases:Array.from({length:6},()=>({attempts:0,link:"",notes:""}))}]);
    await owner.query("UPDATE public.tanuki_round_deadlines SET deadline_at=clock_timestamp() WHERE scope=$1",[scope]);
    await assert.rejects(owner.query("UPDATE public.tanuki_players SET data=jsonb_set(data,'{cases,0,attempts}','1') WHERE scope=$1",[scope]),e=>e.code==="TC001");
    const reopened=await admin("timer",set(3,selected+5*minute));assert.equal(reopened.status,200);assert.equal(reopened.body.round.deadline,selected+5*minute);
    const clear=await admin("timer",{scope,expectedRevision:4,action:"clear"});assert.equal(clear.status,200);assert.equal(clear.body.round.deadline,null);assert.equal(clear.body.round.revision,5);
    assert.equal((await owner.query("SELECT count(*)::int AS n FROM public.tanuki_players")).rows[0].n,1);
    assert.equal((await owner.query("SELECT count(*)::int AS n FROM public.tanuki_round_deadlines WHERE scope=$1",[other])).rows[0].n,0);
  }finally{
    if(server)await new Promise(resolve=>server.close(resolve));
    reviews?.close();if(db)await db.close();else await adminPool?.end();await owner.end();
  }
 });