// Screenshots of the map on a phone and a desktop: node screenshot.mjs site OUTPUT_FOLDER 8123 (needs playwright and Chrome)
import {createRequire} from 'node:module';import http from 'node:http';import fs from 'node:fs';
const {chromium}=createRequire(process.env.PLAYWRIGHT_FROM || import.meta.url)('playwright');
const [,,site,out,port]=process.argv;
const s=http.createServer((q,r)=>{try{const f=q.url==='/'?'/index.html':q.url;r.setHeader('content-type',f.endsWith('html')?'text/html':f.endsWith('js')?'text/javascript':'application/json');r.end(fs.readFileSync(site+f))}catch{r.statusCode=404;r.end()}}).listen(+port);
const b=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox']});
await Promise.all([['telefoon',390,844,'light',2],['donker',390,844,'dark',2],['desktop',1280,800,'light',1]].map(async([n,w,h,sch,d])=>{const p=await b.newPage({viewport:{width:w,height:h},deviceScaleFactor:d,colorScheme:sch});p.on('pageerror',e=>console.log('ERR',e.message));
await p.goto(`http://localhost:${port}/`,{waitUntil:'domcontentloaded'});await p.waitForFunction(()=>document.getElementById('distO').textContent,{timeout:45000});await p.waitForTimeout(800);await p.screenshot({path:`${out}/${n}-1.png`});
await p.fill('#q','gent');await p.keyboard.press('Enter');await p.waitForTimeout(400);await p.mouse.click(w*.62,h*.6);await p.waitForTimeout(500);await p.screenshot({path:`${out}/${n}-2.png`});
console.log(n,await p.textContent('#name'),'|',await p.textContent('#distO'),await p.textContent('#timeO'),'|',await p.textContent('#sum'),'|',await p.textContent('#trip'));
console.log(n,'ms/frame',await p.evaluate(async()=>{const c=document.getElementById('map');const t=performance.now();for(let i=0;i<20;i++){c.dispatchEvent(new WheelEvent('wheel',{deltaY:i<10?80:-80,clientX:300,clientY:500}));await new Promise(requestAnimationFrame)}return Math.round((performance.now()-t)/20)}),await p.evaluate(()=>document.documentElement.scrollWidth))}));
await b.close();s.close();
