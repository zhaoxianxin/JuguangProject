const {test}=require('node:test');const assert=require('node:assert/strict');
const {TokenClient}=require('../.local/token-compiled/token-client.js');
const pair=(access='expired')=>({accessToken:access,refreshToken:'refresh',expiresIn:60,user:{id:'1'}});
const json=(status,data)=>new Response(JSON.stringify({data}),{status,headers:{'Content-Type':'application/json'}});
test('concurrent and late 401s refresh once, preserve body/idempotency, retry with new bearer',async()=>{
 let refreshes=0,retries=[];const client=new TokenClient(pair(),'/refresh',()=>{});
 global.fetch=async(url,init)=>{if(url==='/refresh'){refreshes++;await new Promise(r=>setTimeout(r,20));return json(200,pair('fresh'));}if(init.headers.get('Authorization')==='Bearer expired'){await new Promise(r=>setTimeout(r,url==='/late'?60:0));return json(401,{});}retries.push(init);return json(200,{ok:true});};
 const result=await Promise.all(['/a','/b','/late'].map(url=>client.json(url,{method:'POST',body:'{"value":1}',headers:{'Idempotency-Key':'stable'}})));
 assert.equal(refreshes,1);assert.equal(result.length,3);assert.ok(retries.every(r=>r.body==='{"value":1}'&&r.headers.get('Idempotency-Key')==='stable'));
});
test('refresh 401 clears session, 503 and network failures retain session',async()=>{
 for(const failure of [401,503,'network']){let cleared=false;const client=new TokenClient(pair(),'/refresh',v=>{cleared=v===null;});global.fetch=async(url)=>{if(url==='/refresh'){if(failure==='network')throw Error('offline');return json(failure,{});}return json(401,{});};await assert.rejects(client.json('/me'));assert.equal(cleared,failure===401);assert.equal(client.session===null,failure===401);}
});
test('anonymous endpoints send no bearer and do not refresh; second business 401 never loops',async()=>{
 let refreshes=0;const client=new TokenClient(pair(),'/refresh',()=>{});global.fetch=async(url,init)=>{if(url==='/refresh'){refreshes++;return json(200,pair('fresh'));}if(url==='/public')assert.equal(init.headers.has('Authorization'),false);return json(401,{});};await assert.rejects(client.json('/public',{},true));assert.equal(refreshes,0);await assert.rejects(client.json('/me'));assert.equal(refreshes,1);
});
test('late refresh cannot restore a session after logout',async()=>{
 const client=new TokenClient(pair(),'/refresh',()=>{});let release;global.fetch=async(url)=>url==='/refresh'?new Promise(r=>{release=()=>r(json(200,pair('fresh')));}):json(401,{});const pending=client.json('/me');await new Promise(r=>setTimeout(r,0));await client.set(null);release();await assert.rejects(pending);assert.equal(client.session,null);
});

test('debug response logging redacts data and preserves response/refresh/retry',async()=>{
 const events=[];const client=new TokenClient(pair(),'/refresh',()=>{},event=>events.push(event));
 global.fetch=async(url,init)=>{if(url==='/refresh')return json(200,pair('fresh'));if(init.headers.get('Authorization')==='Bearer expired')return json(401,{});return json(200,{code:'OK',accessToken:'sensitive-access',refreshToken:'sensitive-refresh',phone:'19900000001',items:[{title:'visible response'}]});};
 const result=await client.json('/me?token=secret');assert.equal(result.accessToken,'sensitive-access');
 await new Promise(r=>setTimeout(r,10));const output=JSON.stringify(events);
 assert.ok(output.includes('visible response'));assert.ok(output.includes('[REDACTED]'));assert.ok(!output.includes('sensitive-access'));assert.ok(!output.includes('sensitive-refresh'));assert.ok(!output.includes('19900000001'));assert.ok(!output.includes('token=secret'));
 assert.ok(events.some(e=>e.url==='/refresh'&&e.phase==='response'));
});
test('a broken debug log sink never changes networking',async()=>{
 const client=new TokenClient(null,'/refresh',()=>{},()=>{throw Error('log sink failed');});global.fetch=async()=>json(200,{value:42});assert.deepEqual(await client.json('/public',{},true),{value:42});
});
