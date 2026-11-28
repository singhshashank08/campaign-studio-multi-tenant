import {createClient} from '@supabase/supabase-js';

const url = (import.meta.env.VITE_SUPABASE_URL || '').trim();
const key = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || '').trim();
const storageKey = 'flow-studio-v2:' + url + ':auth';
let client = null;
let persistentStorage;
try{persistentStorage=window.localStorage;}catch{}
// Guard against an older refresh rewriting a locally cleared session when a sign-out fails.
let allowWrites = true;
let canPersist=false;
try{
  persistentStorage?.setItem(storageKey+':probe','1');
  persistentStorage?.removeItem(storageKey+':probe');
  canPersist=Boolean(persistentStorage);
}catch{}
const transientStorage=new Map();
const storage = {
  getItem(name){return canPersist?persistentStorage.getItem(name):transientStorage.get(name)??null;},
  setItem(name,value){
    if(!allowWrites)return;
    if(canPersist)persistentStorage.setItem(name,value);
    else transientStorage.set(name,value);
  },
  removeItem(name){
    if(canPersist)persistentStorage.removeItem(name);
    else transientStorage.delete(name);
  }
};
if(/^https:\/\//i.test(url)&&key){
  try{client=createClient(url,key,{auth:{storageKey,storage}});}catch{}
}
let endPromise;
function endSession(){
  if(!client)return Promise.resolve();
  if(endPromise)return endPromise;
  allowWrites=false;
  const clearLocal=()=>{
    storage.removeItem(storageKey);
    storage.removeItem(storageKey+'-code-verifier');
    storage.removeItem(storageKey+'-user');
  };
  // Try to revoke the session while its access token is still available.
  // Clear local credentials immediately if the endpoint cannot respond promptly.
  const deadline=setTimeout(clearLocal,5000);
  endPromise=client.auth.signOut({scope:'local'}).catch(()=>{}).finally(()=>{
    clearTimeout(deadline);
    clearLocal();
    endPromise=null;
  });
  return endPromise;
}
async function enableSignIn(){
  if(endPromise)await endPromise;
  allowWrites=true;
}

export {url,client,endSession,enableSignIn};
