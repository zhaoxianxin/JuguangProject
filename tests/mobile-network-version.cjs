const {test}=require('node:test');
const assert=require('node:assert/strict');
const {sameRnVersion}=require('../.local/mobile-core/updates/version-policy.js');
const {retryConnection,networkFetch,isConnectionError}=require('../.local/mobile-core/network/retry.js');
const current={versionName:'1.0.2',formatVersion:2};
test('version equality requires both versionName and positive build; supports legacy Expo config',()=>{
 assert(sameRnVersion({id:'other-id',metadata:{versionName:'1.0.2',formatVersion:2}},current,'ios'));
 assert(!sameRnVersion({metadata:{versionName:'1.0.2',formatVersion:3}},current,'ios'));
 assert(!sameRnVersion({metadata:{versionName:'1.0.3',formatVersion:2}},current,'android'));
 assert(sameRnVersion({extra:{expoClient:{version:'1.0.2',ios:{buildNumber:'2'}}}},current,'ios'));
 assert(sameRnVersion({extra:{expoClient:{version:'1.0.2',android:{versionCode:2}}}},current,'android'));
 for(const value of [undefined,{},null,{metadata:{versionName:'1.0.2',formatVersion:true}},{metadata:{versionName:'1.0.2',formatVersion:'2oops'}}])assert(!sameRnVersion(value,current,'ios'));
});
test('connection denied before user consent is retried and succeeds once access becomes available',async()=>{
 let calls=0;const retries=[];
 const value=await retryConnection(async()=>{calls++;if(calls<3)throw new TypeError('Network request failed');return 'granted';},{delays:[0,0],onRetry:n=>retries.push(n)});
 assert.equal(value,'granted');assert.equal(calls,3);assert.deepEqual(retries,[1,2]);
});
test('permanent denial has a finite retry budget and non-network failures are not retried',async()=>{
 let calls=0;
 await assert.rejects(retryConnection(async()=>{calls++;throw Error('NSURLErrorDomain -1009');},{delays:[0,0]}));assert.equal(calls,3);
 calls=0;await assert.rejects(retryConnection(async()=>{calls++;throw Error('bad json');},{delays:[0,0]}));assert.equal(calls,1);
 assert(!isConnectionError(Object.assign(Error('cancelled'),{name:'AbortError'})));
});
test('cancellation interrupts backoff without another request',async()=>{
 const controller=new AbortController();let calls=0;
 const work=retryConnection(async()=>{calls++;throw TypeError('Failed to fetch');},{delays:[10000],signal:controller.signal,onRetry:()=>queueMicrotask(()=>controller.abort())});
 await assert.rejects(work,error=>error.name==='AbortError');assert.equal(calls,1);
});
test('fetch retries safe reads only, never repeats writes, and returns HTTP failures unchanged',async()=>{
 const original=global.fetch;
 try{
  let calls=0;global.fetch=async()=>{calls++;if(calls===1)throw TypeError('Network request failed');return new Response('{}',{status:200});};
  assert.equal((await networkFetch('http://localhost/api',{method:'GET'})).status,200);assert.equal(calls,2);
  calls=0;global.fetch=async()=>{calls++;throw TypeError('Network request failed');};
  await assert.rejects(networkFetch('http://localhost/auth/refresh',{method:'POST',body:'{}'}));assert.equal(calls,1);
  calls=0;global.fetch=async()=>{calls++;return new Response('{}',{status:403});};
  assert.equal((await networkFetch('http://localhost/api')).status,403);assert.equal(calls,1);
 }finally{global.fetch=original;}
});
