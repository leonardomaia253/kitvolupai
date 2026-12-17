import { chromium } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const base=(process.argv[2] || 'https://kit.volupai.com').replace(/\/$/,'');
const catalog=JSON.parse(await readFile(new URL('../frontend/src/data/catalog.json',import.meta.url),'utf8'));
const paths=['/','/ferramentas/',...catalog.map(t=>'/ferramentas/'+t.slug+'/'),'/proposta/','/conta/','/privacidade/','/termos/'];
const browser=await chromium.launch();
let failures=0;
try {
  for(const width of [320,390,768,1440]) {
    const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'});
    for(const path of paths) {
      try {
        const response=await page.goto(base+path,{waitUntil:'load',timeout:30000});
        if(!response?.ok()) throw new Error('HTTP '+response?.status());
        const result=await page.evaluate(()=>{
          const visible=el=>!!el.getClientRects().length && getComputedStyle(el).visibility!=='hidden';
          const ids=new Set(),duplicates=[];
          for(const el of document.querySelectorAll('[id]')) {if(ids.has(el.id)) duplicates.push(el.id); ids.add(el.id);}
          const overflow=[...document.querySelectorAll('body *')].filter(el=>{
            if(!visible(el)) return false;
            const r=el.getBoundingClientRect();
            return r.width>0 && (r.right>innerWidth+1 || r.left < -1) && getComputedStyle(el).position!=='fixed';
          }).slice(0,5).map(el=>({tag:el.tagName,id:el.id,class:typeof el.className==='string'?el.className:''}));
          return {scrollWidth:document.documentElement.scrollWidth,duplicates,overflow};
        });
        if(result.scrollWidth>width+1 || result.duplicates.length) {
          failures++; console.log(JSON.stringify({width,path,...result}));
        }
      } catch(error) {failures++;console.log(JSON.stringify({width,path,error:error.message}));}
    }
    await page.close();
  }
} finally {await browser.close();}
console.log(JSON.stringify({checks:paths.length*4,failures}));
if(failures) process.exitCode=1;
