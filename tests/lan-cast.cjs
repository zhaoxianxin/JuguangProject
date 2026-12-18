const { test } = require('node:test');
const assert = require('node:assert/strict');
const { LanSession } = require('../.local/lan-cast-tests/lan-session.js');
const device = { id:'tv1',name:'客厅小米电视',manufacturer:'Xiaomi',model:'TV',address:'192.168.1.10' };
const first = {id:'1',episodeId:'10',episodeNo:1,title:'测试',durationMs:10000,positionMs:0,mediaUrl:'http://192.168.1.2/first',ended:false};
function fixture() {
 const calls=[],changes=[];let remote={state:'PLAYING',positionMs:2000,durationMs:10000};
 let grant={...first};
 const transport={discover:async()=>[device],stopDiscovery(){},connect:async(...args)=>calls.push(['connect',...args]),command:async(...args)=>calls.push(['command',...args]),status:async()=>remote};
 const api=async(path,body,method)=>{
  calls.push(['api',path,body,method]);
  if(path.endsWith('/next'))grant={...grant,episodeId:'11',episodeNo:2,positionMs:0,mediaUrl:'http://192.168.1.2/second'};
  if(path.endsWith('/pulse'))grant={...grant,positionMs:body.positionMs};
  return {...grant};
 };
 const session=new LanSession(transport,api,v=>changes.push(v));
 return {session,transport,api,calls,changes,setRemote:v=>remote=v};
}
test('late grant is revoked without handing video to a closed renderer',async()=>{
 let resolve;const calls=[];
 const transport={command:async()=>{},connect:async()=>calls.push('connect')};
 const api=async(path,body,method)=>{if(method==='DELETE'){calls.push('revoke');return;}return new Promise(r=>resolve=r);};
 const session=new LanSession(transport,api,()=>{});
 const connecting=session.connect(device,'sid',0,true);
 await new Promise(r=>setImmediate(r));await session.disconnect();resolve({...first});await connecting;
 assert.deepEqual(calls,['revoke']);assert.equal(session.current,null);
});
test('end detection advances the same TV once without discovery or pairing',async()=>{
 const f=fixture();await f.session.connect(device,'sid',0,true);
 f.setRemote({state:'PLAYING',positionMs:9000});await f.session.poll();
 f.setRemote({state:'STOPPED',positionMs:0});await f.session.poll();
 assert.equal(f.session.current.grant.episodeId,'11');
 assert.equal(f.calls.filter(x=>x[1]?.endsWith?.('/next')).length,1);
 assert.equal(f.calls.filter(x=>x[0]==='connect').length,2);
 f.setRemote({state:'TRANSITIONING',positionMs:0});await f.session.poll();
 assert.equal(f.calls.filter(x=>x[1]?.endsWith?.('/next')).length,1);
});
test('a paused TV does not trigger next episode',async()=>{
 const f=fixture();await f.session.connect(device,'sid',0,true);
 f.setRemote({state:'PLAYING',positionMs:9500});await f.session.poll();
 f.setRemote({state:'PAUSED_PLAYBACK',positionMs:9500});await f.session.poll();
 assert.equal(f.calls.some(x=>x[1]?.endsWith?.('/next')),false);
});
test('failed handoff stops the device and revokes the grant',async()=>{
 const f=fixture();f.transport.connect=async()=>{throw Error('unreachable');};
 await assert.rejects(f.session.connect(device,'sid',0,true),/unreachable/);
 assert.equal(f.session.current,null);
 assert.ok(f.calls.some(x=>x[0]==='command'&&x[2]==='STOP'));
 assert.ok(f.calls.some(x=>x[3]==='DELETE'));
});
test('manual TV content changes revoke our grant without stopping the new content',async()=>{
 const f=fixture();await f.session.connect(device,'sid',0,true);
 f.setRemote({state:'PLAYING',positionMs:0,mediaUrl:'http://other-content'});
 await assert.rejects(f.session.poll(),/其他内容/);
 assert.equal(f.session.current,null);
 assert.equal(f.calls.some(x=>x[0]==='command'&&x[2]==='STOP'),false);
});
test('remote commands wait for a current poll instead of silently dropping a click',async()=>{
 const f=fixture();await f.session.connect(device,'sid',0,true);
 let resolve;f.transport.status=()=>new Promise(r=>resolve=r);
 const poll=f.session.poll();const command=f.session.command('PAUSE');
 resolve({state:'PLAYING',positionMs:4000});await poll;await command;
 assert.ok(f.calls.some(x=>x[0]==='command'&&x[2]==='PAUSE'));
 assert.equal(f.session.current.paused,true);
});
