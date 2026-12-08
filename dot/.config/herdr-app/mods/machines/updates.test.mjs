import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = (await readFile(new URL('./updates.js', import.meta.url), 'utf8'))
  .replace(/^import .*;\n/gm, '')
  .replace('const JOBS =', 'const {shared,setShared,hc,run,appHome,exec,readTextFile,openOverlay,closeOverlay,div,h_flex,v_flex,svg,theme,updates,layout,settings,iconButton,primaryButton,spinner,textButton}=globalThis.updateTest;\nconst JOBS =');
async function fixture(hc, home = 'C:\\config') {
  const state = { 'machines.hosts': [{host:'board', name:'remote'}], 'machines.update': {machines:'first\nsecond'} };
  const ids = [], overlays = [];
  const element = () => new Proxy({}, {get: (_, key) => (...args) => {
    if (key === 'id') ids.push(args[0]);
    if (key === 'when' && args[0]) args[1](element());
    return element();
  }});
  globalThis.updateTest = {
    div: element, h_flex: element, v_flex: element, svg: element, layout:()=>null, settings:()=>({}),
    iconButton: element, primaryButton: element, spinner: element, textButton: element, theme:()=>({}), updates:()=>({app:{}}),
    openOverlay: spec=>{overlays.push(spec);return 'replacement';}, closeOverlay: id=>overlays.push({closed:id}),
    ran: [], run: (...a)=>globalThis.updateTest.ran.push(a),
    shared:k=>state[k], setShared:(k,v)=>state[k]=v, hc,
    appHome:()=> home, exec:async(cmd)=>({code:0,stdout:cmd==='bash'?'0':'{"outdated":[]}'}), readTextFile:async()=> 'probe' };
  const m = await import('data:text/javascript;base64,' + Buffer.from(source + `\n// ${Math.random()}`).toString('base64'));
  const monitor = new m.UpdateMonitor(); monitor.at=Date.now();
  return {m, monitor, state, ids, overlays};
}
test('global Updates remains visible without pending updates or previous jobs', async()=> {
  const {m,state,ids}=await fixture(async()=>({code:0,stdout:'{}'}));
  state['machines.hosts']=[];
  m.footerView();
  assert.ok(ids.includes('global-updates'));
});
test('retry replaces the displayed console before retiring the old terminal', async()=> {
  const calls=[];
  const {m,monitor,state,overlays}=await fixture(async args=>{
    calls.push(args);
    return {code:0,stdout:'{"address":"remote/new"}'};
  });
  state['machines.update-jobs']={board:{state:'failed',address:'remote/old'}};
  state['machines.update-window']='old-window';
  await monitor.start('board');
  assert.deepEqual(calls.map(c=>c[0]),['run']);
  const tasks=[];
  const cx={spawn:fn=>tasks.push(fn())};
  m.presentUpdates(cx); // replace the window in place (same key, no close), then retire the old console
  await Promise.all(tasks);
  assert.equal(overlays.length,1);
  assert.equal(overlays[0].key,'machine-updates');
  assert.equal(overlays[0].layout.children[1].content.terminal,'remote/new');
  assert.deepEqual(calls.slice(1),[['kill','remote/old'],['rm','remote/old']]);
});
test('update-all queues machines once, preserving existing requests', async()=> {
  const {m,state}=await fixture(async()=>({code:0,stdout:'{}'}));
  m.requestUpdate(['board','board2']);
  m.requestUpdate(['board']);
  assert.deepEqual(state['machines.update-requests'],['board','board2']);
});
test('starts an isolated fail-fast shell and suppresses duplicate updates', async()=> {
  const calls=[];
  const {monitor,state}=await fixture(async args=>{calls.push(args);return {code:0,stdout:'{"address":"remote/t1"}'};});
  await monitor.start('board'); await monitor.start('board');
  assert.equal(calls.length,1);
  assert.ok(calls[0].includes('--no-parent'));
  assert.match(calls[0].at(-1), /bash -e -c/);
  assert.match(calls[0].at(-1), /first\nsecond/);
  assert.match(calls[0].at(-1), /exec bash -l/);
  assert.equal(state['machines.update-jobs'].board.state,'running');
});
test('completion reports real exit code and immediately probes, success and failure', async()=> {
  for(const code of [0,1]) {
    const {monitor,state}=await fixture(async()=>({code:0,stdout:JSON.stringify({state:'finished',exit_code:code})}));
    state['machines.update-jobs']={board:{state:'running',address:'remote/t1'}};
    await monitor.tick();
    assert.equal(state['machines.update-jobs'].board.state,code===0?'done':'failed');
    assert.deepEqual(state['machines.reports'].board.report.outdated,[]);
  }
});
test('a live retained shell uses the recorded result rather than waiting for its exit', async()=> {
  const {monitor,state}=await fixture(async()=>({code:0,stdout:'{"state":"live"}'}));
  state['machines.update-jobs']={board:{state:'running',address:'remote/t1',result:'12345'}};
  await monitor.tick();
  assert.equal(state['machines.update-jobs'].board.state,'done');
  assert.deepEqual(state['machines.reports'].board.report.outdated,[]);
});
test('unresolved remotes can neither update nor probe locally', async()=> {
  let calls=0;
  const {monitor,state}=await fixture(async()=>{calls++;return {code:0,stdout:'{}'};});
  state['machines.hosts']=[{host:'board',name:null,local:false}];
  await monitor.start('board');
  await monitor.probe(state['machines.hosts'][0]);
  assert.equal(calls,0);
  assert.equal(state['machines.update-jobs'].board.state,'failed');
  assert.equal(state['machines.reports'],undefined);
});
test('Update all starts every handled machine at once; this computer is never one of them', async()=> {
  const starts=[];
  const {monitor,state,m}=await fixture(async args=>{
    if(args[0]==='run') {starts.push(args);return {code:0,stdout:'{"address":"test/t1"}'};}
    return {code:0,stdout:'{"state":"live"}'};
  });
  state['machines.hosts'].push({host:'board2',name:'remote2'});
  m.requestUpdate(['board','board2']);
  await monitor.tick();
  assert.deepEqual(starts.map(a=>a[a.indexOf('--on')+1]),['remote','remote2']);
  assert.ok(starts.every(a=>a.includes('--on')));
  assert.deepEqual(m.updateHosts().map(h=>h.host),['board','board2']);
});
test('launch errors leave a retryable failure, never a false success', async()=> {
  const {monitor,state}=await fixture(async()=>({code:1,stderr:'connection refused'}));
  await monitor.start('board');
  assert.equal(state['machines.update-jobs'].board.state,'failed');
  assert.match(state['machines.update-jobs'].board.error,/connection refused/);
});
test('switching console replaces the window under one key, never closing it first', async()=> {
  const {m,state,overlays}=await fixture(async()=>({code:0,stdout:'{}'}));
  state['machines.update-jobs']={a:{state:'done',address:'remote/a'},b:{state:'failed',address:'remote/b'}};
  m.openUpdates('a'); m.presentUpdates({spawn(){}});
  m.openUpdates('b'); m.presentUpdates({spawn(){}});
  assert.deepEqual(overlays.map(o=>[o.key,o.layout.children[1].content.terminal]),[['machine-updates','remote/a'],['machine-updates','remote/b']]);
  assert.equal(state['machines.update-selected'],'b');
});
test('jobs of machines no longer handled lose their tab and their shell', async()=> {
  const calls=[];
  const {m,monitor,state,overlays}=await fixture(async args=>{calls.push(args);return {code:0,stdout:'{"state":"live"}'};});
  state['machines.update-jobs']={laptop:{state:'failed',code:1,address:'wsl/t1'},board:{state:'done',code:0,address:'remote/t2'}};
  state['machines.update-selected']='laptop'; state['machines.update-window']='w1';
  await monitor.tick();
  assert.deepEqual(Object.keys(state['machines.update-jobs']),['board']);
  const tasks=[]; m.presentUpdates({spawn:fn=>tasks.push(fn())}); await Promise.all(tasks);
  assert.equal(overlays.at(-1).layout.children[1].content.mod,'machines'); // no console of the dropped laptop
  assert.deepEqual(calls.filter(c=>c[1]==='wsl/t1').map(c=>c[0]),['kill','rm']);
});
test('no machine list yet keeps every job', async()=> {
  const {monitor,state}=await fixture(async()=>({code:0,stdout:'{"state":"live"}'}));
  state['machines.hosts']=[];
  state['machines.update-jobs']={board:{state:'done',code:0,address:'remote/t2'}};
  await monitor.tick();
  assert.deepEqual(Object.keys(state['machines.update-jobs']),['board']);
});
