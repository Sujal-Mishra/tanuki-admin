import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,sign} from 'node:crypto';
export const origin='https://tanuki-admin-fixture.example.test';
export const clientId='synthetic-admin.apps.googleusercontent.com';
export const clientSecret='synthetic-admin-provider-secret';
const issuer='https://accounts.google.com';
const key=generateKeyPairSync('rsa',{modulusLength:2048});
const jwk={...key.publicKey.export({format:'jwk'}),kid:'fixture',alg:'RS256',use:'sig'};
const encode=v=>Buffer.from(JSON.stringify(v)).toString('base64url');
export function mockGoogle(){
 const sessions=new Map();let n=0;
 return {
  prepare(url,claims,invalid=false){
   const p=new URL(url).searchParams;
   assert.equal(p.get('scope'),'openid email');
   assert.equal(p.get('redirect_uri'),origin+'/api/auth/google/callback');
   assert.equal(p.get('code_challenge_method'),'S256');
   assert.equal(p.get('prompt'),'select_account');
   assert.equal(p.get('hd'),null);
   const code='fake-code-'+(++n);
   sessions.set(code,{nonce:p.get('nonce'),challenge:p.get('code_challenge'),claims,invalid});
   return {state:p.get('state'),code};
  },
  async fetcher(input,init={}){
   const url=new URL(input instanceof Request?input.url:input.toString());
   assert.equal(url.origin,issuer);
   if(url.pathname==='/.well-known/openid-configuration') return Response.json({
    issuer,authorization_endpoint:issuer+'/authorize',token_endpoint:issuer+'/token',jwks_uri:issuer+'/jwks',
    response_types_supported:['code'],token_endpoint_auth_methods_supported:['client_secret_post'],
    subject_types_supported:['public'],id_token_signing_alg_values_supported:['RS256'],code_challenge_methods_supported:['S256'],
   });
   if(url.pathname==='/jwks')return Response.json({keys:[jwk]});
   assert.equal(url.pathname,'/token');
   const form=new URLSearchParams(init.body),code=form.get('code'),attempt=sessions.get(code);
   if(!attempt)return Response.json({error:'invalid_grant'},{status:400});
   sessions.delete(code);
   assert.equal(form.get('redirect_uri'),origin+'/api/auth/google/callback');
   assert.equal(form.get('client_id'),clientId);assert.equal(form.get('client_secret'),clientSecret);
   assert.equal(createHash('sha256').update(form.get('code_verifier')).digest('base64url'),attempt.challenge);
   const now=Math.floor(Date.now()/1000);
   const body=encode({alg:'RS256',kid:jwk.kid})+'.'+encode({iss:issuer,aud:clientId,nonce:attempt.nonce,iat:now,
     exp:now+300,email_verified:true,...attempt.claims});
   const sig=sign('RSA-SHA256',Buffer.from(body),key.privateKey);
   if(attempt.invalid)sig[0]^=1;
   return Response.json({access_token:'fixture-only',token_type:'Bearer',id_token:body+'.'+sig.toString('base64url')});
  }
 };
}
