import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectPlayFile, selectPlayFiles, scanPlayRepository, validPlayInput } from './play-audit.mjs';
import { parseCsv, writeCsv, fillPlayCsv } from './frontend/public/static/play-csv.js';

test('detecta sinais com linhas e alvo Android sem expor conteúdo', () => {
  const findings=inspectPlayFile('app/build.gradle.kts','targetSdk = 35\n// firebase-analytics');
  assert.equal(findings.find(f=>f.id==='target-sdk').value,35);
  assert.equal(findings.find(f=>f.id==='analytics').line,2);
  assert.ok(!JSON.stringify(findings).includes('// firebase'));
});
test('seleciona arquivos limitados e exclui credenciais',()=>{
  const tree=['app/src/main/AndroidManifest.xml','.env','secrets/a.kt','app/build.gradle.kts','node_modules/x.js'].map(path=>({path,type:'blob',size:100,sha:'a'.repeat(40)}));
  assert.deepEqual(selectPlayFiles(tree).map(f=>f.path),['app/src/main/AndroidManifest.xml','app/build.gradle.kts']);
  for(const repository of ['../repo','owner/..','https://github.com/a/b','a/b?x']) assert.equal(validPlayInput({repository}),false);
  assert.equal(validPlayInput({repository:'owner/repo',token:'bad'}),false);
});
test('lê commit fixado e nunca retorna token',async()=>{
  const sha='a'.repeat(40), calls=[];
  const fetcher=async(url,opts)=>{
    calls.push([url,opts]);
    const body=url.includes('/git/blobs/')?{encoding:'base64',content:Buffer.from('android.permission.CAMERA').toString('base64')}:
      url.includes('/git/trees/')?{tree:[{type:'blob',path:'AndroidManifest.xml',size:100,sha}]}:
      url.includes('/commits/')?{sha,commit:{tree:{sha}}}:{default_branch:'main'};
    return Response.json(body);
  };
  const result=await scanPlayRepository({repository:'owner/repo',token:'github_pat_example'},fetcher);
  assert.equal(result.scanned,1); assert.equal(result.findings[0].id,'camera');
  assert.equal(calls.length,4); assert.equal(calls[0][1].redirect,'error');
  assert.ok(!JSON.stringify(result).includes('github_pat_example'));
});
test('CSV oficial preserva estrutura, remove respostas de exemplo e preenche escolhas',()=>{
  const template=readFileSync('frontend/public/static/play-data-safety-template.csv','utf8');
  const key='PSL_DATA_COLLECTION_COLLECTS_PERSONAL_DATA|';
  const result=parseCsv(fillPlayCsv(template,{[key]:false,'PSL_DATA_TYPES_PERSONAL|PSL_EMAIL':true}));
  assert.equal(result.find(r=>r[0]===key.slice(0,-1))[2],'FALSE');
  assert.equal(result.find(r=>r[0]==='PSL_DATA_TYPES_PERSONAL' && r[1]==='PSL_EMAIL')[2],'TRUE');
  assert.equal(result.find(r=>r[0]==='PSL_DATA_TYPES_PERSONAL' && r[1]==='PSL_NAME')[2],'');
  assert.deepEqual(parseCsv(writeCsv([['a,b','linha\n"citada"']])),[['a,b','linha\n"citada"']]);
});
test('repositório público lê arquivos fixados sem enviar token ao host raw',async()=>{
  const sha='b'.repeat(40), calls=[];
  const fetcher=async(url,opts)=>{
    calls.push([url,opts]);
    if(url.startsWith('https://raw.githubusercontent.com/')) return new Response('android.permission.RECORD_AUDIO');
    if(url.includes('/git/trees/')) return Response.json({tree:[{type:'blob',path:'AndroidManifest.xml',size:100,sha}]});
    if(url.includes('/commits/')) return Response.json({sha,commit:{tree:{sha}}});
    return Response.json({default_branch:'main',private:false});
  };
  const result=await scanPlayRepository({repository:'owner/repo',token:'github_pat_example'},fetcher);
  assert.equal(result.findings[0].id,'microphone');
  const [url,options]=calls.at(-1);
  assert.ok(url.includes('/'+sha+'/AndroidManifest.xml'));
  assert.equal(options.headers.Authorization,undefined);
});
