// First-party aggregate measurement. Never send form contents, URLs or account IDs.
(() => {
  if(navigator.globalPrivacyControl || navigator.doNotTrack==='1') return;
  const slug=location.pathname.match(/^\/ferramentas\/([a-z0-9-]+)\/?$/)?.[1] || '';
  const measure=(event,tool='')=>{
    const body=JSON.stringify({id:crypto.randomUUID(),event,tool});
    void fetch('/api/funnel',{method:'POST',headers:{'Content-Type':'application/json'},body,credentials:'omit',keepalive:true}).catch(()=>{});
  };
  window.kitMeasure=measure;
  if(slug) measure('tool_open',slug);
  if(location.pathname==='/planos/') measure('plans_view');
  document.addEventListener('click',event=>{
    const button=event.target.closest('button,a');
    if(!button) return;
    if(button.matches('[data-next-step]') && slug) measure('next_step',slug);
    if(slug && button.matches('#m-ai-summarize,#msg-ai-generate')) measure('pro_view');
    if(slug && button.matches('.tool-button:not(.secondary):not(.history-save-action)')) measure('tool_action',slug);
  });
  document.addEventListener('submit',event=>{
    if(location.pathname==='/proposta/' && event.target.matches('form')) measure('proposal_start');
    if(location.pathname==='/conta/' && event.target.id==='signup-form') measure('account_start');
  });
})();
