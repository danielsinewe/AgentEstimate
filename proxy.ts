import { next, waitUntil } from "@vercel/functions";
import { classifyAICrawlerUserAgent, trackAICrawlerRequest } from "@datafast/ai-crawl";
import { publicDataFastPage, websiteId, domain } from "./apps/web/src/lib/datafast-config.js";

export const config = { matcher: ["/", "/robots.txt", "/sitemap.xml", "/llms.txt", "/llms-full.txt"] };

export default function proxy(request: Request) {
  try {
    const href = publicDataFastPage(new URL(request.url), true);
    const agent = request.headers.get("user-agent");
    if (href && agent && ["GET", "HEAD"].includes(request.method) && classifyAICrawlerUserAgent(agent)) {
      const headers = new Headers({ "user-agent": agent });
      const ip = request.headers.get("x-vercel-forwarded-for");
      if (ip) headers.set("x-vercel-forwarded-for", ip);
      trackAICrawlerRequest(new Request(href, { method: request.method, headers }), { waitUntil }, { websiteId, domain });
    }
  } catch { /* Optional reporting must not interrupt static file delivery. */ }
  return next();
}
