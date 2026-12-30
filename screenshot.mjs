import {chromium} from 'playwright';import http from 'node:http';import fs from 'node:fs';
const s=http.createServer((q,r)=>{try{const f=q.url==='/'?'/index.html':q.url;r.setHeader('content-type',f.endsWith('html')?'text/html':f.endsWith('js')?'text/javascript':'application/json');r.end(fs.readFileSync('site'+f))}catch{r.statusCode=404;r.end()}}).listen(8123);
const b=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
for(const[n,w,h,sch]of[['desk',1200,800,'light'],['phone',390,800,'dark']]){const p=await b.newPage({viewport:{width:w,height:h},colorScheme:sch});p.on('pageerror',e=>console.log('ERR',e.message));p.on('console',m=>m.type()==='error'&&console.log('C',m.text().slice(0,150)));
await p.route(/googleapis/,r=>r.abort());await p.goto('http://localhost:8123/');await p.waitForFunction(()=>document.getElementById('name').textContent==='Utrecht',{timeout:20000});await p.waitForTimeout(400);await p.screenshot({path:n+'1.png'});
await p.mouse.click(w*(n=='desk'?.72:.6),h*.62);await p.waitForTimeout(300);await p.screenshot({path:n+'2.png'});
console.log(n,await p.textContent('#sum'),'|',await p.textContent('#trip'));
await p.click('#go').catch(e=>console.log('go',e.message.slice(0,80)));await p.fill('#q','gent');await p.keyboard.press('Enter');await p.waitForTimeout(200);console.log(await p.textContent('#name'), await p.evaluate(()=>document.documentElement.scrollWidth));
const t=await p.evaluate(async()=>{const c=document.getElementById('map');const t=performance.now();for(let i=0;i<20;i++){c.dispatchEvent(new WheelEvent('wheel',{deltaY:i<10?80:-80,clientX:300,clientY:500}));await new Promise(requestAnimationFrame)}return (performance.now()-t)/20});console.log('ms/frame',t|0);await p.close()}
await b.close();s.close();
