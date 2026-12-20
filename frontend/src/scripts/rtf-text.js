// Extract visible RTF text without executing embedded content or following links.
export function extractRtfText(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length > 25 * 1024 * 1024) throw new Error('RTF inválido ou grande demais.');
  const source = new TextDecoder('windows-1252').decode(bytes);
  if (!/^\s*\{\\rtf\d/.test(source)) throw new Error('O arquivo não é um RTF válido.');
  const destinations = new Set(['fonttbl','colortbl','stylesheet','info','pict','object','header','footer',
    'headerl','headerr','footerl','footerr','footnote','annotation','fldinst','filetbl','listtable',
    'listoverridetable','revtbl','rsidtbl','generator','datastore','themedata','xmlnstbl','nonshppict','shppict']);
  const symbols = {par:'\n',line:'\n',tab:'\t',emdash:'—',endash:'–',bullet:'•',lquote:'‘',rquote:'’',ldblquote:'“',rdblquote:'”'};
  const stack = [];
  const controlWord=/([a-z]+)(-?\d+)? ?/iy;
  const decoders=new Map();
  const decodeByte=(byte,codepage)=>{
    if(!decoders.has(codepage)) decoders.set(codepage,new TextDecoder(codepage));
    return decoders.get(codepage).decode(Uint8Array.of(byte));
  };
  let state = {skip:false,uc:1,codepage:'windows-1252'}, fallback=0, output='';
  const append = value => {
    if (fallback) { fallback--; return; }
    if (!state.skip) output+=value;
    if (output.length>1_000_000) throw new Error('O texto ultrapassa o limite de 1 milhão de caracteres.');
  };
  for (let i=0;i<source.length;) {
    const c=source[i++];
    if (c==='{') {
      if (stack.length>=256) throw new Error('RTF com estrutura muito profunda.');
      stack.push(state); state={...state}; continue;
    }
    if (c==='}') {
      if (!stack.length) throw new Error('RTF com estrutura inválida.');
      state=stack.pop(); continue;
    }
    if (c==='\r' || c==='\n') continue;
    if (c!=='\\') { append(bytes[i-1]>127?decodeByte(bytes[i-1],state.codepage):c); continue; }
    if (i>=source.length) throw new Error('RTF incompleto.');
    const marker=source[i++];
    if (marker==='\\' || marker==='{' || marker==='}') { append(marker); continue; }
    if (marker==="'") {
      const hex=source.slice(i,i+2);
      if (!/^[0-9a-f]{2}$/i.test(hex)) throw new Error('Escape RTF inválido.');
      i+=2;
      append(decodeByte(parseInt(hex,16),state.codepage)); continue;
    }
    if (marker==='*') {state.skip=true;continue;}
    if (marker==='~' || marker==='_' || marker==='-') {append(marker==='~'?'\u00a0':marker==='_'?'‑':'');continue;}
    if (!/[a-z]/i.test(marker)) continue;
    controlWord.lastIndex=i-1;
    const match=controlWord.exec(source);
    const word=match[1].toLowerCase(), number=match[2]===undefined?null:Number(match[2]);
    i+=match[0].length-1;
    if (destinations.has(word)) {state.skip=true;continue;}
    if (word==='bin') {
      if (!Number.isSafeInteger(number) || number<0 || i+number>source.length) throw new Error('Dados binários RTF inválidos.');
      i+=number;continue;
    }
    if (word==='uc') {if (!Number.isInteger(number) || number<0 || number>16) throw new Error('Escape Unicode RTF inválido.'); state.uc=number;continue;}
    if (word==='ansicpg') {
      if (![1250,1251,1252,1253,1254,1255,1256,1257,1258].includes(number)) throw new Error('Codificação RTF não suportada.');
      state.codepage='windows-'+number;continue;
    }
    if (word==='u') {
      if (number===null || number < -32768 || number > 65535) throw new Error('Escape Unicode RTF inválido.');
      if (!state.skip) output+=String.fromCharCode(number & 0xffff);
      if (output.length>1_000_000) throw new Error('O texto ultrapassa o limite de 1 milhão de caracteres.');
      fallback=state.uc;continue;
    }
    if (Object.hasOwn(symbols,word) && !state.skip) append(symbols[word]);
  }
  if (stack.length) throw new Error('RTF incompleto.');
  if (output.length>1_000_000) throw new Error('O texto ultrapassa o limite de 1 milhão de caracteres.');
  return output;
}
