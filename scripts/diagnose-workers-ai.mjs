import { getPlatformProxy } from 'wrangler';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { prompts } from '../ai.mjs';

if (!process.argv.includes('--live')) throw new Error('Use --live para uma inferência sintética potencialmente cobrada.');
const root = await mkdtemp(join(tmpdir(), 'kit-ai-diagnosis-'));
let proxy;
try {
  const config = join(root, 'wrangler.json');
  await writeFile(config, JSON.stringify({ name:'kit-ai-diagnosis', compatibility_date:'2026-12-12', ai:{ binding:'AI', remote:true } }));
  proxy = await getPlatformProxy({ configPath:config, remoteBindings:true, envFiles:[] });
  const response = await proxy.env.AI.run('@cf/google/gemma-4-26b-a4b-it', {
    messages:prompts('meeting-summary', { client:'Empresa exemplo', notes:'Ana enviará a proposta na sexta-feira.' }),
    max_completion_tokens:700, temperature:0.25, chat_template_kwargs:{ enable_thinking:false },
    response_format:{ type:'json_object' },
  });
  console.log(JSON.stringify({ success:true, responseKeys:Object.keys(response || {}), choiceCount:response?.choices?.length || 0 }));
} catch (error) {
  // Synthetic input only. Do not print request headers, tokens or model output.
  const message = String(error?.message || '').replace(/(?:Bearer|token|key)\s*[:=]?\s*\S+/gi, '[redacted]').slice(0,500);
  console.error(JSON.stringify({ success:false, name:error?.name, code:error?.code, message }));
  process.exitCode = 1;
} finally {
  if (proxy) await proxy.dispose();
  await rm(root, { recursive:true, force:true });
}
