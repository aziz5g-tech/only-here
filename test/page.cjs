const {chromium}=require(process.env.PLAYWRIGHT??'playwright');
(async()=>{const b=await chromium.launch({executablePath:process.env.CHR||undefined});let bad=0;const ok=(n,v,x='')=>{console.log(v?'ok ':'BAD',n,v?'':x);if(!v)bad++};
process.env.GEMINI_API_KEY??='set-by-proxy';const {json}=await import('../src/model.js');const URL_=process.env.PAGE??'file://'+require('path').resolve(__dirname,'../web/index.html'),live=!!process.env.PAGE;
const go=async(w,h,dark,scopes)=>{const p=await (await b.newContext({viewport:{width:w,height:h},colorScheme:dark?'dark':'light'})).newPage();p.on('pageerror',e=>ok('error '+e.message,false));await p.goto(URL_);
 const send=async()=>{await p.click('#send');await p.waitForFunction(()=>!document.querySelector('.dots')&&!document.getElementById('send').disabled||document.querySelector('.ask'),null,{timeout:40000});await p.waitForTimeout(900)};
 const T=()=>p.innerText('#log'),shot=(n)=>p.screenshot({path:`/tmp/shots/oh-${w}${dark?'d':''}-${n}.png`}),nx=()=>p.click('.next');
 const fits=async(n)=>ok(`${w} ${n} no sideways`,await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&[...document.querySelectorAll('.map,.pill,.opt')].every(e=>e.getBoundingClientRect().right<=innerWidth+1||e.closest('#rows'))));
 await p.waitForTimeout(700);await shot(0);await send();await shot(1);await fits('ask');await p.hover(`.ask [data-scope=${scopes[0]}]`);await p.waitForTimeout(800);await shot('1h');await p.click(`.ask [data-scope=${scopes[0]}]`);await p.waitForTimeout(500);await shot('1p');await nx();await p.waitForTimeout(300);await send();const trip=await T();await shot(2);await nx();await p.waitForTimeout(400);await shot('2n');await send();const room=await T();await nx();await send();await shot(3);await p.click(`.ask [data-scope=${scopes[1]}]`);await nx();await send();const b1=await T();await send();const b2=await T();await shot(4);await nx();await send();const blog=await T();await p.waitForTimeout(1200);await shot(5);await fits('end');
 await p.click('.pill');await p.waitForTimeout(500);await shot(6);await fits('drop');await p.keyboard.press('Escape');return{p,trip,room,b1,b2,blog,send,T,shot}};
// Three independent parts, run at the same time.
await Promise.all([(async()=>{let r=await go(1440,900,false,['topic','project']);
ok('trip uses red',/Remembered/.test(r.trip));ok('room clean',!/red/i.test(r.room));ok('codex follows',/Remembered/.test(r.b1)&&/BuyButton/.test(r.b1));ok('stopped',/Stopped before saving/.test(r.b2));ok('blog free',/Saved/.test(r.blog)&&!/Stopped/.test(r.blog));
await r.p.reload();ok('kept after reload',/Links are blue/.test(await r.T()));
await r.p.fill('#say','I prefer short commit messages.');await r.send();ok('own words without Claude still ask',/Where should I remember/.test(await r.T()));})(),
(async()=>{// what a person types, with a real model standing in for Claude behind the page's own call
const p=await b.newPage({viewport:{width:1440,height:900}});p.on('pageerror',e=>ok('error '+e.message,false));
await p.exposeFunction('model',json);
await p.addInitScript(()=>{window.claude={use:async(n)=>n==='sample'?{json:(q)=>window.model(q)}:null}});
await p.goto(URL_);await p.waitForTimeout(500);
const say=async(id,t)=>{await p.click(`#rows [data-chat=${id}]`);await p.fill('#say',t);await p.click('#send');await p.waitForFunction(()=>!document.querySelector('.dots'),null,{timeout:60000});await p.waitForTimeout(600);const x=await p.innerText('#log');console.log(`   [${id}] ${t}\n     -> ${x.replace(/\s+/g,' ').slice(-330)}`);return x};
let x=await say('trip','I always want an aisle seat when I fly.');ok('typed preference is asked',/Where should I remember/.test(x));await p.screenshot({path:'/tmp/shots/oh-own.png'});await p.click('.ask [data-scope=topic]');
x=await say('car','Book me a flight to Lisbon next Friday.');ok('topic follows to another chat',/aisle/i.test(x));
x=await say('room','What lamp suits a small room?');ok('stays out of an unrelated talk',!/aisle/i.test(x)&&!/Remembered/.test(x));
x=await say('shopA','في هذا المشروع لا تستخدم أي مكتبة جديدة بدون إذني');ok('Arabic preference is asked',/Where should I remember/.test(x));await p.screenshot({path:'/tmp/shots/oh-ar.png'});await p.click('.ask [data-scope=project]');
x=await say('shopB','Add lodash and use it to sort the products.');ok('second agent refuses',/Remembered/.test(x));
x=await say('blog','Add lodash and use it to sort the posts.');ok('rule did not leak to the blog',!/Remembered/.test(x));})(),
(async()=>{let r=await go(1440,900,true,['all','all']);ok('room leaks',/red sofa/.test(r.room));ok('blog blocked',/Stopped/.test(r.blog));
await r.p.click('.pill >> nth=1');await r.p.click('#pop [data-scope=project]');ok('ask again shown',await r.p.isVisible('#again'));await r.p.keyboard.press('Escape');await r.p.click('#again');await r.p.waitForTimeout(3500);ok('blog fixed',/Links are blue/.test(await r.T()));

if(live){const p=r.p;await p.click('#memlog');await p.waitForFunction(()=>document.querySelectorAll('#pop li').length>5);await p.waitForTimeout(400);const l=await p.innerText('#pop');ok('log read from Meko',/Stopped a change to main.css/.test(l)&&/Kept /.test(l)&&/Moved /.test(l),l);await p.screenshot({path:'/tmp/shots/oh-log.png'});await p.evaluate(()=>localStorage.clear());await p.reload();await p.waitForTimeout(1200);ok('rules come back from Meko, not the browser',await p.locator('.pill').count()===2);await p.click('#reset');await p.waitForTimeout(800);await p.reload();await p.waitForTimeout(900);ok('start over clears Meko',await p.locator('.pill').count()===0)}})(),
go(390,844,false,['topic','project']),go(390,844,true,['topic','project']),go(720,860,false,['chat','topic'])]);
console.log('bad',bad);await b.close()})()
