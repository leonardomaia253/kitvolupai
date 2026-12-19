import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import postcss from 'postcss';
const names = ['site-navigation','design-system-introduction','component-showcase','footer-credits'];
const sourceRoot = process.argv[2];
if (!sourceRoot) throw new Error('Informe a pasta contendo kit-section-src-01 até kit-section-src-04, com os ZIPs extraídos.');
for (const [i,name] of names.entries()) {
  const from=join(sourceRoot, 'kit-section-src-0'+(i+1),'src','section');
  const to=join('frontend/src/sections',name);
  mkdirSync(to,{recursive:true});
  cpSync(from,to,{recursive:true});
  if (name === 'component-showcase') {
    const app = join(to, 'App.jsx');
    const source = readFileSync(app, 'utf8').replace(
      'https://assets.21st.dev/42nd/studio/91125a0c3dc8780c17682729f54bd13f6a7a3758c4aa6fd94e2f8ab1b3783724/qr.svg',
      '/static/reference-qr.svg'
    );
    writeFileSync(app, source);
  }
  const path=join(to,'style.css');
  const root=postcss.parse(readFileSync(path,'utf8'));
  const outside=postcss.root();
  const scope=postcss.atRule({name:'scope',params:'(.'+name+'-root)'});
  const frames=new Map();
  root.walkAtRules(/^(?:-webkit-)?keyframes$/,r=>{frames.set(r.params,name+'-'+r.params);r.params=name+'-'+r.params;});
  root.walkDecls(/^(?:-webkit-)?animation(?:-name)?$/,d=>{for(const [old,n] of frames) d.value=d.value.replace(new RegExp('\\b'+old+'\\b','g'),n);});
  for(const node of [...root.nodes]) {
    if(node.type==='atrule' && /^(?:font-face|(?:-webkit-)?keyframes|import)$/.test(node.name)) outside.append(node);
    else scope.append(node);
  }
  scope.walkRules(rule=>{if(rule.parent?.type==='atrule' && /keyframes$/.test(rule.parent.name))return;
    rule.selector=rule.selector.replace(/:root\b|\bhtml\b|\bbody\b/g,':scope');
  });
  outside.append(scope);
  const css=outside.toString().replace(/https:\/\/assets\.21st\.dev\/[^']+\.woff2/g,'/static/geist.woff2');
  writeFileSync(path,css+'\n.'+name+'-root { isolation: isolate; }\n');
}
