import {chromium} from '@playwright/test';
import {writeFileSync} from 'node:fs';
const browser=await chromium.launch(), rows=[];
try {
for(let i=0;i<5;i++) for(const route of ['/ferramentas/','/ferramentas/google-play/','/ferramentas/documentos/','/conta/','/planos/','/suporte/','/admin/','/proposta/']){
 const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true});
 await page.addInitScript(()=>{Object.defineProperty(navigator,'globalPrivacyControl',{value:true});new PerformanceObserver(l=>window.paint=l.getEntries().at(-1).startTime).observe({type:'largest-contentful-paint',buffered:true})});
 const r=await page.goto('https://kit.volupai.com'+route);
 await page.waitForTimeout(650);
 const data=await page.evaluate(()=>{const nav=performance.getEntriesByType('navigation')[0],rs=performance.getEntriesByType('resource');return {ttfb:nav.responseStart,load:nav.loadEventEnd,lcp:window.paint,requests:rs.length,slow:rs.sort((a,b)=>b.duration-a.duration).slice(0,4).map(x=>[new URL(x.name).pathname,Math.round(x.duration)])}});
 rows.push({route,status:r.status(),...data});await page.close();
}
}finally{await browser.close();writeFileSync(process.argv[2],JSON.stringify(rows))}
