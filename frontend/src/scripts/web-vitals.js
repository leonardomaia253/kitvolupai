import { onCLS, onINP, onLCP } from 'web-vitals';

// No identifiers, URLs, query strings, form data or account information.
const routes = {
  '/':'home','/ferramentas/':'catalog','/conta/':'account','/planos/':'plans',
  '/proposta/':'proposal','/privacidade/':'privacy','/termos/':'terms','/admin/':'admin',
};
const path=location.pathname;
const route=routes[path] || path.match(/^\/ferramentas\/([a-z0-9-]{1,80})\/$/)?.[1];
if (route && !navigator.globalPrivacyControl && navigator.doNotTrack!=='1' && Math.random()<0.1) {
  let pending=[], scheduled=false;
  const report=metric=>{
    if (!['LCP','CLS','INP'].includes(metric.name) || !Number.isFinite(metric.value) || metric.value<0) return;
    pending.push({name:metric.name,value:metric.value});
    if (scheduled) return;
    scheduled=true;
    queueMicrotask(()=>{
      const metrics=pending; pending=[]; scheduled=false;
      const body=JSON.stringify({route,metrics});
      void fetch('/api/web-vitals',{method:'POST',headers:{'Content-Type':'application/json'},body,credentials:'omit',keepalive:true}).catch(()=>{});
    });
  };
  onLCP(report); onCLS(report); onINP(report);
}
