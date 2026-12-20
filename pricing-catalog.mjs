// The only sellable subscription is the product configured with AbacatePay.
// Limits are per organization per paid cycle, or per UTC month on Free.
export const PLAN_PRICE_CENTS = 9990;
export const AI_CYCLE_LIMIT = 100;
export const DOCUMENT_LIMITS = [30,1000];
export const TOOL_LIMITS = Object.freeze({
  pricing:[100,1000], cnpj:[20,200], leads:[50,500], csv:[10,100],
  followups:[50,500], meetings:[20,200], messages:[20,200], goals:[20,200],
  materials:[20,200], links:[20,500], commission:[50,500], calendar:[5,100],
  crm:[20,200], duns:[20,200], proposal:[10,100], play:[3,30],
});
export const SEO_LIMITS = Object.freeze({free:{hour:3,day:10},pro:{hour:10,day:30}});
export function publicPricing() {
  return {currency:'BRL',proPriceCents:PLAN_PRICE_CENTS,aiPerCycle:AI_CYCLE_LIMIT,
    tools:Object.fromEntries(Object.entries(TOOL_LIMITS).map(([key,[free,pro]])=>[key,{free,pro}])),
    seo:SEO_LIMITS,documents:{free:DOCUMENT_LIMITS[0],pro:DOCUMENT_LIMITS[1]}};
}
