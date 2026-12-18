const {test}=require('node:test');
const assert=require('node:assert/strict');
const {CatalogCache}=require('../.local/mobile-core/data/cache-core.js');
const {UpdateCoordinator}=require('../.local/mobile-core/updates/coordinator.js');
const storage=()=>{const data=new Map();return {data,getItem:async k=>data.get(k)??null,setItem:async(k,v)=>{data.set(k,v);}};};
test('public cache persists across instances, isolates service origins, and never saves private data',async()=>{
 const s=storage();const a=new CatalogCache(s,'http://127.0.0.1:8080',1);
 await a.put('/feed',{items:[{id:'1',title:'cached'}]});await a.put('/me/history',{items:[{phone:'private'}]});
 const b=new CatalogCache(s,'http://127.0.0.1:8080',1);
 assert.equal((await b.read('/feed')).data.items[0].title,'cached');
 assert.equal(await b.read('/me/history'),undefined);assert.ok(![...s.data.values()].join().includes('private'));
 assert.equal(await new CatalogCache(s,'https://future.example',1).read('/feed'),undefined);
});
test('concurrent writes preserve all public lists and stale/corrupt cache is ignored',async()=>{
 const s=storage();let now=100000;const a=new CatalogCache(s,'origin',1,()=>now);
 await Promise.all([a.put('/feed',{items:[]}),a.put('/categories',[{id:'2',name:'分类'}]),a.put('/operations',[])]);
 const b=new CatalogCache(s,'origin',1,()=>now);assert.equal((await b.read('/categories')).data[0].name,'分类');
 now+=25*60*60*1000;assert.equal(await b.read('/feed'),undefined);
 s.data.set(a.key,'broken JSON');assert.equal(await new CatalogCache(s,'origin',1).read('/feed'),undefined);
});
test('storage failure cannot reject a successful catalog update',async()=>{
 const a=new CatalogCache({getItem:async()=>{throw Error('disk');},setItem:async()=>{throw Error('full');}},'origin',1);
 await a.put('/feed',{items:[{id:'ok'}]});assert.equal(a.peek('/feed').data.items[0].id,'ok');
});
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
test('update download is single-flight, does not reload early, and defers player/form refresh',async()=>{
 const download=deferred();let checks=0,fetches=0,reloads=0,safe=false;
 const coordinator=new UpdateCoordinator({enabled:true,check:async()=>{checks++;return {isAvailable:true};},fetch:()=>{fetches++;return download.promise;},reload:async()=>{reloads++;}},()=>safe);
 const first=coordinator.check();assert.equal(coordinator.check(),first);
 await Promise.resolve();assert.equal(checks,1);assert.equal(fetches,1);assert.equal(reloads,0);
 download.resolve({isNew:true});await first;assert.equal(reloads,0);
 safe=true;await coordinator.apply();await coordinator.apply();assert.equal(reloads,1);
});
test('offline or partial updates never reload or prevent the current app from continuing',async()=>{
 let reloads=0;
 const c=new UpdateCoordinator({enabled:true,check:async()=>({isAvailable:true}),fetch:async()=>{throw Error('offline');},reload:async()=>{reloads++;}},()=>true);
 await c.check();assert.equal(reloads,0);
 const disabled=new UpdateCoordinator({enabled:false,check:async()=>{throw Error('should not run');},fetch:async()=>({isNew:true}),reload:async()=>{}},()=>true);
 await disabled.check();
});
test('background checks are throttled and retry after the interval',async()=>{
 let now=1000,checks=0;
 const c=new UpdateCoordinator({enabled:true,check:async()=>{checks++;return {isAvailable:false};},fetch:async()=>({isNew:false}),reload:async()=>{}},()=>true,()=>now);
 await c.check();await c.check();assert.equal(checks,1);now+=300001;await c.check();assert.equal(checks,2);
});

test('foreground check discovers a release published inside the startup throttle window',async()=>{
 let now=1000,available=false,checks=0,fetches=0,reloads=0;
 const c=new UpdateCoordinator({enabled:true,check:async()=>{checks++;return {isAvailable:available};},fetch:async()=>{fetches++;return {isNew:true};},reload:async()=>{reloads++;}},()=>true,()=>now);
 await c.check();assert.equal(checks,1);
 now+=1000;available=true;
 await c.check();assert.equal(checks,1);
 await c.check({force:true});
 assert.equal(checks,2);assert.equal(fetches,1);assert.equal(reloads,1);
});
test('foreground checks still share an in-flight check and wait for a complete download',async()=>{
 const check=deferred(),download=deferred();let checks=0,fetches=0,reloads=0;
 const c=new UpdateCoordinator({enabled:true,check:()=>{checks++;return check.promise;},fetch:()=>{fetches++;return download.promise;},reload:async()=>{reloads++;}},()=>true);
 const initial=c.check();assert.equal(c.check({force:true}),initial);assert.equal(checks,1);
 check.resolve({isAvailable:true});await Promise.resolve();
 assert.equal(fetches,1);assert.equal(reloads,0);
 assert.equal(c.check({force:true}),initial);
 download.resolve({isNew:true});await initial;
 assert.equal(fetches,1);assert.equal(reloads,1);
});
test('returning to foreground applies a pending update only after reaching a safe route',async()=>{
 let active=false,safe=false,checks=0,reloads=0;
 const c=new UpdateCoordinator({enabled:true,check:async()=>{checks++;return {isAvailable:true};},fetch:async()=>({isNew:true}),reload:async()=>{reloads++;}},()=>active&&safe);
 await c.check();assert.equal(reloads,0);
 active=true;await c.check({force:true});assert.equal(reloads,0);
 safe=true;await c.check({force:true});assert.equal(reloads,1);assert.equal(checks,1);
});
test('a quick foreground transition retries after an offline startup check',async()=>{
 let online=false,checks=0;
 const c=new UpdateCoordinator({enabled:true,check:async()=>{checks++;if(!online)throw Error('offline');return {isAvailable:false};},fetch:async()=>({isNew:false}),reload:async()=>{}},()=>true,()=>1000);
 await c.check();online=true;await c.check({force:true});assert.equal(checks,2);
});

test('cancelled reload can retry on the next foreground without fetching again',async()=>{
 let reloads=0;
 const c=new UpdateCoordinator({enabled:true,check:async()=>({isAvailable:true}),fetch:async()=>({isNew:true}),reload:async()=>{reloads++;if(reloads===1)throw Error('backgrounded during handoff');}},()=>true);
 await c.check();assert.equal(reloads,1);await c.apply();assert.equal(reloads,2);
});

test('update traces explain disabled, unavailable, shared and failed checks',async()=>{
 const events=[];
 const noUpdate=new UpdateCoordinator({enabled:true,check:async()=>({isAvailable:false,reason:'noUpdateAvailableOnServer'}),fetch:async()=>assert.fail(),reload:async()=>assert.fail()},()=>true,Date.now,event=>events.push(event));
 await noUpdate.check();assert.deepEqual(events.map(x=>x.event),['check-start','check-complete']);
 assert.equal(events.at(-1).reason,'noUpdateAvailableOnServer');
 events.length=0;
 const failure=Object.assign(Error('native check rejected'),{code:'ERR_UPDATES_CHECK'});
 const failed=new UpdateCoordinator({enabled:true,check:async()=>{throw failure;},fetch:async()=>assert.fail(),reload:async()=>assert.fail()},()=>true,Date.now,event=>events.push(event));
 await failed.check();assert.equal(events.at(-1).event,'failed');assert.equal(events.at(-1).stage,'check');assert.equal(events.at(-1).error,failure);
 events.length=0;
 const off=new UpdateCoordinator({enabled:false,check:async()=>assert.fail(),fetch:async()=>assert.fail(),reload:async()=>assert.fail()},()=>true,Date.now,event=>events.push(event));
 await off.check();assert.equal(events[0].event,'disabled');
 const check=deferred();events.length=0;
 const shared=new UpdateCoordinator({enabled:true,check:()=>check.promise,fetch:async()=>assert.fail(),reload:async()=>assert.fail()},()=>true,Date.now,event=>events.push(event));
 const first=shared.check();shared.check({force:true});assert(events.some(x=>x.event==='joined'));check.resolve({isAvailable:false});await first;
});
test('update traces distinguish cached, deferred, reload requested and reload failure; broken reporters are harmless',async()=>{
 const events=[];let safe=false;
 const driver={enabled:true,check:async()=>({isAvailable:true}),fetch:async()=>({isNew:true}),reload:async()=>{}};
 const c=new UpdateCoordinator(driver,()=>safe,Date.now,event=>events.push(event));
 await c.check();assert(events.some(x=>x.event==='download-complete'));assert(events.some(x=>x.event==='deferred'));
 safe=true;await c.apply();assert(events.some(x=>x.event==='reload-requested'));
 assert(!events.some(x=>x.event==='updated-successfully'),'native reload request cannot prove the new JS has loaded');
 const broken=new UpdateCoordinator(driver,()=>true,Date.now,()=>{throw Error('broken logger');});await broken.check();
 const failures=[];const fail=new UpdateCoordinator({...driver,reload:async()=>{throw Error('native reload failed');}},()=>true,Date.now,event=>failures.push(event));
 await fail.check();assert.equal(failures.at(-1).event,'failed');assert.equal(failures.at(-1).stage,'reload');
});

test('slow native checks emit a waiting notice and clear the timer after completion',async()=>{
 const fs=require('node:fs'),vm=require('node:vm');const exports={};
 const timers=new Map();let nextTimer=0,now=0;const events=[];
 vm.runInNewContext(fs.readFileSync(require.resolve('../.local/mobile-core/updates/coordinator.js'),'utf8'),{
  exports,setTimeout(fn){const id=++nextTimer;timers.set(id,fn);return id;},clearTimeout(id){timers.delete(id);},
 });
 const check=deferred();
 const c=new exports.UpdateCoordinator({enabled:true,check:()=>check.promise,fetch:async()=>assert.fail(),reload:async()=>assert.fail()},()=>true,()=>now,event=>events.push(event));
 const work=c.check();assert.equal(timers.size,1);now=10000;
 [...timers.values()][0]();assert.equal(events.at(-1).event,'waiting');assert.equal(events.at(-1).stage,'check');assert.equal(events.at(-1).elapsedMs,10000);
 check.resolve({isAvailable:false});await work;
 assert.equal(timers.size,0);assert.equal(events.at(-1).event,'check-complete');
});
