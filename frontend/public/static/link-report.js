const button=document.querySelector('[data-report-code]');
if(button)button.onclick=async()=>{
 button.disabled=true;
 try{const r=await fetch('/api/links/report',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:button.dataset.reportCode})});
  if(!r.ok)throw Error();button.textContent='Denúncia registrada';
 }catch{button.textContent='Falha ao denunciar. Tente novamente.';button.disabled=false;}
};
