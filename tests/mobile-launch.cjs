const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const { prepareColdStart, parseReloadHandoff, RELOAD_HANDOFF_KEY } = require('../.local/mobile-core/updates/launch-core.js');
const { UpdateCoordinator } = require('../.local/mobile-core/updates/coordinator.js');
const deferred = () => {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
};

test('boot selects and prepares the new bundle before applying it', async () => {
  const order = [];
  const result = await prepareColdStart({
    enabled: true, restore: async () => { order.push('restore'); return false; },
    prepare: async () => { order.push('download'); }, hasPending: () => true,
    apply: async () => { order.push('apply'); },
  });
  assert.equal(result, 'ready');
  assert.deepEqual(order, ['restore', 'download', 'apply']);
});
test('an update handoff skips another cold-start check', async () => {
  const result = await prepareColdStart({
    enabled: true, restore: async () => true,
    prepare: async () => assert.fail('must not check twice'),
    hasPending: () => assert.fail('must not select twice'), apply: async () => assert.fail(),
  });
  assert.equal(result, 'handoff');
});
test('late boot download caches a pending update without interrupting visible startup content', async () => {
  const download = deferred(); let reloads = 0;
  const manager = new UpdateCoordinator({
    enabled: true, check: async () => ({ isAvailable: true }), fetch: () => download.promise,
    reload: async () => { reloads++; },
  }, () => true);
  const result = await prepareColdStart({
    enabled: true, restore: async () => false,
    prepare: () => manager.check({apply:false}), hasPending: () => manager.hasPendingUpdate,
    apply: () => manager.apply(),
  }, 5);
  assert.equal(result, 'timeout'); assert.equal(reloads, 0);
  download.resolve({isNew:true});
  await manager.check({force:true});
  assert.equal(manager.hasPendingUpdate, true); assert.equal(reloads, 0);
  await manager.apply(); assert.equal(reloads, 1);
});
test('late handoff storage completion cannot start a new boot download', async () => {
  const read = deferred(); let checks = 0;
  assert.equal(await prepareColdStart({
    enabled: true, restore: () => read.promise, prepare: async () => { checks++; },
    hasPending: () => false, apply: async () => assert.fail(),
  }, 5), 'timeout');
  read.resolve(false); await new Promise(resolve => setImmediate(resolve));
  assert.equal(checks, 0);
});
test('offline, disabled updates and a stuck native reload all release the launch gate', async () => {
  const driver = { enabled: true, restore: async () => false, prepare: async () => { throw Error('offline'); }, hasPending: () => true, apply: async () => {} };
  assert.equal(await prepareColdStart(driver), 'failed');
  assert.equal(await prepareColdStart({...driver, enabled:false, restore:async()=>assert.fail()}), 'disabled');
  assert.equal(await prepareColdStart({...driver, prepare:async()=>{}, apply:()=>new Promise(()=>{})},50,5), 'reload-timeout');
});
test('handoffs accept only the expected update/runtime, recent timestamps and bounded string keys', () => {
  const value = { version:1, updateId:'new', runtimeVersion:'runtime', createdAt:1000, shownPopups:['ad-1'] };
  const parse = (v = value, id='new', runtime='runtime', now=1001) => parseReloadHandoff(JSON.stringify(v),id,runtime,now);
  assert.deepEqual(parse(), value);
  assert.equal(parse(value,'different'),null); assert.equal(parse(value,'new','incompatible'),null);
  assert.equal(parse(value,'new','runtime',121001),null); assert.equal(parse(value,'new','runtime',999),null);
  assert.equal(parse({...value, shownPopups:[1]}),null);
  assert.equal(parse({...value, shownPopups:Array(101).fill('ad')}),null);
  assert.equal(parseReloadHandoff('broken','new','runtime'),null);
});

function runtimeHarness(os, store, currentId, latestId, shown = new Set(), metadata, checkError, allowedHeaders = ["X-Juguang-RN-Version", "X-Juguang-RN-Build"]) {
  let checks=0, downloads=0, reloads=0, headers=null, overrideAttempts=0;
  const logs=[];
  const app = {currentState:'active'};
  const source = fs.readFileSync('apps/mobile/src/updates/runtime.ts','utf8');
  const js = ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;
  const exports = {};
  const debugExports={};
  const debugJs=ts.transpileModule(fs.readFileSync('packages/contracts/src/debug-logs.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  vm.runInNewContext(debugJs,{exports:debugExports});
  vm.runInNewContext(js, { exports, console:{info(...args){logs.push(args.join(' '));}}, require(name) {
    if(name==='react-native')return {AppState:app,Platform:{OS:os}};
    if(name==='expo-updates')return {
      isEnabled:true,updateId:currentId,runtimeVersion:'runtime',setUpdateRequestHeadersOverride:value=>{
        overrideAttempts++;
        const declared=new Set(allowedHeaders.map(key=>key.toLowerCase().trim()));
        if(Object.keys(value).some(key=>!declared.has(key.toLowerCase().trim())))
          throw Object.assign(Error("Override keys must be declared in updates.requestHeaders in your app config at build time"),{code:"ERR_UPDATES_RUNTIME_OVERRIDE"});
        headers=value;
      },
      checkForUpdateAsync:async()=>{checks++;if(checkError)throw checkError;return {isAvailable:latestId!==currentId,manifest:{id:latestId,metadata}};},
      fetchUpdateAsync:async()=>{downloads++;return {isNew:true,manifest:{id:latestId,metadata}};},
      reloadAsync:async()=>{reloads++;},
    };
    if(name==='@react-native-async-storage/async-storage')return {
      getItem:async key=>store.get(key)??null,
      setItem:async(key,value)=>{store.set(key,value);},
      removeItem:async key=>{store.delete(key);},
    };
    if(name==='../startup/presentation')return {shownPopups:shown};
    if(name==='./coordinator')return {UpdateCoordinator};
    if(name==='../../config/version.json')return {versionName:'1.0.2',formatVersion:2};
    if(name==='../../config/runtime.json')return {apiOrigin:'http://127.0.0.1:8080',updatesPath:'/api/v1/mobile-updates'};
    if(name==='@juguang/contracts')return debugExports;
    if(name==='./version-policy')return require('../.local/mobile-core/updates/version-policy.js');
    if(name==='../network/retry')return require('../.local/mobile-core/network/retry.js');
    if(name==='./launch-core')return {parseReloadHandoff,RELOAD_HANDOFF_KEY,prepareColdStart:driver=>prepareColdStart(driver,100,5)};
    throw Error(name);
  }});
  return {api:exports,shown,app,logs,headerOverrideAttempts:()=>overrideAttempts,requestHeaders:()=>headers,counts:()=>({checks,downloads,reloads})};
}
for(const os of ['ios','android']) {
  test(os+': boot/foreground reload handoffs are consumed once and preserve SESSION ads only across that reload',async()=>{
    const store = new Map();
    const old = runtimeHarness(os,store,'embedded','new');
    const first = old.api.prepareStartupUpdates();
    assert.equal(first,old.api.prepareStartupUpdates(),'StrictMode must share one launch task');
    await first; assert.deepEqual(old.counts(),{checks:1,downloads:1,reloads:1});
    assert(store.has(RELOAD_HANDOFF_KEY));
    const updated = runtimeHarness(os,store,'new','new');
    await updated.api.prepareStartupUpdates();
    assert.deepEqual(updated.counts(),{checks:0,downloads:0,reloads:0});
    assert.equal(store.has(RELOAD_HANDOFF_KEY),false);
    assert.equal(updated.shown.size,0,'new bundle can show its first ad');
    updated.shown.add('juguang.popup.77.1.install');
    // Another foreground update records the already presented ad.
    const next = runtimeHarness(os,store,'new','newer',updated.shown);
    next.api.setUpdateRoute('/me');
    await next.api.resumeUpdates();
    assert.equal(next.counts().reloads,1);
    const reloaded = runtimeHarness(os,store,'newer','newer');
    await reloaded.api.prepareStartupUpdates();
    assert(reloaded.shown.has('juguang.popup.77.1.install'),'same launch must not show the ad again');
    assert.equal(store.has(RELOAD_HANDOFF_KEY),false);
    const cold = runtimeHarness(os,store,'newer','newer');
    await cold.api.prepareStartupUpdates();
    assert.equal(cold.counts().checks,1);assert.equal(cold.shown.size,0,'real next cold launch remains eligible');
  });
}

test('reload context is restored before revised consent without any update requests',async()=>{
 const store=new Map([[RELOAD_HANDOFF_KEY,JSON.stringify({version:1,updateId:'new',runtimeVersion:'runtime',createdAt:Date.now(),shownPopups:['ad']})]]);
 const runtime=runtimeHarness('ios',store,'new','newer');
 await runtime.api.initializeStartupUpdates();
 assert.equal(store.has(RELOAD_HANDOFF_KEY),false);
 assert(runtime.shown.has('ad'));
 assert.deepEqual(runtime.counts(),{checks:0,downloads:0,reloads:0});
 // Reading or reaccepting revised terms uses this already restored context.
 await runtime.api.prepareStartupUpdates();
 assert.deepEqual(runtime.counts(),{checks:0,downloads:0,reloads:0});
});

test('foreground listener still checks once for each real return and does not create another startup timer',async()=>{
 const source=fs.readFileSync('apps/mobile/src/updates/BackgroundUpdates.tsx','utf8');
 const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;
 for(const os of ['ios','android']){
  const exports={},effects=[];let listener,resumes=0,route=null,applies=0;
  const app={currentState:'active',addEventListener(_,fn){listener=fn;return {remove(){listener=null;}};}};
  vm.runInNewContext(js,{exports,console:{info(){}},setTimeout(){assert.fail('duplicate startup timer');},require(name){
   if(name==='react')return {useEffect:effect=>effects.push(effect)};
   if(name==='react-native')return {AppState:app};
   if(name==='expo-router')return {usePathname:()=>'/me'};
   if(name==='./runtime')return {applyPendingUpdate:()=>{applies++;},resumeUpdates:()=>{resumes++;},setUpdateRoute:value=>{route=value;}};
   throw Error(name);
  }});
  exports.default();const cleanup=effects.map(effect=>effect());assert.equal(route,'/me');assert.equal(resumes,0);assert.equal(applies,1);
  const emit=state=>{app.currentState=state;listener(state);};
  emit('inactive');emit('active');assert.equal(resumes,0);
  emit('background');if(os==='ios')emit('inactive');emit('active');emit('active');assert.equal(resumes,1);
  emit('background');emit('active');assert.equal(resumes,2);
  for(const fn of cleanup)fn?.();assert.equal(listener,null);assert.equal(route,null);
 }
});

test('identical RN version/build with a different native update ID never downloads or reloads',async()=>{
 const runtime=runtimeHarness('ios',new Map(),'embedded','server-upload',new Set(),{versionName:'1.0.2',formatVersion:2});
 await runtime.api.prepareStartupUpdates();
 assert.deepEqual(runtime.counts(),{checks:1,downloads:0,reloads:0});
 assert.deepEqual(JSON.parse(JSON.stringify(runtime.requestHeaders())),{'X-Juguang-RN-Version':'1.0.2','X-Juguang-RN-Build':'2'});
 runtime.api.setUpdateRoute('/me');await runtime.api.resumeUpdates();
 assert.deepEqual(runtime.counts(),{checks:2,downloads:0,reloads:0});
});
test('a newer build of the same versionName remains eligible for download',async()=>{
 const runtime=runtimeHarness('android',new Map(),'embedded','server-upload',new Set(),{versionName:'1.0.2',formatVersion:3});
 await runtime.api.prepareStartupUpdates();assert.deepEqual(runtime.counts(),{checks:1,downloads:1,reloads:1});
});

test('native update results distinguish unchanged ID, same version and confirmed loaded handoff',async()=>{
 const current=runtimeHarness('ios',new Map(),'current','current');
 await current.api.prepareStartupUpdates();
 assert(current.logs.some(line=>line.includes('没有可用的新 RN 包')));
 assert(current.logs.some(line=>line.includes('http://127.0.0.1:8080/api/v1/mobile-updates')));
 const same=runtimeHarness('ios',new Map(),'embedded','uploaded',new Set(),{versionName:'1.0.2',formatVersion:2});
 await same.api.prepareStartupUpdates();assert(same.logs.some(line=>line.includes('版本号和 build 相同')));
 const store=new Map([[RELOAD_HANDOFF_KEY,JSON.stringify({version:1,updateId:'new',runtimeVersion:'runtime',createdAt:Date.now(),shownPopups:[]})]]);
 const loaded=runtimeHarness('ios',store,'new','new');await loaded.api.prepareStartupUpdates();
 assert(loaded.logs.some(line=>line.includes('RN 已加载')));
});

test('native check failure reports a code and sanitized message instead of a silent return',async()=>{
 const error=Object.assign(Error('native check rejected accessToken=do-not-print-this'),{code:'ERR_UPDATES_CHECK'});
 const runtime=runtimeHarness('ios',new Map(),'current','next',new Set(),undefined,error);
 await runtime.api.prepareStartupUpdates();
 const failure=runtime.logs.find(line=>line.includes('更新任务失败'));
 assert(failure);assert(failure.includes('ERR_UPDATES_CHECK'));assert(failure.includes('"stage":"check"'));
 assert(!failure.includes('do-not-print-this'));assert(failure.includes('REDACTED'));
 assert.equal(runtime.counts().reloads,0);
});

for(const os of ['ios','android']) {
 test(os+': a legacy native build without allowed version headers still checks and skips identical RN versions',async()=>{
  const legacy=runtimeHarness(os,new Map(),'embedded','uploaded',new Set(),{versionName:'1.0.2',formatVersion:2},undefined,[]);
  await legacy.api.prepareStartupUpdates();
  assert.deepEqual(legacy.counts(),{checks:1,downloads:0,reloads:0});
  assert(legacy.logs.some(line=>line.includes('原生版本请求头不可覆盖')));
  assert(legacy.logs.some(line=>line.includes('版本号和 build 相同')));
  assert(!legacy.logs.some(line=>line.includes('更新任务失败')));
  legacy.api.setUpdateRoute('/me');await legacy.api.resumeUpdates();
  assert.equal(legacy.headerOverrideAttempts(),1,'legacy header override is not retried on every foreground event');
  assert.deepEqual(legacy.counts(),{checks:2,downloads:0,reloads:0});
 });
 test(os+': legacy header rejection does not block downloading a newer RN build',async()=>{
  const legacy=runtimeHarness(os,new Map(),'embedded','uploaded',new Set(),{versionName:'1.0.3',formatVersion:3},undefined,[]);
  await legacy.api.prepareStartupUpdates();
  assert.deepEqual(legacy.counts(),{checks:1,downloads:1,reloads:1});
  assert(legacy.logs.some(line=>line.includes('发现可用的新 RN 包')));
 });
}
test('build config declares only the expected version header keys with current source versions',()=>{
 const config=require('../apps/mobile/app.config.js')();
 const release=JSON.parse(fs.readFileSync('apps/mobile/config/version.json','utf8'));
 assert.equal(config.updates.requestHeaders['X-Juguang-RN-Version'],release.versionName);
 assert.equal(config.updates.requestHeaders['X-Juguang-RN-Build'],String(release.formatVersion));
 assert.notEqual(config.updates.disableAntiBrickingMeasures,true);
});
