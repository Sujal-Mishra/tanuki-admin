import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {once} from 'node:events';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const driver=process.env.TANUKI_BROWSER_DRIVER,executablePath=process.env.TANUKI_CHROME_EXECUTABLE;
test('Google-only admin login, owner staff controls and mobile no overflow',{skip:!driver||!executablePath,timeout:40000},async t=>{
 const {chromium}=await import(pathToFileURL(driver).href);
 const app=express();app.use(express.static(resolve('dist')));
 const server=app.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>{server.closeAllConnections();server.close();});
 const browser=await chromium.launch({executablePath,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
 t.after(()=>browser.close());
 const scope='csi-round2-stage2:event-google';
 const base='http://127.0.0.1:'+server.address().port;
 for(const viewport of [{width:1440,height:900},{width:390,height:844}]){
  const page=await browser.newPage({viewport});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  let role=null,member=false,active=true,enrolled=false;
  const response=(route,body)=>route.fulfill({contentType:'application/json',body:JSON.stringify(body)});
  await page.route('**/api/session',route=>response(route,role?{authenticated:true,role,name:'Fixture',hosted:true,auth:'google'}:{authenticated:false,auth:'google',hosted:true}));
  await page.route('**/api/snapshot?**',route=>response(route,{scope,source:'live',activeScope:scope,players:[],reviews:[],scopes:[{scope,entrants:0}],refreshedAt:Date.now()}));
  await page.route('**/api/timer',route=>response(route,{scope,round:{deadline:null,serverNow:Date.now(),revision:0,closed:false}}));
  const owner={id:'owner',email:'owner@example.test',role:'superadmin',active:true,bound:true};
  const admin=()=>({id:'member',email:'helper@example.test',role:'admin',active,bound:false});
  await page.route('**/api/staff',route=>{
   if(route.request().method()==='POST'){
    const body=route.request().postDataJSON();assert.equal(body.email,'helper@example.test');
    member=true;active=body.active;return response(route,{member:admin()});
   }
   return response(route,{members:[owner,...(member?[admin()]:[])]});
  });
  await page.route('**/api/enrollment',route=>{
   const body=route.request().postDataJSON();assert.equal(body.email,'student@vitstudent.ac.in');
   if(body.action==='enroll')enrolled=true;
   return response(route,{enrolled,active:enrolled,ready:enrolled&&body.action==='status',
     cases:enrolled?Array.from({length:5},(_,i)=>({id:i+6,state:body.action==='status'?'ready':'pending'})):[]});
  });
  await page.goto(base+'/?auth=not-authorized');
  await page.getByRole('link',{name:'Sign in with Google'}).waitFor();
  assert.equal(await page.getByRole('link',{name:'Sign in with Google'}).getAttribute('href'),'/api/auth/google/start');
  assert.ok(await page.getByRole('alert').isVisible());
  assert.equal(await page.getByText('Access code',{exact:true}).count(),0);
  role='admin';await page.goto(base);
  await page.getByRole('navigation',{name:'Admin navigation'}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Admin access'}).count(),0);
  assert.equal(await page.getByRole('button',{name:'Enrollment'}).count(),0);
  role='superadmin';await page.goto(base);
  await page.getByRole('button',{name:'Admin access'}).click();
  await page.getByText('owner@example.test').waitFor();
  assert.equal(await page.getByRole('button',{name:'Revoke'}).count(),0);
  await page.getByLabel('Google email address').fill('helper@example.test');
  await page.getByRole('button',{name:'Grant access'}).click();
  await page.getByText('helper@example.test').waitFor();
  page.once('dialog',d=>d.accept());
  await page.getByRole('button',{name:'Revoke'}).click();
  await page.getByRole('button',{name:'Restore'}).waitFor();
  page.once('dialog',d=>d.accept());
  await page.getByRole('button',{name:'Restore'}).click();
  await page.getByRole('button',{name:'Revoke'}).waitFor();
  await page.getByRole('button',{name:'Enrollment',exact:true}).click();
  await page.getByLabel('VIT student email address').fill('student@vitstudent.ac.in');
  await page.getByRole('button',{name:'Enroll & prepare'}).click();
  await page.getByText('Case 09',{exact:true}).waitFor();
  assert.equal(await page.getByText('Queued',{exact:true}).count(),5);
  await page.getByRole('button',{name:'Refresh enrollment'}).click();
  await page.getByText('Ready for competition.',{exact:true}).waitFor();
  assert.equal(await page.getByText('Ready',{exact:true}).count(),5);
  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);
  assert.equal(overflow,false);
  assert.deepEqual(errors,[]);
  await page.close();
 }
});
