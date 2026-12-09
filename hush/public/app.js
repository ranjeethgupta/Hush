const $=s=>document.querySelector(s),A=$('#app'),esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let PEER=null,T=localStorage.getItem('tok'),ME,sock,G=null,PH='',R=5,CH={me:''},view='nearby';
const api=async(p,m='GET',b)=>{const r=await fetch('/api'+p,{method:m,headers:{'Content-Type':'application/json',...(T?{Authorization:'Bearer '+T}:{})},body:b&&JSON.stringify(b)});const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(j.error||'Something went wrong.');return j};
const say=t=>{$('#t').textContent=t;clearTimeout(say.x);say.x=setTimeout(()=>$('#t').textContent='',3500)},show=h=>A.innerHTML=h,V=h=>$('#v').innerHTML=h;
const login=()=>show('<h1>Hush</h1><p class=mu>Meet people nearby without giving yourself away. Your number is encrypted and never shown.</p><div class=card><label>Mobile number<input id=ph inputmode=tel placeholder="+919812345678"></label><button data-a=send>Send code</button></div>');
const otp=()=>show('<h1>Enter your code</h1><div class=card><input id=cd maxlength=6 inputmode=numeric placeholder="6-digit code"><div class=row><button data-a=verify>Verify</button><button class=g data-a=send>Resend code</button></div></div>');
const prof=()=>show('<h1>Create your profile</h1><div class=card><label>Nickname<input id=nk maxlength=20></label><label>Age (18+)<input id=ag type=number min=18 max=99></label><label>Interests<input id=it placeholder="music, hiking"></label><label>Bio<textarea id=bi rows=2 maxlength=140></textarea></label><button data-a=save>Start exploring</button></div>');
function shell(){const t=[['nearby','Nearby'],['chats','Chats'],['groups','Groups'],['me','Account']];if(ME.role!=='user')t.push(['mod','Moderation']);
 show(`<div class=row><h1>Hush</h1><span class=tag>${esc(ME.nick)}</span></div><nav>${t.map(x=>`<button class="${view===x[0]?'on':''}" data-a=tab data-v=${x[0]}>${x[1]}</button>`).join('')}</nav><div id=v></div>`);({nearby:vNearby,chats:vChats,groups:vGroups,me:vMe,mod:vMod})[view]()}
async function vNearby(){V('<p class=mu>Finding people near you…</p>');
 try{const p=await new Promise((o,n)=>navigator.geolocation.getCurrentPosition(o,n,{timeout:10000}));await api('/location','POST',{lat:p.coords.latitude,lng:p.coords.longitude});const l=await api('/nearby?radius='+R);
  V(`<label>Radius<select id=rad>${[1,5,10,25,50].map(r=>`<option value=${r} ${r==R?'selected':''} ${r==50&&!ME.premium?'disabled':''}>${r} km${r==50&&!ME.premium?' (Premium)':''}</option>`).join('')}</select></label><p class=mu>Distances are rounded. Exact locations are never shown.</p>`+
  (l.length?l.map(u=>`<div class=card><div class=row><b>${esc(u.nick)}</b><span class=mu>${u.km?'within '+u.km+' km':'under 1 km'} · ${u.mins<5?'active now':u.mins<60?u.mins+' min ago':'earlier'}</span></div><div>${String(u.ints||'').split(',').filter(Boolean).map(i=>`<span class=tag>${esc(i.trim())}</span> `).join('')}</div><button data-a=dm data-n="${esc(u.nick)}">Message</button> <button class=d data-a=block data-n="${esc(u.nick)}">Block</button></div>`).join(''):'<p class=mu>No one nearby yet. Invite friends to join.</p>'))
 }catch(e){V('<p>'+esc(/denied/i.test(e.message)?'Allow location access in your browser to see people nearby.':e.message)+'</p>')}}
async function vChats(){if(PEER)return openDM(PEER);const l=await api('/dm');
 V(l.length?l.map(c=>`<div class=card><div class=row><b>${esc(c.nick)}</b><span>${c.unread?`<span class=tag>${c.unread} new</span> `:''}<button data-a=dm data-n="${esc(c.nick)}">Open</button></span></div></div>`).join(''):'<p class=mu>No chats yet. Say hi to someone in Nearby.</p>')}
async function openDM(n){G=null;const r=await api('/dm/'+encodeURIComponent(n));
 V(`<button class=g data-a=tab data-v=chats>Back</button><p class=mu>Chat with <b>${esc(n)}</b>. Your number and location stay private.</p><div id=log class=card></div><div class=row><input id=tx style="flex:1" placeholder="Write a message" maxlength=500><button data-a=sendm>Send</button></div>`);r.forEach(addDM)}
function addDM(m){const l=$('#log');if(!l)return;const d=document.createElement('div');d.className='msg'+(m.mine?' me':'');d.innerHTML=esc(m.text)+(m.mine?'':` <button class=d data-a=repdm data-al="${esc(PEER)}" data-id=${m.id}>Report</button>`);l.append(d);l.scrollTop=l.scrollHeight}
async function vGroups(){const g=await api('/groups');
 V(`<div class=card><b>Create a group</b><input id=gn placeholder="Group name"><select id=gm><option value=public>Public anonymous</option><option value=approval>Approval-based anonymous</option></select><button data-a=mk>Create group</button></div>`+
 (g.length?g.map(x=>`<div class=card><div class=row><div><b>${esc(x.name)}</b><div class=mu>${x.mode=='public'?'Anyone can join':'Owner approves requests'}</div></div>${x.st==1?`<button data-a=open data-id=${x.id}>Open chat</button>`:x.st===0?'<span class=tag>Pending approval</span>':`<button class=g data-a=join data-id=${x.id}>${x.mode=='public'?'Join':'Request to join'}</button>`}</div>${x.mine&&x.mode=='approval'?`<button class=g data-a=req data-id=${x.id}>Join requests</button><div id=rq${x.id}></div>`:''}</div>`).join(''):'<p class=mu>No groups yet. Create the first one.</p>'))}
async function openG(id){PEER=null;G=id;const r=await api('/groups/'+id+'/messages');CH.me=r.me;sock.emit('join',id);
 V(`<button class=g data-a=tab data-v=groups>Back</button><p class=mu>You appear as <b>${esc(r.me)}</b>. Nobody sees real identities.</p><div id=log class=card></div><div class=row><input id=tx style="flex:1" placeholder="Write a message" maxlength=500><button data-a=sendm>Send</button></div>`);r.msgs.forEach(addMsg)}
function addMsg(m){const l=$('#log');if(!l)return;const d=document.createElement('div');d.className='msg'+(m.alias===CH.me?' me':'');d.innerHTML=`<small>${esc(m.alias)}</small><br>${esc(m.text)}`+(m.alias!==CH.me?` <button class=d data-a=rep data-al="${esc(m.alias)}" data-id=${m.id}>Report</button>`:'');l.append(d);l.scrollTop=l.scrollHeight}
const vMe=()=>V('<div class=card><button class=g data-a=exp>Export my data</button> <button class=g data-a=out>Sign out</button> <button class=d data-a=del>Delete my account</button></div>');
async function vMod(){const r=await api('/admin/reports');V(r.length?r.map(x=>`<div class=card><b>${esc(x.alias)}</b> in group ${x.gid}<div class=mu>${esc(x.reason)}</div><button class=g data-a=res data-id=${x.id}>Dismiss</button> <button class=d data-a=res data-id=${x.id} data-ban=1>Ban user</button></div>`).join(''):'<p class=mu>No open reports.</p>')}
async function boot(){if(!T)return login();try{ME=await api('/me')}catch{T=null;localStorage.removeItem('tok');return login()}
 if(!ME.nick)return prof();sock=io({auth:{token:T}});sock.on('msg',m=>{if(m.gid===G)addMsg(m)});sock.on('notice',say);sock.on('dm',m=>{const mine=m.from===ME.nick,peer=mine?m.to:m.from;if(PEER===peer&&$('#log')){addDM({id:m.id,mine,text:m.text});if(!mine)api('/dm/'+encodeURIComponent(peer)).catch(()=>{})}else if(!mine)say('New message from '+m.from)});shell()}
const act={
 async send(){PH=$('#ph')?$('#ph').value.trim():PH;await api('/otp/send','POST',{phone:PH});otp();say('Code sent by SMS.')},
 async verify(){const r=await api('/otp/verify','POST',{phone:PH,code:$('#cd').value.trim()});T=r.token;localStorage.setItem('tok',T);boot()},
 async save(){await api('/me','PUT',{nick:$('#nk').value.trim(),age:+$('#ag').value,ints:$('#it').value,bio:$('#bi').value});boot()},
 tab(d){view=d.v;G=null;PEER=null;shell()},
 dm(d){PEER=d.n;view='chats';shell()},
 async repdm(d){await api('/report','POST',{gid:0,alias:d.al,mid:+d.id,reason:'Reported in chat'});say('Reported. A moderator will review it.')},
 async block(d){await api('/block','POST',{nick:d.n});say('Blocked.');vNearby()},
 async mk(){await api('/groups','POST',{name:$('#gn').value.trim(),mode:$('#gm').value});vGroups()},
 async join(d){await api('/groups/'+d.id+'/join','POST');vGroups()},
 open(d){openG(d.id)},
 async req(d){const r=await api('/groups/'+d.id+'/requests');$('#rq'+d.id).innerHTML=r.map(x=>`${esc(x.alias)} <button class=g data-a=ok data-id=${d.id} data-al="${esc(x.alias)}">Approve</button>`).join('<br>')||'<span class=mu>No pending requests.</span>'},
 async ok(d){await api('/groups/'+d.id+'/approve','POST',{alias:d.al});vGroups()},
 sendm(){const t=$('#tx').value.trim();if(t){PEER?sock.emit('dm',{to:PEER,text:t}):sock.emit('msg',{gid:G,text:t});$('#tx').value=''}},
 async rep(d){await api('/report','POST',{gid:G,alias:d.al,mid:+d.id,reason:'Reported by member'});say('Reported. A moderator will review it.')},
 async res(d){await api('/admin/resolve','POST',{id:+d.id,ban:!!d.ban});vMod()},
 async exp(){const b=new Blob([JSON.stringify(await api('/me/export'),null,2)],{type:'application/json'}),a=document.createElement('a');a.href=URL.createObjectURL(b);a.download='my-data.json';a.click()},
 out(){localStorage.removeItem('tok');location.reload()},
 async del(){if(confirm('Delete your account and messages permanently?')){await api('/me','DELETE');act.out()}}};
document.addEventListener('click',async e=>{const b=e.target.closest('[data-a]');if(!b)return;try{await act[b.dataset.a](b.dataset)}catch(x){say(x.message)}});
document.addEventListener('change',e=>{if(e.target.id==='rad'){R=+e.target.value;vNearby()}});
document.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.id==='tx')act.sendm()});
boot();
