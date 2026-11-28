/* Personal preferences and authenticated delivery requests. */
(()=>{
  const defaults=()=>({theme:'light',avatar:''});
  let prefs=defaults(),version=0;
  const validAvatar=value=>typeof value==='string'&&/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(value);
  function apply(){
    $('studio').dataset.theme=prefs.theme;
    const slot=$('personalAvatar');
    if(!slot)return;
    if(validAvatar(prefs.avatar)){
      slot.hidden=false;
      slot.src=prefs.avatar;
    }else{
      slot.hidden=true;
      slot.removeAttribute('src');
    }
  }
  async function load(){
    const identity=member?.id, seq=++version;
    if(!identity)return;
    try{
      const {data,error}=await db.from('profile_preferences').select('theme,avatar').eq('user_id',identity).maybeSingle();
      if(seq!==version||member?.id!==identity||error)return;
      prefs=data||defaults();
      apply();
    }catch{}
  }
  function reset(){version++;prefs=defaults();apply();}
  function markup(){
    return '<section><h2>My profile</h2><form id="profilePrefs"><label>Display name<input name="name" required maxlength="80" value="'+esc(member.name)+'"></label>'+
      '<label>Theme<select name="theme"><option value="light" '+(prefs.theme==='light'?'selected':'')+'>Light</option><option value="dark" '+(prefs.theme==='dark'?'selected':'')+'>Dark</option></select></label>'+
      '<label>Profile photo<input type="file" name="photo" accept="image/png,image/jpeg,image/webp"></label>'+
      '<img id="profilePhotoPreview" class="profile-photo" alt="Your profile photo" '+(validAvatar(prefs.avatar)?'src="'+esc(prefs.avatar)+'"':'hidden')+'>'+
      '<div class="profile-actions"><button type="button" class="btn" id="profileRemove">Remove photo</button><button type="submit" class="btn primary">Save profile</button></div><p id="profileStatus" role="status"></p></form></section>';
  }
  async function photoData(file){
    if(file.size>5000000||!['image/png','image/jpeg','image/webp'].includes(file.type))throw Error('Choose a PNG, JPEG, or WebP under 5 MB.');
    const image=await createImageBitmap(file);
    try{
      const canvas=document.createElement('canvas');
      canvas.width=192;canvas.height=192;
      const side=Math.min(image.width,image.height);
      const context=canvas.getContext('2d');
      if(!context)throw Error('Image processing is unavailable.');
      context.fillStyle='#eaf3ff';context.fillRect(0,0,192,192);
      context.drawImage(image,(image.width-side)/2,(image.height-side)/2,side,side,0,0,192,192);
      const data=canvas.toDataURL('image/jpeg',.82);
      if(!validAvatar(data)||data.length>180000)throw Error('Could not create the profile photo.');
      return data;
    }finally{image.close();}
  }
  function bind(){
    const form=$('profilePrefs');if(!form)return;
    const identity=member.id;
    const status=$('profileStatus'),preview=$('profilePhotoPreview');
    let avatar=prefs.avatar,editVersion=0,processing=false;
    function updatePreview(){
      preview.hidden=!avatar;
      if(avatar)preview.src=avatar;else preview.removeAttribute('src');
    }
    form.elements.photo.onchange=async()=>{
      const selection=++editVersion,file=form.elements.photo.files[0];
      if(!file){processing=false;return;}
      processing=true;status.textContent='Preparing photo…';
      try{const next=await photoData(file);if(selection===editVersion){avatar=next;updatePreview();status.textContent='Photo ready to save.';}}
      catch(error){if(selection===editVersion)status.textContent=error.message;}
      finally{if(selection===editVersion)processing=false;}
    };
    $('profileRemove').onclick=()=>{editVersion++;processing=false;avatar='';form.elements.photo.value='';updatePreview();status.textContent='Save profile to remove the photo.';};
    form.onsubmit=async event=>{
      event.preventDefault();
      if(member?.id!==identity)return;
      if(processing){status.textContent='Wait for the photo to finish processing.';return;}
      const name=form.elements.name.value.trim(), theme=form.elements.theme.value;
      if(!name){status.textContent='Enter a display name.';return;}
      const button=event.submitter;
      if(button)button.disabled=true;
      status.textContent='Saving…';
      try{
        const {error}=await db.from('profile_preferences').upsert({user_id:identity,theme,avatar});
        if(error)throw error;
        if(member?.id!==identity)return;
        prefs={theme,avatar};apply();
        if(name!==member.name){
          const result=await db.from('profiles').update({name}).eq('id',identity);
          if(result.error)throw Error('Theme and photo saved. Display name could not be saved: '+result.error.message);
          if(member?.id!==identity)return;
          member={...member,name};$('memberName').textContent=name;
        }
        status.textContent='Profile saved.';
      }catch(error){status.textContent=error.message||'Could not save profile.';}
      finally{if(button)button.disabled=false;}
    };
  }
  async function requestDelivery(){
    try{
      const {data,error}=await db.functions.invoke('campaign-notify',{body:{}});
      if(error||data?.failed)toast('Notification queued. Email delivery is pending.');
    }catch{toast('Notification queued. Email delivery is pending.');}
  }
  const account=$('memberName')?.closest('.team-account');
  if(account){
    const image=document.createElement('img');image.id='personalAvatar';image.alt='';image.className='profile-photo';image.hidden=true;
    account.insertBefore(image,account.firstChild);
  }
  window.flowProfile={load,reset,markup,bind,requestDelivery};
})();
