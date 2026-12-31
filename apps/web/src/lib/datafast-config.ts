// The private portfolio property accepts only explicitly approved hostnames.
export const websiteId = "dfid_6t4SbPt5OLpvdynN1BtMD";
export const domain = "danielsinewe.com";
const hosts = new Set(["agentestimate.vercel.app"]);
const pages = new Set(["/"]);

export function publicDataFastPage(url: URL, discovery = false) {
  if (url.protocol !== "https:" || !hosts.has(url.hostname) || url.port || url.username || url.password)
    return null;
  if (!pages.has(url.pathname) &&
      !(discovery && ["/robots.txt", "/sitemap.xml", "/llms.txt", "/llms-full.txt"].includes(url.pathname)))
    return null;
  return url.origin + url.pathname;
}
