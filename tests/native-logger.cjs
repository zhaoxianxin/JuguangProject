const {test}=require('node:test'), assert=require('node:assert/strict'), vm=require('node:vm'),fs=require('node:fs'),ts=require('typescript');
const helpers=require('../.local/token-compiled/index.js');
const source=ts.transpileModule(fs.readFileSync('apps/mobile/src/nativeLogger.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
function harness(dev,platform='ios',available=true,nativeDebug=false){
 const native=[],original=[];let resolutions=0;
 const console=Object.fromEntries(['log','info','warn','error','debug'].map(level=>[level,(...args)=>original.push({level,args})]));
 const context=vm.createContext({__DEV__:dev,console,require:name=>name==='react-native'?{Platform:{OS:platform}}:name==='expo'?{requireOptionalNativeModule:()=>{resolutions++;return available?{isDebugBuild:nativeDebug,write:(level,message)=>native.push({level,message})}:null;}}:helpers});
 const load=()=>{context.module={exports:{}};vm.runInContext('(function(require,module,exports){'+source+'})(require,module,module.exports)',context);return context.module.exports;};
 return {context,native,original,load,resolutions:()=>resolutions};
}
test('iOS and Android forwarding survives Fast Refresh without duplicate wrappers',()=>{
 for(const platform of ['ios','android']){const h=harness(true,platform);h.load();const latest=h.load();h.native.length=0;h.original.length=0;
 h.context.console.log({accessToken:'short-sensitive',phone:'19900000001',data:{code:'123456',title:'visible'}});
 assert.equal(h.native.length,1);assert.equal(h.original.length,1);assert.ok(!h.native[0].message.includes('short-sensitive'));assert.ok(!h.native[0].message.includes('123456'));assert.ok(h.native[0].message.includes('visible'));
 h.native.length=0;latest.networkLog({phase:'response',id:4,method:'GET',url:'/feed',status:200,durationMs:12,body:'{"code":"OK","data":{"title":"body value"}}'});
 assert.ok(h.native[0].message.includes('body value'));assert.ok(h.native[0].message.includes('[API #4] body:'));
 }
});
test('Release disables console interception and native output',()=>{
 const h=harness(false);const original=h.context.console.log;const logger=h.load();logger.networkLog({phase:'request',id:1,method:'GET',url:'/feed'});h.context.console.log('normal');assert.equal(h.resolutions(),1);assert.equal(h.native.length,0);assert.equal(h.context.console.log,original);
});
test('old installed binary without the module preserves regular console behavior',()=>{
 const h=harness(true,'ios',false);const logger=h.load();h.original.length=0;logger.networkLog({phase:'request',id:1,method:'GET',url:'/feed'});assert.equal(h.native.length,0);assert.equal(h.original.length,1);
});
test('web uses its browser console without a native-module rebuild warning',()=>{
 const h=harness(true,'web');const original=h.context.console.log;const logger=h.load();assert.equal(h.resolutions(),0);assert.equal(h.original.length,0);logger.networkLog({phase:'request',id:1,method:'GET',url:'/feed'});assert.equal(h.original.length,1);assert.equal(h.context.console.log,original);
});

test('an embedded non-dev JS bundle still logs through a native Debug binary',()=>{
 const h=harness(false,'android',true,true);const logger=h.load();h.native.length=0;
 logger.networkLog({phase:'response',id:9,method:'GET',url:'/feed',status:200,body:'{"data":"visible"}'});
 assert.ok(h.native[0].message.includes('visible'));
});

test('store login and purchase proofs are redacted by field name',()=>{
 const h=harness(true,'ios');h.load();h.native.length=0;
 h.context.console.log({identityToken:'short-id',purchaseToken:'short-purchase',proof:'short-proof',signedPayload:'short-payload',nonce:'short-nonce',productId:'visible-product'});
 assert.equal(h.native.length,1);for(const secret of ['short-id','short-purchase','short-proof','short-payload','short-nonce'])assert.ok(!h.native[0].message.includes(secret));assert.ok(h.native[0].message.includes('visible-product'));
});

test("feedback content and internal notes stay out of API logs",()=>{
 const text=helpers.logBody({items:[{id:"1",description:"private body",reply:"private answer",status:"RESOLVED"},{description:"private pending",reply:null},{resolution:"internal only",user_reply:"hidden"}]});
 assert.doesNotMatch(text,/private|internal only|hidden/);
 assert.match(text,/RESOLVED/);
 assert.match(helpers.logBody({description:"plot summary"}),/plot summary/);
});

test('community text and pairing codes are not copied to device logs',()=>{
 const text=helpers.logBody({pairingCode:"84612590",items:[{kind:"DANMAKU",body:"private text"},{kind:"COMMENT",body:"user text"}]});
 assert.doesNotMatch(text,/84612590|private text|user text/);
 assert.match(text,/DANMAKU/);
});
