const V='dizitakip-v3';
const SHELL=['./','./index.html','./manifest.webmanifest','./icon-192.png','./icon-512.png','./icon-maskable.png','./icon-badge.png','./sc-next.png','./sc-upcoming.png','./sc-search.png','./sc-movies.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(V).then(c=>c.addAll(SHELL)).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==V&&k!=='dizitakip-img').map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
async function trim(c,max){const ks=await c.keys();for(let i=0;i<ks.length-max;i++)await c.delete(ks[i])}
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url);
  if(e.request.method!=='GET')return;
  if(u.hostname==='image.tmdb.org'){
    e.respondWith(caches.open('dizitakip-img').then(async c=>{const hit=await c.match(e.request);if(hit)return hit;const r=await fetch(e.request);if(r.ok||r.type==='opaque'){c.put(e.request,r.clone());trim(c,1500)}return r}));
    return;
  }
  if(u.origin===location.origin){
    // önce ağ (güncellemeler hemen gelsin), çevrimdışıysa önbellek
    e.respondWith(fetch(e.request).then(r=>{if(r.ok){const cp=r.clone();caches.open(V).then(c=>c.put(e.request,cp))}return r}).catch(()=>caches.match(e.request).then(r=>r||caches.match('./index.html'))));
  }
});

/* ===== Yeni bölüm bildirimleri ===== */
const DAY=864e5;
const pad=n=>String(n).padStart(2,'0');
const dstr=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
const SE=(s,e)=>'S'+pad(s)+'E'+pad(e);
function idbDo(mode,fn){return new Promise((res,rej)=>{const r=indexedDB.open('dizitakip',1);r.onupgradeneeded=()=>r.result.createObjectStore('kv');r.onerror=()=>rej(r.error);r.onsuccess=()=>{const db=r.result;const t=db.transaction('kv',mode);const q=fn(t.objectStore('kv'));t.oncomplete=()=>{res(q&&q.result);db.close()};t.onerror=()=>{rej(t.error);db.close()}}})}
const get=k=>idbDo('readonly',s=>s.get(k));
const put=(k,v)=>idbDo('readwrite',s=>s.put(v,k));
function lastAired(m,t){if(!m)return null;let l=m.last;if(m.next&&m.next[2]&&m.next[2]<=t&&(!l||m.next[0]>l[0]||(m.next[0]===l[0]&&m.next[1]>l[1])))l=m.next;return l}
async function tvInfo(S,id){
  const bearer=S.key.length>40;const p=new URLSearchParams({language:S.lang||'tr-TR'});if(!bearer)p.set('api_key',S.key);
  const r=await fetch('https://api.themoviedb.org/3/tv/'+id+'?'+p,bearer?{headers:{Authorization:'Bearer '+S.key}}:{});
  if(!r.ok)throw new Error(r.status);const d=await r.json();const L=d.last_episode_to_air,N=d.next_episode_to_air;
  return{n:d.name,p:d.poster_path,last:L?[L.season_number,L.episode_number,L.air_date||'']:null,next:N?[N.season_number,N.episode_number,N.air_date||'',N.name||'']:null};
}
async function checkNew(){
  const S=await get('state');if(!S||!S.notif||!S.key)return;
  const N=(await get('notified'))||{};
  const t=dstr(new Date()),lim=dstr(new Date(Date.now()-3*DAY));
  const meta=(S.meta&&S.meta.tv)||{};
  const ids=Object.keys(S.shows||{}).filter(id=>!S.shows[id].archived&&!S.shows[id].later);
  // devam eden dizilerin güncel bilgisini çek (en yakın yayın tarihlileri önce)
  const live=ids.filter(id=>{const m=meta[id];return m&&m.st!=='Ended'&&m.st!=='Canceled'})
    .sort((a,b)=>(((meta[a].next||[])[2])||'9999').localeCompare(((meta[b].next||[])[2])||'9999')).slice(0,60);
  const fresh={};
  for(let i=0;i<live.length;i+=5)await Promise.all(live.slice(i,i+5).map(async id=>{try{fresh[id]=await tvInfo(S,id)}catch(e){}}));
  const news=[];
  for(const id of ids){
    const m=Object.assign({},meta[id]||{},fresh[id]||{});const la=lastAired(m,t);
    if(!la||!la[2]||la[2]<lim||la[2]>t)continue;
    const k=id+'-'+la[0]+'-'+la[1];if(N[k])continue;
    if(S.eps&&S.eps[id]&&S.eps[id][la[0]+'-'+la[1]])continue;
    N[k]=Date.now();news.push({id,s:la[0],e:la[1],n:m.n||'Dizi',p:m.p});
  }
  for(const k in N)if(Date.now()-N[k]>90*DAY)delete N[k];
  await put('notified',N);
  if(!news.length)return;
  if(news.length<=3){
    for(const x of news)await self.registration.showNotification(x.n,{body:SE(x.s,x.e)+' yayınlandı 🎬',icon:x.p?'https://image.tmdb.org/t/p/w185'+x.p:'icon-192.png',badge:'icon-badge.png',tag:'ep-'+x.id,data:{url:'./#/tv/'+x.id}});
  }else{
    await self.registration.showNotification(news.length+' dizinin yeni bölümü var 🎬',{body:news.slice(0,5).map(x=>x.n).join(', ')+(news.length>5?' ve '+(news.length-5)+' dizi daha':''),icon:'icon-192.png',badge:'icon-badge.png',tag:'ep-many',data:{url:'./#/shows'}});
  }
}
self.addEventListener('periodicsync',e=>{if(e.tag==='yeni-bolum')e.waitUntil(checkNew())});
self.addEventListener('message',e=>{if(e.data==='check')e.waitUntil(checkNew())});
self.addEventListener('notificationclick',e=>{
  e.notification.close();
  const url=new URL((e.notification.data&&e.notification.data.url)||'./',self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(cs=>{
    for(const c of cs){if('focus'in c){if('navigate'in c)c.navigate(url).catch(()=>{});return c.focus()}}
    return self.clients.openWindow(url);
  }));
});
