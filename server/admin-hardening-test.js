import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';
import {once} from 'node:events';
import http from 'node:http';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';
import {createApp} from './app.js';
import {createStaffStore} from './staff.js';
import {adminClientNetwork} from './admin-google.js';

const origin='https://ctf-admin.sujikadosa.cv',host=new URL(origin).host;
const url=process.env.TANUKI_ADMIN_HARDENING_TEST_DATABASE_URL;
const safe=url&&new URL(url).hostname==='127.0.0.1'&&new URL(url).pathname==='/tanuki_admin_hardening_fixture';
const hash=x=>createHash('sha256').update(x).digest('hex');

test('Only the trusted Vercel single-IP header is used in hosted mode; IPv6 addresses share /64 budgets',()=>{
 const mock=(headers,ip='127.0.0.1')=>({get:n=>headers[n],socket:{remoteAddress:ip}});
 assert.equal(adminClientNetwork(mock({'x-forwarded-for':'192.0.2.1'}),true),null);
 assert.equal(adminClientNetwork(mock({'x-vercel-forwarded-for':'192.0.2.2','x-forwarded-for':'192.0.2.1'}),true),'v4:192.0.2.2');
 assert.equal(adminClientNetwork(mock({'x-vercel-forwarded-for':'192.0.2.2, 192.0.2.3'}),true),null);
 assert.equal(adminClientNetwork(mock({'x-vercel-forwarded-for':'2001:db8:0:1::2'}),true),'v6:2001:db8:0:1::/64');
 assert.equal(adminClientNetwork(mock({'x-vercel-forwarded-for':'2001:0db8:0:1:6::9'}),true),'v6:2001:db8:0:1::/64');
 assert.equal(adminClientNetwork(mock({'x-vercel-forwarded-for':'::ffff:192.0.2.2'}),true),'v4:192.0.2.2');
 assert.equal(adminClientNetwork(mock({'x-vercel-forwarded-for':'192.0.2.2'}),false),'v4:127.0.0.1');
});

test('Shared admission budgets, broker session preservation, immediate logout revocation and idle expiry',
 {skip:!safe},async t=>{
 const owner=new pg.Pool({connectionString:url,max:4});
 t.after(()=>owner.end());
 const root=process.env.TANUKI_PARTICIPANT_TEST_ROOT;
 assert.ok(root);
 for(const file of ['007_round2_staff.sql','009_admin_google_broker.sql','011_admin_auth_hardening.sql'])
    await owner.query(await readFile(path.resolve(root,'server/migrations',file),'utf8'));
 const suffix=randomBytes(5).toString('hex'),adminRole='adm_harden_'+suffix,otherRole='player_harden_'+suffix;
 await owner.query('CREATE ROLE '+adminRole+' LOGIN NOINHERIT; CREATE ROLE '+otherRole+' LOGIN NOINHERIT');
 await owner.query('GRANT USAGE ON SCHEMA tanuki_staff TO '+adminRole+','+otherRole);
 await owner.query('GRANT EXECUTE ON FUNCTION tanuki_staff.start_admin_flow(uuid,text,text,uuid,text),tanuki_staff.consume_admin_flow(uuid,text,text),tanuki_staff.open_admin_session(text,uuid,text,bigint,text),tanuki_staff.current_admin_session(text,uuid,text,bigint),tanuki_staff.revoke_admin_session(text) TO '+adminRole);
 const adminUrl=new URL(url),otherUrl=new URL(url);adminUrl.username=adminRole;otherUrl.username=otherRole;
 const pools=[new pg.Pool({connectionString:adminUrl.href,max:4}),new pg.Pool({connectionString:adminUrl.href,max:4})];
 const other=new pg.Pool({connectionString:otherUrl.href,max:2});
 t.after(()=>Promise.all([...pools,other].map(p=>p.end())));
 await assert.rejects(other.query("SELECT tanuki_staff.start_admin_flow(gen_random_uuid(),repeat('a',64),repeat('b',64),NULL,NULL)"),e=>e.code==='42501');
 await assert.rejects(pools[0].query('SELECT * FROM tanuki_staff.admin_sessions'),e=>e.code==='42501');
 await assert.rejects(pools[0].query("SELECT tanuki_staff.start_admin_flow(gen_random_uuid(),repeat('a',64))"),e=>e.code==='42501');
 const email='owner@example.invalid',subject=hash('synthetic-owner');
 await owner.query('SELECT tanuki_staff.bootstrap($1)',[email]);
 await owner.query('SELECT * FROM tanuki_staff.login($1,$2)',[email,subject]);
 const secret=randomBytes(32).toString('hex');
 const servers=[];
 for(const pool of pools){
   const app=createApp({database:{},reviews:{},staff:createStaffStore(pool),google:{origin,clientId:'csi-broker-v1',broker:true,requireHardening:true,vercel:true},secret,secure:true,serveStatic:false});
   const s=app.listen(0,'127.0.0.1');await once(s,'listening');servers.push(s);t.after(()=>new Promise(r=>s.close(r)));
 }
 async function call(route,{index=0,ip='192.0.2.1',extra={},cookie='',method='GET'}={}){
   return new Promise((resolve,reject)=>{
     const q=http.request({hostname:'127.0.0.1',port:servers[index].address().port,path:route,method,headers:{host,'x-vercel-forwarded-for':ip,cookie,...(method==='POST'?{'content-type':'application/json','content-length':2,origin}:{}),...extra}},res=>{
       let text='';res.on('data',x=>text+=x);res.on('end',()=>{let body;try{body=JSON.parse(text)}catch{}
          resolve({status:res.statusCode,location:res.headers.location,cookies:res.headers['set-cookie']??[],retry:res.headers['retry-after'],body});});
     });q.on('error',reject);q.end(method==='POST'?'{}':undefined);
   });
 }
 const start='/api/auth/google/start',callback='/api/auth/google/callback',session='/api/session';
 assert.equal((await call(start,{extra:{'x-vercel-forwarded-for':'','x-forwarded-for':'192.0.2.77'}})).status,503);
 assert.equal((await call(start,{extra:{'sec-fetch-site':'cross-site'}})).status,403);
 assert.equal((await call(start,{method:'HEAD'})).status,405);
 const sameClient=await Promise.all(Array.from({length:8},(_,i)=>call(start,{index:i%2,extra:{'x-forwarded-for':'203.0.113.'+(i+1)}})));
 assert.equal(sameClient.filter(r=>r.status===303).length,6);
 assert.equal(sameClient.filter(r=>r.status===429&&r.retry==='60').length,2);
 const distinct=await Promise.all(Array.from({length:60},(_,i)=>call(start,{index:i%2,ip:'198.51.100.'+(i+1)})));
 assert.equal(distinct.filter(r=>r.status===303).length,60);
 // DB capacity fixture: simulate admitted requests from separate clients
 // and confirm shared rolling limit rejects another without network load.
 await owner.query("INSERT INTO tanuki_staff.admin_oauth_attempts(client_digest) SELECT repeat('f',64) FROM generate_series(1,54)");
 assert.equal((await call(start,{ip:'203.0.113.42'})).status,429);
 await owner.query("UPDATE tanuki_staff.admin_oauth_attempts SET started_at=clock_timestamp()-interval '11 minutes'");
 const opened=await call(start,{ip:'203.0.113.42'});assert.equal(opened.status,303);
 const attempt=opened.cookies.find(x=>x.startsWith('__Host-tanuki-admin-oauth-flow=')).split(';')[0];
 const replacement=await call(start,{ip:'203.0.113.42',cookie:attempt,index:1});assert.equal(replacement.status,303);
 const oldFlow=new URL(opened.location).searchParams.get('admin-flow');
 assert.equal((await owner.query('SELECT tanuki_staff.begin_admin_flow($1) AS ok',[oldFlow])).rows[0].ok,false);
 const flow=new URL(replacement.location).searchParams.get('admin-flow');
 const flowCookie=replacement.cookies.find(x=>x.startsWith('__Host-tanuki-admin-oauth-flow=')).split(';')[0];
 const ticket=randomBytes(32).toString('base64url');
 assert.equal((await owner.query('SELECT tanuki_staff.complete_admin_flow($1,$2,$3) AS ok',[flow,subject,hash(ticket)])).rows[0].ok,true);
 const signin=await call(callback+'?'+new URLSearchParams({flow,ticket}),{cookie:flowCookie,index:1});
 assert.equal(signin.location,'/');
 assert.equal((await owner.query('SELECT count(*)::int n FROM tanuki_staff.admin_flows WHERE flow_id=$1',[flow])).rows[0].n,0);
 const cookie=signin.cookies.find(x=>x.startsWith('__Host-tanuki-admin-google=')&&x.includes('Max-Age=')).split(';')[0];
 assert.equal((await call(session,{cookie})).body.authenticated,true);
 const rejected=await call(callback,{cookie,index:1,extra:{'sec-fetch-site':'cross-site'}});
 assert.equal(rejected.location,'/?auth=google-failed');
 assert.equal(rejected.cookies.some(x=>x.startsWith('__Host-tanuki-admin-google=')),false);
 assert.equal((await call(session,{cookie,index:1})).body.authenticated,true);
 const replay=await call(callback+'?'+new URLSearchParams({flow,ticket}),{cookie:flowCookie+'; '+cookie});
 assert.equal(replay.location,'/?auth=not-authorized');
 assert.equal(replay.cookies.some(x=>x.startsWith('__Host-tanuki-admin-google=')),false);
 assert.equal((await call('/api/logout',{cookie,index:1,method:'POST'})).status,200);
 assert.equal((await call(session,{cookie})).body.authenticated,false);
 const second=await call(start,{ip:'203.0.113.43'}),freshFlow=new URL(second.location).searchParams.get('admin-flow');
 const freshTicket=randomBytes(32).toString('base64url');
 await owner.query('SELECT tanuki_staff.complete_admin_flow($1,$2,$3)',[freshFlow,subject,hash(freshTicket)]);
 const fresh=await call(callback+'?'+new URLSearchParams({flow:freshFlow,ticket:freshTicket}),{cookie:second.cookies.find(x=>x.startsWith('__Host-tanuki-admin-oauth-flow=')).split(';')[0]});
 const freshCookie=fresh.cookies.find(x=>x.startsWith('__Host-tanuki-admin-google=')&&x.includes('Max-Age=')).split(';')[0];
 assert.equal((await call(session,{cookie:freshCookie})).body.authenticated,true);
 await owner.query("UPDATE tanuki_staff.admin_sessions SET last_seen_at=clock_timestamp()-interval '31 minutes'");
 assert.equal((await call(session,{cookie:freshCookie,index:1})).body.authenticated,false);
});
