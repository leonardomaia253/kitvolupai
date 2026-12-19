import { getContext, getBillingMode, billingConfigured, productionCheckoutAllowed } from './billing.mjs';
import { hasCurrentLegalAcceptance, recordCurrentLegalAcceptance } from './legal.mjs';
import { createTransparentSubscription, TRANSPARENT_MONTHLY_AMOUNT } from './transparent-subscription.mjs';
import { checkBillingProvider } from './billing-health.mjs';

const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','Vary':'Cookie'}});
export async function transparentCheckoutAvailable(env, mode, fetcher=fetch) {
  const key=mode==='sandbox'?env.ABACATEPAY_PUBLIC_KEY_SANDBOX:env.ABACATEPAY_PUBLIC_KEY;
  if(env.TRANSPARENT_BILLING_ENABLED!=='true' || !billingConfigured(env,mode) || !env.BILLING_VAULT_KEY ||
    typeof key!=='string' || !/^pk_[A-Za-z0-9]+$/.test(key)) return false;
  if(mode==='sandbox') return true;
  if(env.TRANSPARENT_BILLING_PRODUCTION_ENABLED!=='true' || !await productionCheckoutAllowed(env)) return false;
  const health=await checkBillingProvider(env,'production',fetcher);
  return health.product==='ok' && health.webhook==='ok';
}
export async function transparentBillingApi(request,env,url,submit=false) {
  const context=await getContext(request,env,url,submit?['customer','token','acceptRecurring']:[]);
  if(context.response) return context.response;
  const mode=await getBillingMode(env);
  if(!await transparentCheckoutAvailable(env,mode)) return submit
    ?reply({error:'Checkout transparente indisponível neste ambiente.'},503):reply({enabled:false,mode});
  const publicKey=mode==='sandbox'?env.ABACATEPAY_PUBLIC_KEY_SANDBOX:env.ABACATEPAY_PUBLIC_KEY;
  if(typeof publicKey!=='string' || !/^pk_[A-Za-z0-9]+$/.test(publicKey)) return reply({error:'Chave pública indisponível.'},503);
  if(!submit) return reply({enabled:true,mode,publicKey,amount:TRANSPARENT_MONTHLY_AMOUNT});
  const {customer,token,acceptRecurring}=context.input;
  if(acceptRecurring!==true || !/^ctok_[A-Za-z0-9_-]{8,200}$/.test(token || '') || !customer ||
    typeof customer.name!=='string' || !customer.name.trim() || customer.name.length>150 ||
    typeof customer.email!=='string' || customer.email.length>150 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customer.email) ||
    typeof customer.taxId!=='string' || !/^\d{11}(?:\d{3})?$/.test(customer.taxId.replace(/\D/g,'')) ||
    typeof customer.cellphone!=='string' || !/^\d{10,13}$/.test(customer.cellphone.replace(/\D/g,''))) return reply({error:'Dados ou consentimento inválidos.'},400);
  if(!await hasCurrentLegalAcceptance(env,context.userId)) {
    if(!context.acceptLegal) return reply({error:'Aceite os termos e a política de privacidade.'},428);
    await recordCurrentLegalAcceptance(env,context.userId);
  }
  try {
    const payer={name:customer.name.trim(),email:customer.email.trim(),taxId:customer.taxId,cellphone:customer.cellphone};
    const result=await createTransparentSubscription(env,{organizationId:context.member.id,userId:context.userId,mode,customer:payer,token,consent:true});
    return reply({status:result.status},result.status==='unknown'?202:200);
  } catch { return reply({error:'Não foi possível iniciar a assinatura. Consulte o status antes de tentar novamente.'},409); }
}
