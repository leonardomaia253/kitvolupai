import {chromium} from '@playwright/test';
import {writeFileSync} from 'node:fs';
const browser=await chromium.launch(),rows=[];
try{
 for(let i=0;i<15;i++){
 const p=await browser.newPage({viewport:{width:390,height:844},isMobile:true});
 await p.addInitScript(()=>{Object.defineProperty(navigator,'globalPrivacyControl',{value:true});new PerformanceObserver(l=>window.paint=l.getEntries().at(-1).startTime).observe({type:'largest-contentful-paint',buffered:true});new MutationObserver(()=>{if(!window.ready&&document.querySelector('#doc-operation:enabled'))window.ready=performance.now()}).observe(document,{childList:true,subtree:true,attributes:true})});
 try {
 await p.goto('https://kit.volupai.com/ferramentas/documentos/',{timeout:20000});
 await p.waitForSelector('#doc-operation:enabled',{timeout:10000});await p.waitForTimeout(650);
 rows.push(await p.evaluate(()=>({ttfb:performance.getEntriesByType('navigation')[0].responseStart,lcp:window.paint,ready:window.ready,editor:performance.getEntriesByType('resource').find(x=>/\/(document-tools|DocumentRuntime)[.]/.test(x.name))?.responseEnd})));
 } catch(error) { console.warn('Run failed:',i,error.message.split('\n')[0]); }
 await p.close();
 }
}finally{await browser.close();writeFileSync(process.argv[2],JSON.stringify(rows))}
if(!rows.length)throw Error('No successful measurements');
for(const k of Object.keys(rows[0]))console.log(k,rows.map(r=>Math.round(r[k])).sort((a,b)=>a-b).join(','));
