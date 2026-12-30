const fs=require('node:fs');
const packs={
 catalog:'style tools volup-brand product-ui ui-foundation shadcn-foundation ux-fixes workspace-layout conversion experience-polish brand-growth',
 workspace:'style tools volup-brand document-tools seo-tool product-ui ui-foundation shadcn-foundation ux-fixes workspace-layout conversion experience-polish brand-growth',
 play:'style tools volup-brand document-tools seo-tool product-ui ui-foundation shadcn-foundation play-tool ux-fixes workspace-layout conversion experience-polish brand-growth',
 account:'style volup-brand account account-danger account-legal ux-fixes plan-comparison',
 plans:'style volup-brand plans'
};
fs.mkdirSync('frontend/src/generated',{recursive:true});
for(const [name,files] of Object.entries(packs)){
 const css=files.split(' ').map(file=>fs.readFileSync('frontend/public/static/'+file+'.css','utf8')).join('\n');
 fs.writeFileSync('frontend/src/generated/'+name+'.css',css);
}
