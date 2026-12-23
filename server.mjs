import { createServer } from "node:http";
import { readFile } from "node:fs/promises";

const port = Number(process.env.PORT) || 3000;
const indexHtml = await readFile(new URL("./index.html", import.meta.url));
const rateLimits = new Map();
const maxResponseBytes = 1_000_000;

function sendJson(response, status, data) {
  response.writeHead(status, {
    "Cache-Control": "no-store",
    "Content-Type": "application/json; charset=utf-8",
    "X-Content-Type-Options": "nosniff"
  });
  response.end(JSON.stringify(data));
}

function isWithinRateLimit(request) {
  const forwardedFor = request.headers["x-forwarded-for"];
  const address = (typeof forwardedFor === "string" ? forwardedFor.split(",")[0] : request.socket.remoteAddress) || "unknown";
  const now = Date.now();
  const current = rateLimits.get(address);
  if (!current || now - current.startedAt >= 60_000) {
    if (rateLimits.size >= 1000) rateLimits.delete(rateLimits.keys().next().value);
    rateLimits.set(address, { startedAt: now, count: 1 });
    return true;
  }
  current.count += 1;
  return current.count <= 30;
}

async function fetchWikipedia(url) {
  const upstream = await fetch(url, {
    headers: {
      Accept: "application/json",
      "User-Agent": "OrbitBrowser/1.0"
    },
    signal: AbortSignal.timeout(10_000)
  });
  if (!upstream.ok) throw new Error("Wikipedia request failed");

  const chunks = [];
  let totalBytes = 0;
  for await (const chunk of upstream.body) {
    totalBytes += chunk.length;
    if (totalBytes > maxResponseBytes) {
      await upstream.body.cancel();
      throw new Error("Wikipedia response was too large");
    }
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

async function handleApi(request, response, url) {
  if (!isWithinRateLimit(request)) {
    sendJson(response, 429, { error: "Zu viele Anfragen. Bitte warte kurz." });
    return;
  }

  if (url.pathname === "/api/search") {
    const query = url.searchParams.get("q")?.trim();
    if (!query || query.length > 160) {
      sendJson(response, 400, { error: "Die Suche muss zwischen 1 und 160 Zeichen lang sein." });
      return;
    }

    const upstreamUrl = new URL("https://en.wikipedia.org/w/rest.php/v1/search/page");
    upstreamUrl.searchParams.set("q", query);
    upstreamUrl.searchParams.set("limit", "8");
    const result = await fetchWikipedia(upstreamUrl);
    const pages = Array.isArray(result.pages) ? result.pages.slice(0, 8).map((page) => ({
      title: typeof page.title === "string" ? page.title : "",
      key: typeof page.key === "string" ? page.key : "",
      description: typeof page.description === "string" ? page.description : "",
      excerpt: typeof page.excerpt === "string" ? page.excerpt.replace(/<[^>]*>/g, "") : ""
    })).filter((page) => page.title && page.key) : [];
    sendJson(response, 200, { pages });
    return;
  }

  if (url.pathname === "/api/page") {
    const title = url.searchParams.get("title")?.trim();
    if (!title || title.length > 180) {
      sendJson(response, 400, { error: "Der Wikipedia-Artikeltitel ist ungültig." });
      return;
    }

    const upstreamUrl = new URL(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`);
    const result = await fetchWikipedia(upstreamUrl);
    sendJson(response, 200, {
      title: typeof result.title === "string" ? result.title : title,
      description: typeof result.description === "string" ? result.description : "",
      extract: typeof result.extract === "string" ? result.extract : ""
    });
    return;
  }

  sendJson(response, 404, { error: "Diese Server-Funktion gibt es nicht." });
}

createServer(async (request, response) => {
  if (request.method !== "GET") {
    response.writeHead(405, { Allow: "GET" });
    response.end("Method not allowed");
    return;
  }

  const url = new URL(request.url || "/", "http://localhost");
  if (url.pathname.startsWith("/api/")) {
    try {
      await handleApi(request, response, url);
    } catch {
      if (!response.headersSent) sendJson(response, 502, { error: "Wikipedia ist gerade nicht erreichbar." });
      else response.destroy();
    }
    return;
  }

  if (url.pathname !== "/" && url.pathname !== "/index.html") {
    response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    response.end("Not found");
    return;
  }

  response.writeHead(200, {
    "Cache-Control": "no-cache",
    "Content-Length": indexHtml.byteLength,
    "Content-Security-Policy": "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-src https: http:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
    "Content-Type": "text/html; charset=utf-8",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff"
  });
  response.end(indexHtml);
}).listen(port, "0.0.0.0", () => {
  console.log(`Orbit is listening on port ${port}`);
});
