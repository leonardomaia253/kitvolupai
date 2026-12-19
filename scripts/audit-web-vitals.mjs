import { chromium } from '@playwright/test';
import { readFileSync,writeFileSync } from 'node:fs';

const origin=new URL(process.argv[2] || 'https://kit.volupai.com').origin;
const catalog=JSON.parse(readFileSync(new URL('../frontend/src/data/catalog.json',import.meta.url),'utf8'));
const paths=['/ferramentas/','/proposta/',...catalog.map(tool=>'/ferramentas/'+tool.slug+'/')];
const browser=await chromium.launch({headless:true});
const results=[];
try {
  for(const path of paths) {
    const context=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true});
    const page=await context.newPage();
    await page.addInitScript(()=>{
      Object.defineProperty(navigator,'globalPrivacyControl',{value:true});
      window.vitals={lcp:null,cls:0};
      try {new PerformanceObserver(list=>{for(const entry of list.getEntries()) window.vitals.lcp=entry.startTime;}).observe({type:'largest-contentful-paint',buffered:true});} catch {}
      try {new PerformanceObserver(list=>{for(const entry of list.getEntries()) if(!entry.hadRecentInput) window.vitals.cls+=entry.value;}).observe({type:'layout-shift',buffered:true});} catch {}
    });
    try {
      const response=await page.goto(origin+path,{waitUntil:'load',timeout:30000});
      await page.waitForTimeout(1200);
      const metrics=await page.evaluate(()=>({
        ...window.vitals,
        navigationMs:performance.getEntriesByType('navigation')[0]?.loadEventEnd,
        transferBytes:performance.getEntriesByType('resource').reduce((sum,x)=>sum+x.transferSize,0)
      }));
      results.push({path,status:response?.status(),...metrics});
    } catch(error) {results.push({path,error:error.message});}
    finally {await context.close();}
  }
} finally {await browser.close();}
const report={origin,measuredAt:new Date().toISOString(),scope:'Mobile viewport synthetic Chromium, unthrottled. Field LCP, CLS and INP require real-user data.',results};
if(process.argv[3]) writeFileSync(process.argv[3],JSON.stringify(report,null,2));
console.log(JSON.stringify(report,null,2));
if(results.some(x=>x.error || x.status!==200)) process.exitCode=1;
