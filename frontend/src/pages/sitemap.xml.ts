import catalog from "../data/catalog.json";

export function GET() {
  const paths = ["/", "/ferramentas/", "/proposta/", "/planos/", "/privacidade/", "/termos/", "/suporte/", "/parceiros/", ...catalog.map(tool => `/ferramentas/${tool.slug}/`)];
  const urls = paths.map(path => `  <url><loc>https://kit.volupai.com${path}</loc></url>`).join("\n");
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>`, {
    headers: { "Content-Type": "application/xml; charset=utf-8" },
  });
}
