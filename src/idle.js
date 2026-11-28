export const IDLE_LIMIT_MS = 30 * 60 * 1000;

export function createIdleSession({
  host = window,
  clock = Date.now,
  storage = window.localStorage,
  namespace = 'flow-studio-v2',
  limit = IDLE_LIMIT_MS,
} = {}) {
  const key = namespace + ':activity';
  let activeUser = null;
  let timer;
  let current;
  let onExpire = () => {};
  const input = ['pointerdown', 'keydown', 'wheel', 'touchstart'];
  const listeners = {passive:true};

  function read(){
    try {
      const value = JSON.parse(storage.getItem(key));
      if(value && typeof value.at === 'number' && typeof value.user === 'string') return value;
    } catch {}
    return current;
  }
  function write(value){
    current=value;
    try{storage.setItem(key,JSON.stringify(value));}catch{}
  }
  function pause(){
    activeUser=null;
    host.clearTimeout(timer);
  }
  function invalidate(){
    const user=activeUser||read()?.user;
    if(user)write({user,at:clock(),expired:true});
    pause();
  }
  function expire(){
    invalidate();
    Promise.resolve(onExpire()).catch(()=>{});
  }
  function check(){
    if(!activeUser)return false;
    const latest=read();
    if(!latest||latest.user!==activeUser||latest.expired||clock()-latest.at>=limit){expire();return false;}
    host.clearTimeout(timer);
    timer=host.setTimeout(check,Math.max(0,latest.at+limit-clock()));
    return true;
  }
  function onActivity(){
    if(!check())return;
    const latest=read();
    // Limit cross-tab writes during continuous scrolling.
    if(clock()-latest.at<1000)return;
    write({user:activeUser,at:clock(),expired:false});
    check();
  }
  function onStorage(event){
    if(event.key!==key||!activeUser)return;
    const latest=read();
    if(latest&&latest.user===activeUser&&!latest.expired){current=latest;check();}
    else {
      // A different tab already ended this session. Avoid echoing expiry writes.
      pause();
      Promise.resolve(onExpire()).catch(()=>{});
    }
  }
  for(const event of input)host.addEventListener(event,onActivity,listeners);
  host.addEventListener('focus',check);
  host.addEventListener('pageshow',check);
  host.document?.addEventListener('visibilitychange',check);
  host.addEventListener('storage',onStorage);
  return {
    setExpiryHandler(handler){onExpire=handler;},
    begin(user){write({user,at:clock(),expired:false});activeUser=user;check();},
    accept(user){
      const latest=read();
      if(!latest||latest.user!==user){this.begin(user);return true;}
      activeUser=user;
      return check();
    },
    invalidate,pause,
    dispose(){
      pause();
      for(const event of input)host.removeEventListener(event,onActivity,listeners);
      host.removeEventListener('focus',check);
      host.removeEventListener('pageshow',check);
      host.document?.removeEventListener('visibilitychange',check);
      host.removeEventListener('storage',onStorage);
    }
  };
}
