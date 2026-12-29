const {chromium}=require('/opt/node22/lib/node_modules/playwright');
(async()=>{const b=await chromium.launch({executablePath:process.env.CHR||undefined});let bad=0;const ok=(n,v)=>{console.log(v?'ok ':'BAD',n);if(!v)bad++};
const go=async(w,h,dark,scopes)=>{const p=await b.newPage({viewport:{width:w,height:h},colorScheme:dark?'dark':'light'});p.on('pageerror',e=>ok('error '+e.message,false));await p.goto('file:///home/user/only-here/index.html');
 const send=async()=>{await p.click('#send');await p.waitForFunction(()=>!document.querySelector('.dots')&&!document.getElementById('send').disabled||document.querySelector('.ask'),null,{timeout:9000});await p.waitForTimeout(500)};
 const T=()=>p.innerText('#log'),shot=(n)=>p.screenshot({path:`/tmp/shots/oh-${w}${dark?'d':''}-${n}.png`});
 const nx=()=>p.click('.next');
 await shot(0);await send();await shot(1);await p.click(`[data-scope=${scopes[0]}]`);await nx();await send();const trip=await T();await shot(2);await nx();await send();const room=await T();await nx();await send();await shot(3);await p.click(`[data-scope=${scopes[1]}]`);await nx();await send();const b1=await T();await send();const b2=await T();await shot(4);await nx();await send();const blog=await T();await shot(5);
 ok(w+' no sideways',await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));return{p,trip,room,b1,b2,blog,send,T}};
let r=await go(1440,900,false,['topic','project']);
ok('trip uses red',/Remembered/.test(r.trip));ok('room clean',!/red/i.test(r.room));ok('codex follows',/Remembered/.test(r.b1)&&/BuyButton/.test(r.b1));ok('stopped',/Stopped before saving/.test(r.b2));ok('blog free',/Saved/.test(r.blog)&&!/Stopped/.test(r.blog));
await r.p.fill('#say','I prefer short commit messages.');await r.send();ok('own asks',/Where should I remember/.test(await r.T()));await r.p.click('[data-scope=no]');
await r.p.reload();ok('kept after reload',/Links are blue/.test(await r.T()));
r=await go(1440,900,true,['all','all']);ok('room leaks',/red sofa/.test(r.room));ok('blog blocked',/Stopped/.test(r.blog));
await r.p.selectOption('#mem select >> nth=1','project');ok('ask again shown',await r.p.isVisible('#again'));await r.p.click('#again');await r.p.waitForTimeout(3500);ok('blog fixed',/Links are blue/.test(await r.T()));
r=await go(390,844,false,['topic','project']);await r.p.click('#toggle');await r.p.screenshot({path:'/tmp/shots/oh-390-6.png'});
await go(720,860,false,['chat','topic']);
console.log('bad',bad);await b.close()})()
