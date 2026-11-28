import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createIdleSession, IDLE_LIMIT_MS} from '../src/idle.js';

function setup(shared=new Map()){
  let now=1000, sequence=0;
  const timers=new Map(), events=new EventTarget();
  const storage={
    getItem:key=>shared.get(key)??null,
    setItem:(key,value)=>shared.set(key,value)
  };
  const host={
    addEventListener:(...args)=>events.addEventListener(...args),
    removeEventListener:(...args)=>events.removeEventListener(...args),
    document:new EventTarget(),
    setTimeout(fn,ms){timers.set(++sequence,{fn,time:now+ms});return sequence;},
    clearTimeout(id){timers.delete(id);}
  };
  const idle=createIdleSession({host,storage,clock:()=>now,namespace:'test'});
  let expired=0;
  idle.setExpiryHandler(()=>{expired++;});
  return {
    idle,host,storage,get expired(){return expired;},
    move:n=>{now+=n;},
    fire(type){events.dispatchEvent(new Event(type));},
    tick(){
      for(const [id,t] of [...timers.entries()])if(t.time<=now){timers.delete(id);t.fn();}
    },
    storageEvent(){events.dispatchEvent(Object.assign(new Event('storage'),{key:'test:activity'}));}
  };
}

test('expires at the 30-minute boundary',()=>{
  const a=setup();a.idle.begin('member');
  a.move(IDLE_LIMIT_MS-1);a.tick();assert.equal(a.expired,0);
  a.move(1);a.tick();assert.equal(a.expired,1);
});

test('keyboard activity restarts the idle timeout',()=>{
  const a=setup();a.idle.begin('member');
  a.move(IDLE_LIMIT_MS-2000);a.fire('keydown');
  a.move(2000);a.tick();assert.equal(a.expired,0);
  a.move(IDLE_LIMIT_MS-2000);a.tick();assert.equal(a.expired,1);
});

test('a wake event expires a suspended tab before processing activity',()=>{
  const a=setup();a.idle.begin('member');
  a.move(IDLE_LIMIT_MS+1000);
  a.fire('focus');a.fire('pointerdown');
  assert.equal(a.expired,1);
});

test('an expired stored session cannot resume after reload',()=>{
  const a=setup();a.idle.begin('member');a.move(IDLE_LIMIT_MS);
  a.idle.pause();assert.equal(a.idle.accept('member'),false);
  a.idle.begin('member');assert.equal(a.idle.accept('member'),true);
});

test('tabs share activity and a manual sign-out propagates',()=>{
  const store=new Map(),a=setup(store),b=setup(store);
  a.idle.begin('member');assert.equal(b.idle.accept('member'),true);
  a.move(60000);b.move(60000);b.fire('pointerdown');a.storageEvent();
  a.move(IDLE_LIMIT_MS-60000);a.tick();assert.equal(a.expired,0);
  b.idle.invalidate();a.storageEvent();assert.equal(a.expired,1);
});

test('elapsed time is checked even if browser storage is unavailable',()=>{
  const a=setup();
  a.storage.getItem=()=>{throw Error('blocked');};
  a.storage.setItem=()=>{throw Error('blocked');};
  a.idle.begin('member');a.move(IDLE_LIMIT_MS);a.tick();assert.equal(a.expired,1);
});
