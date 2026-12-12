import { assets as bundledAssets } from "./.worker-assets.mjs";

const encoder = new TextEncoder();
const memory = new Map();
const windows = new Map();

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json; charset=utf-8", ...headers } });
}

function clientKey(request) {
  return request.headers.get("CF-Connecting-IP") || "unknown";
}

function allow(request, key, max, windowMs) {
  const now = Date.now();
  const id = `${key}:${clientKey(request)}`;
  const kept = (windows.get(id) || []).filter(at => now - at < windowMs);
  if (kept.length >= max) return false;
  kept.push(now);
  windows.set(id, kept);
  return true;
}

function owner(request) {
  const value = request.headers.get("Cookie")?.split(";").map(x => x.trim()).find(x => x.startsWith("kit_owner="))?.slice(10);
  if (value && /^[A-Za-z0-9_-]{24}$/.test(value)) return { value, cookie: null };
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  const created = btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return { value: created, cookie: `kit_owner=${created}; Path=/api/links; Max-Age=31536000; HttpOnly; Secure; SameSite=Strict` };
}

function cookieHeaders(ownerData) {
  return ownerData.cookie ? { "Set-Cookie": ownerData.cookie } : {};
}

async function readLinks(env, own) {
  if (env.LINKS) {
    const { results } = await env.LINKS.prepare("SELECT code, url, clicks, owner FROM short_links WHERE owner = ? ORDER BY created_at DESC LIMIT 1000").bind(own).all();
    return results || [];
  }
  return [...memory.values()].filter(item => item.owner === own);
}

async function putLink(env, item) {
  if (env.LINKS) {
    await env.LINKS.prepare("INSERT INTO short_links (code, url, clicks, owner, created_at) VALUES (?, ?, 0, ?, ?)").bind(item.code, item.url, item.owner, new Date().toISOString()).run();
  } else memory.set(item.code, item);
}

async function getLink(env, code, increment = false) {
  if (env.LINKS) {
    if (increment) await env.LINKS.prepare("UPDATE short_links SET clicks = clicks + 1 WHERE code = ?").bind(code).run();
    return env.LINKS.prepare("SELECT code, url, clicks, owner FROM short_links WHERE code = ?").bind(code).first();
  }
  const item = memory.get(code);
  if (item && increment) item.clicks++;
  return item;
}

function safeSameOrigin(request, url) {
  if (request.headers.get("Sec-Fetch-Site")?.toLowerCase() === "cross-site") return false;
  const origin = request.headers.get("Origin");
  if (!origin) return true;
  try {
    const parsed = new URL(origin);
    return parsed.host === url.host && ["http:", "https:"].includes(parsed.protocol);
  } catch { return false; }
}

function headersFor(request, contentType) {
  const headers = {
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "X-Frame-Options": "DENY",
    "Content-Security-Policy": "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; font-src 'self'",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    "Content-Type": contentType,
  };
  if (new URL(request.url).protocol === "https:") headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains";
  return headers;
}

function error(message, status) {
  return new Response(message, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });
}

function bundledAssetResponse(request) {
  const url = new URL(request.url);
  let path = decodeURIComponent(url.pathname).replace(/\/+$/, "") || "/";
  if (path === "/") path = "/index.html";
  else if (!path.split("/").at(-1).includes(".")) path += "/index.html";
  const directToolPages = new Set(["precos-e-descontos","consulta-cnpj","qualificar-leads","limpar-planilha","follow-ups","notas-de-reuniao","mensagens","metas","propostas-paradas","materiais","links-rastreaveis","comissoes","demonstracoes","pipeline-crm"]);
  const parts = url.pathname.split("/").filter(Boolean);
  if (parts.length === 2 && parts[0] === "ferramentas" && directToolPages.has(parts[1])) path = "/ferramentas/index.html";
  const asset = bundledAssets[path];
  if (!asset) return new Response("Not Found", { status: 404 });
  const bytes = Uint8Array.from(atob(asset.data), character => character.charCodeAt(0));
  const headers = new Headers({ "Content-Type": asset.contentType });
  if (path.endsWith(".html")) headers.set("Cache-Control", "public, max-age=300");
  else headers.set("Cache-Control", "public, max-age=3600");
  return new Response(request.method === "HEAD" ? null : bytes, { headers });
}

function enc(value) {
  return String(value).replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&#34;", "'": "&#39;" })[ch]);
}

async function cnpj(request, url, env) {
  if (!allow(request, "cnpj", 30, 3600000)) return error("Limite de consultas atingido. Tente novamente mais tarde.", 429);
  const value = url.pathname.slice("/api/cnpj/".length).trim().toUpperCase();
  if (!/^[A-Z0-9]{14}$/.test(value)) return error("CNPJ inválido.", 400);
  try {
    const response = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${value}`, { signal: AbortSignal.timeout(8000), redirect: "manual" }).catch(() => null);
    if (response?.ok) {
      const body = await response.text();
      if (body.length > 1048576) return error("Resposta inválida do serviço de consulta.", 502);
      JSON.parse(body);
      return new Response(body, { headers: headersFor(request, "application/json; charset=utf-8") });
    }

    // BrasilAPI can refuse requests originating from serverless egress IPs.
    // Keep the public CNPJ.ws quota below three requests per minute per egress IP.
    if (env.LINKS) {
      const bucket = Math.floor(Date.now() / 60000);
      await env.LINKS.prepare("DELETE FROM cnpj_fallback_limits WHERE minute_bucket < ?").bind(bucket - 1).run();
      const slot = await env.LINKS.prepare("INSERT INTO cnpj_fallback_limits (minute_bucket, hits) VALUES (?, 1) ON CONFLICT(minute_bucket) DO UPDATE SET hits = hits + 1 WHERE hits < 3 RETURNING hits").bind(bucket).first();
      if (!slot) return error("Consulta temporariamente limitada. Aguarde um minuto e tente novamente.", 429);
    }
    const fallback = await fetch(`https://publica.cnpj.ws/cnpj/${value}`, { signal: AbortSignal.timeout(8000), redirect: "manual" });
    if (!fallback.ok) return error("CNPJ não encontrado ou serviço temporariamente indisponível.", fallback.status === 429 ? 429 : 502);
    const raw = await fallback.text();
    if (raw.length > 1048576) return error("Resposta inválida do serviço de consulta.", 502);
    const company = JSON.parse(raw), establishment = company.estabelecimento || {};
    const activity = establishment.atividade_principal || {};
    const data = {
      razao_social: company.razao_social || "",
      nome_fantasia: establishment.nome_fantasia || "",
      descricao_situacao_cadastral: establishment.situacao_cadastral || "",
      cnae_fiscal_descricao: activity.descricao || "",
      logradouro: establishment.logradouro || "",
      numero: establishment.numero || "",
      complemento: establishment.complemento || "",
      bairro: establishment.bairro || "",
      municipio: establishment.cidade?.nome || establishment.municipio?.nome || "",
      uf: establishment.estado?.sigla || "",
      cep: establishment.cep || "",
      email: establishment.email || "",
    };
    return new Response(JSON.stringify(data), { headers: headersFor(request, "application/json; charset=utf-8") });
  } catch (cause) {
    console.warn("CNPJ provider request failed:", cause?.name || "Error", cause?.message || "unknown error");
    return error("Não foi possível consultar os serviços de CNPJ agora.", 502);
  }
}

async function createLink(request, env, url) {
  if (!safeSameOrigin(request, url)) return error("Origem da requisição inválida.", 403);
  if (!allow(request, "links", 20, 3600000)) return error("Limite de consultas atingido. Tente novamente mais tarde.", 429);
  if (request.headers.get("Content-Type") !== "application/json") return error("Envie JSON com Content-Type application/json.", 415);
  let payload;
  try {
    const body = await request.text();
    if (body.length > 4096) return error("Corpo da requisição muito grande.", 413);
    payload = JSON.parse(body);
    if (!payload || typeof payload !== "object" || Array.isArray(payload) || Object.keys(payload).some(k => k !== "url") || typeof payload.url !== "string") throw new Error();
  } catch { return error("Envie uma URL válida.", 400); }
  let target;
  try { target = new URL(payload.url.trim()); } catch { return error("Use uma URL http ou https válida, sem credenciais embutidas.", 400); }
  if (payload.url.length > 2048 || !["http:", "https:"].includes(target.protocol) || !target.hostname || target.username || target.password) return error("Use uma URL http ou https válida, sem credenciais embutidas.", 400);
  const own = owner(request);
  const existing = await readLinks(env, own.value);
  if (existing.length >= 1000 || (!env.LINKS && memory.size >= 10000)) return error("Limite de links atingido.", 429);
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  const code = [...bytes].map(x => x.toString(16).padStart(2, "0")).join("");
  const item = { code, url: target.href, clicks: 0, owner: own.value };
  await putLink(env, item);
  return json({ code, url: item.url, clicks: 0 }, 201, cookieHeaders(own));
}

function proposalData(form) {
  const get = key => String(form.get(key) || "").trim();
  const proposal = { number: `PROP-${new Date().getFullYear()}-${String(Date.now() % 10000).padStart(4, "0")}`, date: new Date().toISOString().slice(0, 10), validUntil: get("valid_until"), seller: get("seller"), sellerEmail: get("seller_email"), client: get("client"), clientEmail: get("client_email"), title: get("title"), summary: get("summary"), terms: get("terms"), currency: get("currency") || "BRL", items: [] };
  if (!proposal.client || !proposal.seller || !proposal.title) throw new Error("Preencha o nome da empresa, o nome do cliente e o título da proposta.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(proposal.validUntil) || Number.isNaN(Date.parse(proposal.validUntil))) throw new Error("Informe uma data de validade válida para a proposta.");
  if (!["BRL", "USD", "EUR"].includes(proposal.currency)) throw new Error("Selecione uma moeda válida.");
  for (const [value, limit] of [[proposal.seller,120],[proposal.client,120],[proposal.title,160],[proposal.sellerEmail,160],[proposal.clientEmail,160],[proposal.summary,2000],[proposal.terms,2000]]) if (encoder.encode(value).length > limit) throw new Error(`Um dos campos excede o limite de ${limit} caracteres.`);
  for (const email of [proposal.sellerEmail, proposal.clientEmail]) if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Informe um endereço de e-mail válido.");
  const descriptions = form.getAll("item_description"), quantities = form.getAll("item_quantity"), prices = form.getAll("item_price");
  if (!descriptions.length || descriptions.length > 100 || descriptions.length !== quantities.length || descriptions.length !== prices.length) throw new Error("Adicione pelo menos um item à proposta.");
  let subtotal = 0;
  descriptions.forEach((description, index) => {
    const clean = String(description).trim(), quantity = Number(quantities[index]), price = Number(String(prices[index]).trim().replace(",", "."));
    if (!clean || encoder.encode(clean).length > 180 || !Number.isInteger(quantity) || quantity < 1 || quantity > 1000000 || !Number.isFinite(price) || price < 0 || price > 1e12 / quantity) throw new Error(`Confira a descrição, quantidade e preço do item ${index + 1}.`);
    const total = Math.round((quantity * price + Number.EPSILON) * 100) / 100;
    proposal.items.push({ description: clean, quantity, unitPrice: price, total }); subtotal += total;
  });
  proposal.subtotal = Math.round((subtotal + Number.EPSILON) * 100) / 100;
  const percent = (value, name) => { const parsed = Number(String(value || "0").replace(",", ".")); if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) throw new Error(`Informe um percentual de ${name} entre 0 e 100.`); return parsed; };
  proposal.discount = percent(get("discount"), "desconto"); proposal.tax = percent(get("tax"), "imposto");
  proposal.grandTotal = Math.round((proposal.subtotal * (1 - proposal.discount / 100) * (1 + proposal.tax / 100) + Number.EPSILON) * 100) / 100;
  return proposal;
}

function proposalHtml(p) {
  const money = value => new Intl.NumberFormat("pt-BR", { style: "currency", currency: p.currency }).format(value);
  const rows = p.items.map(item => `<tr><td>${enc(item.description)}</td><td>${item.quantity}</td><td>${money(item.unitPrice)}</td><td>${money(item.total)}</td></tr>`).join("");
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Proposta ${enc(p.number)}</title><link rel="stylesheet" href="/static/style.css?v=2"><link rel="stylesheet" href="/static/volup-brand.css?v=2"></head><body><main class="proposal-document"><header><p>VOLUP AI · PROPOSTA COMERCIAL</p><h1>${enc(p.title)}</h1><p>${enc(p.number)} · Emitida em ${enc(p.date)} · Válida até ${enc(p.validUntil)}</p></header><section><h2>Apresentada para ${enc(p.client)}</h2><p>${enc(p.clientEmail)}</p><p>Por ${enc(p.seller)} · ${enc(p.sellerEmail)}</p>${p.summary ? `<p>${enc(p.summary).replace(/\n/g,"<br>")}</p>` : ""}</section><table><thead><tr><th>Descrição</th><th>Qtd.</th><th>Valor unitário</th><th>Total</th></tr></thead><tbody>${rows}</tbody></table><section class="totals"><p>Subtotal: ${money(p.subtotal)}</p><p>Desconto: ${p.discount}%</p><p>Impostos: ${p.tax}%</p><h2>Total: ${money(p.grandTotal)}</h2></section>${p.terms ? `<section><h2>Condições comerciais</h2><p>${enc(p.terms).replace(/\n/g,"<br>")}</p></section>` : ""}<footer><button onclick="window.print()">Imprimir / Salvar PDF</button><p>Volup AI · Kit Comercial</p></footer></main></body></html>`;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      if (url.pathname.startsWith("/api/cnpj/") && request.method === "GET") {
        const response = await cnpj(request, url, env);
        const headers = new Headers(response.headers);
        for (const [key, value] of Object.entries(headersFor(request, headers.get("Content-Type") || "text/plain; charset=utf-8"))) headers.set(key, value);
        return new Response(response.body, { status: response.status, headers });
      }
      if (url.pathname === "/api/links" && request.method === "GET") {
        const own = owner(request), items = (await readLinks(env, own.value)).map(({ code, url, clicks }) => ({ code, url, clicks }));
        return json(items, 200, { ...cookieHeaders(own), "Cache-Control": "no-store", "Vary": "Cookie" });
      }
      if (url.pathname === "/api/links" && request.method === "POST") {
        const response = await createLink(request, env, url);
        const headers = new Headers(response.headers);
        for (const [key, value] of Object.entries(headersFor(request, headers.get("Content-Type") || "text/plain; charset=utf-8"))) headers.set(key, value);
        return new Response(response.body, { status: response.status, headers });
      }
      const short = url.pathname.match(/^\/r\/([a-f0-9]{20})(\/open)?$/);
      if (short) {
        const item = await getLink(env, short[1], Boolean(short[2]));
        if (!item) return new Response("Not Found", { status: 404 });
        if (short[2]) return Response.redirect(item.url, 302);
        return new Response(`<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Abrir link</title><link rel="stylesheet" href="/static/style.css?v=2"><link rel="stylesheet" href="/static/volup-brand.css?v=2"><main><h1>Você está saindo do Kit Comercial</h1><p>O destino é <strong>${enc(new URL(item.url).hostname)}</strong>.</p><p>O link foi criado por um usuário e não é verificado pela Volup AI.</p><a href="/r/${item.code}/open" rel="nofollow noopener noreferrer">Continuar para o destino</a></main></html>`, { headers: headersFor(request, "text/html; charset=utf-8") });
      }
      if (url.pathname === "/proposta" && request.method === "POST") {
        if (!safeSameOrigin(request, url)) return error("Origem da requisição inválida.", 403);
        const type = request.headers.get("Content-Type") || "";
        if (!type.startsWith("application/x-www-form-urlencoded") && !type.startsWith("multipart/form-data;")) return error("Formato de formulário inválido.", 415);
        const formRequest = type.startsWith("multipart/form-data;") ? request.clone() : null;
        const raw = await request.text();
        if (raw.length > 1048576) return error("Formulário muito grande.", 413);
        try {
          let form;
          if (formRequest) form = await formRequest.formData();
          else form = new URLSearchParams(raw);
          const p = proposalData(form);
          return new Response(proposalHtml(p), { headers: { ...headersFor(request, "text/html; charset=utf-8"), "Content-Disposition": `inline; filename=proposta-${p.number}.html` } });
        } catch (e) {
          const escaped = enc(e.message || "Confira os dados da proposta.");
          const formUrl = new URL("/proposta/", url);
          const asset = env.ASSETS ? await env.ASSETS.fetch(new Request(formUrl)) : bundledAssetResponse(new Request(formUrl));
          const html = await asset.text();
          const formPage = html.replace("</body>", `<div class="form-error" role="alert">${escaped}</div></body>`);
          return new Response(formPage, { status: 422, headers: headersFor(request, "text/html; charset=utf-8") });
        }
      }
      if (request.method !== "GET" && request.method !== "HEAD") return error("Método não permitido.", 405);
      const asset = env.ASSETS ? await env.ASSETS.fetch(request) : bundledAssetResponse(request);
      const headers = new Headers(asset.headers);
      for (const [key, value] of Object.entries(headersFor(request, headers.get("Content-Type") || "application/octet-stream"))) headers.set(key, value);
      return new Response(asset.body, { status: asset.status, statusText: asset.statusText, headers });
    } catch (e) {
      console.error("Worker request failed:", e);
      return error("Erro interno do serviço.", 500);
    }
  },
};
