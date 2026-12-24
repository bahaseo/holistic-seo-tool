const express = require('express');
const axios = require('axios');
const cheerio = require('cheerio');
const router = express.Router();

const UA = 'Mozilla/5.0 (compatible; SEOAuditBot/1.0)';
const BATCH_SIZE = 5;
const BATCH_DELAY_MS = 200;
const MAX_REDIRECT_HOPS = 10;

// ── robots.txt ────────────────────────────────────────────────────────────────
async function fetchRobotsTxt(baseUrl) {
  try {
    const url = baseUrl.replace(/\/$/, '') + '/robots.txt';
    const res = await axios.get(url, { timeout: 8000, headers: { 'User-Agent': UA } });
    return parseRobotsTxt(res.data);
  } catch {
    return [];
  }
}

function parseRobotsTxt(text) {
  const rules = [];
  let applicable = false;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const [field, ...rest] = line.split(':');
    const key = field.trim().toLowerCase();
    const val = rest.join(':').trim();
    if (key === 'user-agent') {
      applicable = val === '*';
    } else if (key === 'disallow' && applicable && val) {
      rules.push(val);
    }
  }
  return rules;
}

function isBlockedByRobots(url, disallowRules) {
  try {
    const path = new URL(url).pathname;
    return disallowRules.some(rule => {
      if (rule === '/') return true;
      return path.startsWith(rule);
    });
  } catch {
    return false;
  }
}

// ── Sitemap ───────────────────────────────────────────────────────────────────
async function fetchSitemapUrls(sitemapUrl, limit) {
  const res = await axios.get(sitemapUrl, {
    timeout: 15000,
    headers: { 'User-Agent': UA },
  });
  const xml = res.data;
  const isSitemapIndex = xml.includes('<sitemapindex');
  const collected = new Set();

  if (isSitemapIndex) {
    const childMatches = [...xml.matchAll(/<loc>([\s\S]*?)<\/loc>/gi)];
    const childUrls = childMatches.map(m => m[1].trim()).filter(u => !u.endsWith('.xml') === false);
    // Re-fetch to get actual sitemap children
    const sitemapChildren = [...xml.matchAll(/<sitemap>[\s\S]*?<loc>([\s\S]*?)<\/loc>/gi)].map(m => m[1].trim());
    for (const child of sitemapChildren) {
      if (collected.size >= limit) break;
      try {
        const childRes = await axios.get(child, { timeout: 10000, headers: { 'User-Agent': UA } });
        const urlMatches = [...childRes.data.matchAll(/<url>[\s\S]*?<loc>([\s\S]*?)<\/loc>/gi)];
        for (const m of urlMatches) {
          if (collected.size >= limit) break;
          collected.add(m[1].trim());
        }
      } catch { /* skip failed child */ }
    }
  } else {
    const urlMatches = [...xml.matchAll(/<url>[\s\S]*?<loc>([\s\S]*?)<\/loc>/gi)];
    for (const m of urlMatches) {
      if (collected.size >= limit) break;
      collected.add(m[1].trim());
    }
  }

  return [...collected];
}

// ── Redirect follower ─────────────────────────────────────────────────────────
async function followRedirects(startUrl) {
  const chain = [startUrl];
  const seen = new Set([startUrl]);
  let current = startUrl;
  let initialStatus = null; // status code of the very first response
  let finalStatus = null;   // status code of the last response (the resolved page)
  let finalHeaders = {};
  let finalHtml = '';
  let isLoop = false;

  for (let hop = 0; hop < MAX_REDIRECT_HOPS; hop++) {
    let res;
    try {
      res = await axios.get(current, {
        timeout: 12000,
        maxRedirects: 0,
        validateStatus: () => true,
        headers: { 'User-Agent': UA },
        responseType: 'text',
      });
    } catch (err) {
      finalStatus = 0; // network error
      if (initialStatus === null) initialStatus = 0;
      break;
    }

    // Record the first hop's status separately
    if (initialStatus === null) initialStatus = res.status;

    finalStatus = res.status;
    finalHeaders = res.headers || {};

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers['location'];
      if (!location) break;
      // Resolve relative redirects
      let next;
      try {
        next = new URL(location, current).href;
      } catch {
        break;
      }
      if (seen.has(next)) {
        isLoop = true;
        chain.push(next);
        break;
      }
      seen.add(next);
      chain.push(next);
      current = next;
    } else {
      finalHtml = typeof res.data === 'string' ? res.data : '';
      break;
    }
  }

  const isChain = chain.length > 2 && !isLoop; // 3+ hops (A→B→C = chain)
  const isRedirect = chain.length > 1;

  return {
    finalUrl: chain[chain.length - 1],
    initialStatus,   // the HTTP status of the original URL (e.g. 301, 302)
    finalStatus,     // the HTTP status of the resolved destination (e.g. 200)
    finalHeaders,
    finalHtml,
    chain,
    isLoop,
    isChain,
    isRedirect,
  };
}

// ── URL issue checks ──────────────────────────────────────────────────────────
function checkUrlIssues(url) {
  const issues = [];
  try {
    const parsed = new URL(url);
    const path = parsed.pathname;
    if (/[A-Z]/.test(path)) issues.push('Uppercase letters');
    if (/(?<!:)\/\//.test(path)) issues.push('Double slashes');
    if (/%20|\+/.test(path)) issues.push('Spaces in URL');
    if (url.length > 115) issues.push('URL too long (>115 chars)');
  } catch {
    issues.push('Invalid URL');
  }
  return issues;
}

// ── HTML parser ───────────────────────────────────────────────────────────────
function parsePageHtml(html, url, thinThreshold) {
  const $ = cheerio.load(html);

  // Title
  const titles = $('title').toArray().map(el => $(el).text().trim()).filter(Boolean);
  const titleVal = titles[0] || '';

  // Meta description
  const metaDescs = $('meta[name="description"]').toArray().map(el => $(el).attr('content') || '').filter(v => v.trim());
  const metaDescVal = metaDescs[0] || '';

  // H1
  const h1s = $('h1').toArray().map(el => $(el).text().trim()).filter(Boolean);
  const h1Val = h1s[0] || '';

  // Robots meta
  const robotsMeta = ($('meta[name="robots"]').attr('content') || '').toLowerCase();
  const xRobotsHeader = ''; // set from headers at crawl level
  const isNoindex = robotsMeta.includes('noindex');

  // Canonical
  const canonicalHref = $('link[rel="canonical"]').attr('href') || null;

  // Internal links
  const internalLinks = [];
  try {
    const base = new URL(url);
    $('a[href]').each((_, el) => {
      const href = $(el).attr('href');
      if (!href) return;
      try {
        const abs = new URL(href, url).href;
        const parsed = new URL(abs);
        if (parsed.hostname === base.hostname && !abs.startsWith('mailto:') && !abs.startsWith('tel:')) {
          // Normalize: remove hash
          const clean = abs.split('#')[0];
          if (clean) internalLinks.push(clean);
        }
      } catch { /* skip invalid */ }
    });
  } catch { /* skip */ }

  // Word count — strip non-content elements
  $('script, style, nav, footer, header, noscript, iframe').remove();
  const bodyText = $('body').text().replace(/\s+/g, ' ').trim();
  const wordCount = bodyText ? bodyText.split(' ').filter(w => w.length > 0).length : 0;
  const isThinContent = wordCount < thinThreshold;

  return {
    titles,
    titleVal,
    metaDescs,
    metaDescVal,
    h1s,
    h1Val,
    isNoindex,
    canonicalHref,
    internalLinks: [...new Set(internalLinks)],
    wordCount,
    isThinContent,
  };
}

// ── Crawl a single page ───────────────────────────────────────────────────────
async function crawlPage(url, baseUrl, disallowRules, thinThreshold) {
  const urlIssues = checkUrlIssues(url);
  const blockedByRobots = isBlockedByRobots(url, disallowRules);

  const startTime = Date.now();
  const redirectResult = await followRedirects(url);
  const responseTime = Date.now() - startTime;

  const {
    finalUrl, initialStatus, finalStatus, finalHeaders, finalHtml,
    chain, isLoop, isChain, isRedirect,
  } = redirectResult;

  // X-Robots-Tag header check
  const xRobotsTag = (finalHeaders['x-robots-tag'] || '').toLowerCase();
  const isNoindexHeader = xRobotsTag.includes('noindex');

  let pageData = {
    url,
    finalUrl,
    initialStatus: initialStatus || 0, // HTTP status of the original URL (301/302/404/200 etc.)
    finalStatus: finalStatus || 0,     // HTTP status after following all redirects
    responseTime,
    chain,
    isRedirect,
    isChain,
    isLoop,
    blockedByRobots,
    urlIssues,
    // defaults (overridden if HTML parsed)
    titles: [],
    titleVal: '',
    metaDescs: [],
    metaDescVal: '',
    h1s: [],
    h1Val: '',
    isNoindex: isNoindexHeader,
    canonicalHref: null,
    internalLinks: [],
    wordCount: 0,
    isThinContent: false,
    crawlError: null,
  };

  // Only parse HTML for successful, non-redirect final responses
  if (finalStatus === 200 && finalHtml) {
    try {
      const parsed = parsePageHtml(finalHtml, finalUrl, thinThreshold);
      pageData = {
        ...pageData,
        ...parsed,
        isNoindex: parsed.isNoindex || isNoindexHeader,
      };
    } catch (err) {
      pageData.crawlError = 'HTML parse error: ' + err.message;
    }
  } else if (finalStatus === 0) {
    pageData.crawlError = 'Network error / timeout';
  }

  return pageData;
}

// ── Check broken internal links ───────────────────────────────────────────────
async function checkBrokenInternalLinks(pages, crawledStatusMap) {
  // Build map of all known statuses from crawled pages
  const allBroken = [];

  for (const page of pages) {
    if (page.finalStatus !== 200) continue; // only check links on live pages
    for (const link of page.internalLinks) {
      const normalLink = link.replace(/\/+$/, '');
      const known = crawledStatusMap.get(normalLink) || crawledStatusMap.get(normalLink + '/');
      if (known !== undefined && (known >= 400 || known === 0)) {
        allBroken.push({ page: page.url, brokenUrl: link, statusCode: known });
      }
      // If link wasn't crawled, we skip (too expensive to check everything)
    }
  }

  return allBroken;
}

// ── Cross-page analysis ───────────────────────────────────────────────────────
function runCrossPageAnalysis(pages, sitemapUrlSet) {
  const titleMap = new Map();    // title → [urls]
  const metaMap = new Map();     // metaDesc → [urls]
  const h1Map = new Map();       // h1 → [urls]

  for (const page of pages) {
    // Only consider truly auditable pages for duplicate detection
    // (200 final status, not a redirect, not a loop)
    if (page.finalStatus !== 200 || page.isRedirect || page.isLoop) continue;

    if (page.titleVal) {
      const key = page.titleVal.toLowerCase().trim();
      if (!titleMap.has(key)) titleMap.set(key, []);
      titleMap.get(key).push(page.url);
    }
    if (page.metaDescVal) {
      const key = page.metaDescVal.toLowerCase().trim();
      if (!metaMap.has(key)) metaMap.set(key, []);
      metaMap.get(key).push(page.url);
    }
    if (page.h1Val) {
      const key = page.h1Val.toLowerCase().trim();
      if (!h1Map.has(key)) h1Map.set(key, []);
      h1Map.get(key).push(page.url);
    }
  }

  // Sitemap issues
  const sitemapNonIndexable = [];
  const sitemapMissingIndexable = [];

  for (const page of pages) {
    const inSitemap = sitemapUrlSet.has(page.url) || sitemapUrlSet.has(page.url.replace(/\/$/, ''));
    const isIndexable = page.finalStatus === 200 && !page.isNoindex && !page.blockedByRobots;

    if (inSitemap && !isIndexable) {
      sitemapNonIndexable.push({ url: page.url, reason: getNonIndexableReason(page) });
    }
    if (!inSitemap && isIndexable) {
      sitemapMissingIndexable.push({ url: page.url });
    }
  }

  return { titleMap, metaMap, h1Map, sitemapNonIndexable, sitemapMissingIndexable };
}

function getNonIndexableReason(page) {
  if (page.finalStatus >= 400) return `${page.finalStatus} error`;
  if (page.isRedirect) return 'Redirect';
  if (page.isNoindex) return 'Noindex';
  if (page.blockedByRobots) return 'Blocked by robots.txt';
  return 'Non-indexable';
}

// ── Build category results ────────────────────────────────────────────────────
function buildCategories(pages, crossPage, brokenLinks) {
  const { titleMap, metaMap, h1Map, sitemapNonIndexable, sitemapMissingIndexable } = crossPage;

  const titleIssues = [];
  const metaDescriptionIssues = [];
  const h1Issues = [];
  const statusIssues = [];
  const redirectIssues = [];
  const indexabilityIssues = [];
  const canonicalIssues = [];
  const thinContentPages = [];
  const urlIssues = [];

  // Duplicate sets
  const dupTitles = new Set();
  const dupMetas = new Set();
  const dupH1s = new Set();
  for (const [key, urls] of titleMap) { if (urls.length > 1) urls.forEach(u => dupTitles.add(u)); }
  for (const [key, urls] of metaMap) { if (urls.length > 1) urls.forEach(u => dupMetas.add(u)); }
  for (const [key, urls] of h1Map) { if (urls.length > 1) urls.forEach(u => dupH1s.add(u)); }

  for (const page of pages) {
    const { url, initialStatus, finalStatus, titles, titleVal, metaDescs, metaDescVal, h1s, h1Val,
      isNoindex, blockedByRobots, canonicalHref, wordCount, isThinContent,
      isLoop, isChain, isRedirect, chain, urlIssues: pageUrlIssues } = page;

    // Only audit on-page SEO for pages that successfully resolved to a 200 AND are not redirects.
    // Redirected pages (isRedirect=true) have their original URL returning 3xx — their final
    // destination might be 200 but we must not audit the original URL for on-page issues.
    const isAuditableForOnPage = finalStatus === 200 && !isRedirect && !isLoop;

    // Title issues
    if (isAuditableForOnPage) {
      if (titles.length === 0 || !titleVal) {
        titleIssues.push({ url, issue: 'Missing', value: '' });
      } else if (titles.length > 1) {
        titleIssues.push({ url, issue: 'Multiple', value: titles.join(' | ') });
      } else if (dupTitles.has(url)) {
        titleIssues.push({ url, issue: 'Duplicate', value: titleVal });
      }

      // Meta description issues
      if (metaDescs.length === 0 || !metaDescVal) {
        metaDescriptionIssues.push({ url, issue: 'Missing', value: '' });
      } else if (metaDescs.length > 1) {
        metaDescriptionIssues.push({ url, issue: 'Multiple', value: metaDescs.join(' | ') });
      } else if (dupMetas.has(url)) {
        metaDescriptionIssues.push({ url, issue: 'Duplicate', value: metaDescVal });
      }

      // H1 issues
      if (h1s.length === 0 || !h1Val) {
        h1Issues.push({ url, issue: 'Missing', value: '' });
      } else if (h1s.length > 1) {
        h1Issues.push({ url, issue: 'Multiple', value: h1s.join(' | ') });
      } else if (dupH1s.has(url)) {
        h1Issues.push({ url, issue: 'Duplicate', value: h1Val });
      }

      // Canonical issues
      if (!canonicalHref) {
        canonicalIssues.push({ url, issue: 'Missing canonical', canonicalHref: null });
      }

      // Thin content
      if (isThinContent) {
        thinContentPages.push({ url, wordCount });
      }

      // Indexability
      if (isNoindex) {
        indexabilityIssues.push({ url, type: 'Noindex' });
      }
      if (blockedByRobots) {
        indexabilityIssues.push({ url, type: 'Blocked by robots.txt' });
      }
    }

    // Status issues — use initialStatus (the actual HTTP code the original URL returned)
    if (initialStatus >= 400 || initialStatus === 0) {
      // 4xx / network error — original URL itself is broken
      statusIssues.push({ url, statusCode: initialStatus || 'Error', redirectChain: chain });
    } else if (isRedirect && !isLoop && !isChain) {
      // Simple single redirect — log with the real redirect code (301, 302, etc.)
      statusIssues.push({ url, statusCode: initialStatus, redirectChain: chain });
    }

    // Redirect issues
    if (isLoop) {
      redirectIssues.push({ url, type: 'Loop', chain });
    } else if (isChain) {
      redirectIssues.push({ url, type: 'Chain', chain });
    }

    // URL issues
    if (pageUrlIssues.length > 0) {
      urlIssues.push({ url, issues: pageUrlIssues });
    }
  }

  return {
    titleIssues,
    metaDescriptionIssues,
    h1Issues,
    statusIssues,
    redirectIssues,
    indexabilityIssues,
    brokenInternalLinks: brokenLinks,
    canonicalIssues,
    thinContentPages,
    urlIssues,
    sitemapIssues: {
      nonIndexable: sitemapNonIndexable,
      missingIndexable: sitemapMissingIndexable,
    },
  };
}

// ── Main route ────────────────────────────────────────────────────────────────
router.post('/', async (req, res) => {
  const {
    websiteUrl,
    sitemapUrl,
    limit = 500,
    thinContentThreshold = 300,
  } = req.body;

  if (!websiteUrl || !sitemapUrl) {
    return res.status(400).json({ error: 'websiteUrl and sitemapUrl are required' });
  }

  const crawlLimit = Math.min(Math.max(parseInt(limit) || 500, 1), 2000);
  const thinThreshold = Math.max(parseInt(thinContentThreshold) || 300, 1);

  const startTime = Date.now();

  try {
    // 1. Fetch sitemap URLs
    let sitemapUrls;
    try {
      sitemapUrls = await fetchSitemapUrls(sitemapUrl.trim(), crawlLimit);
    } catch (err) {
      return res.status(502).json({ error: 'Failed to fetch sitemap: ' + err.message });
    }

    if (sitemapUrls.length === 0) {
      return res.status(400).json({ error: 'No URLs found in sitemap' });
    }

    // 2. Fetch robots.txt
    const disallowRules = await fetchRobotsTxt(websiteUrl.trim());

    // 3. Crawl pages in batches
    const pages = [];
    for (let i = 0; i < sitemapUrls.length; i += BATCH_SIZE) {
      const batch = sitemapUrls.slice(i, i + BATCH_SIZE);
      const results = await Promise.allSettled(
        batch.map(url => crawlPage(url, websiteUrl, disallowRules, thinThreshold))
      );
      for (const result of results) {
        if (result.status === 'fulfilled') {
          pages.push(result.value);
        } else {
          // Push a minimal error record
          pages.push({
            url: batch[results.indexOf(result)] || 'unknown',
            finalStatus: 0,
            crawlError: result.reason?.message || 'Unknown error',
            titles: [], titleVal: '', metaDescs: [], metaDescVal: '',
            h1s: [], h1Val: '', isNoindex: false, blockedByRobots: false,
            canonicalHref: null, internalLinks: [], wordCount: 0,
            isThinContent: false, urlIssues: [], chain: [], isRedirect: false,
            isChain: false, isLoop: false, responseTime: 0,
          });
        }
      }
      if (i + BATCH_SIZE < sitemapUrls.length) {
        await new Promise(r => setTimeout(r, BATCH_DELAY_MS));
      }
    }

    // 4. Build status map for broken link check
    // Use initialStatus so links to 4xx pages are correctly flagged as broken,
    // even if followRedirects eventually resolved somewhere.
    const crawledStatusMap = new Map();
    for (const page of pages) {
      crawledStatusMap.set(page.url.replace(/\/$/, ''), page.initialStatus);
      crawledStatusMap.set(page.url, page.initialStatus);
    }

    // 5. Check broken internal links
    const brokenLinks = await checkBrokenInternalLinks(pages, crawledStatusMap);

    // 6. Cross-page analysis
    const sitemapUrlSet = new Set(sitemapUrls.map(u => u.replace(/\/$/, '')));
    const crossPage = runCrossPageAnalysis(pages, sitemapUrlSet);

    // 7. Build categories
    const categories = buildCategories(pages, crossPage, brokenLinks);

    // 8. Summary counts
    const crawlDuration = ((Date.now() - startTime) / 1000).toFixed(1);
    const crawled = pages.filter(p => p.finalStatus > 0).length;
    const failed = pages.length - crawled;

    const issueCount = {
      title: categories.titleIssues.length,
      metaDescription: categories.metaDescriptionIssues.length,
      h1: categories.h1Issues.length,
      // 4xx = pages whose original URL returned a 4xx (use initialStatus)
      status4xx: pages.filter(p => p.initialStatus >= 400 || p.initialStatus === 0).length,
      // 3xx = pages whose original URL is a simple redirect (not chain/loop)
      status3xx: pages.filter(p => p.isRedirect && !p.isLoop && !p.isChain).length,
      redirectChain: categories.redirectIssues.filter(r => r.type === 'Chain').length,
      redirectLoop: categories.redirectIssues.filter(r => r.type === 'Loop').length,
      noindex: categories.indexabilityIssues.filter(i => i.type === 'Noindex').length,
      blockedByRobots: categories.indexabilityIssues.filter(i => i.type === 'Blocked by robots.txt').length,
      brokenInternalLinks: categories.brokenInternalLinks.length,
      canonicalMissing: categories.canonicalIssues.filter(c => c.issue === 'Missing canonical').length,
      canonicalNonIndexable: categories.canonicalIssues.filter(c => c.issue === 'Points to non-indexable').length,
      thinContent: categories.thinContentPages.length,
      urlIssues: categories.urlIssues.length,
      sitemapNonIndexable: categories.sitemapIssues.nonIndexable.length,
      sitemapMissing: categories.sitemapIssues.missingIndexable.length,
    };

    const totalIssues = Object.values(issueCount).reduce((a, b) => a + b, 0);

    res.json({
      summary: {
        totalUrls: sitemapUrls.length,
        crawled,
        failed,
        totalIssues,
        crawlDuration,
        issueCount,
      },
      categories,
      pages: pages.map(p => {
        // On-page fields are only meaningful for non-redirect 200 pages
        const auditable = p.finalStatus === 200 && !p.isRedirect && !p.isLoop;
        return {
          url: p.url,
          finalUrl: p.finalUrl,
          initialStatus: p.initialStatus,  // HTTP code returned by the original URL
          status: p.finalStatus,            // HTTP code of the resolved destination
          responseTime: p.responseTime,
          // On-page fields — blank for redirect/error pages
          title: auditable ? p.titleVal : '',
          titleIssue: auditable ? (p.titles.length === 0 ? 'Missing' : p.titles.length > 1 ? 'Multiple' : '') : '',
          metaDescription: auditable ? p.metaDescVal : '',
          metaDescIssue: auditable ? (p.metaDescs.length === 0 ? 'Missing' : p.metaDescs.length > 1 ? 'Multiple' : '') : '',
          h1: auditable ? p.h1Val : '',
          h1Issue: auditable ? (p.h1s.length === 0 ? 'Missing' : p.h1s.length > 1 ? 'Multiple' : '') : '',
          isNoindex: auditable ? p.isNoindex : false,
          blockedByRobots: p.blockedByRobots,
          canonicalHref: auditable ? p.canonicalHref : null,
          wordCount: auditable ? p.wordCount : 0,
          isThinContent: auditable ? p.isThinContent : false,
          isRedirect: p.isRedirect,
          isChain: p.isChain,
          isLoop: p.isLoop,
          redirectChain: p.chain,
          urlIssues: p.urlIssues,
          crawlError: p.crawlError,
        };
      }),
    });
  } catch (err) {
    console.error('[site-audit] Error:', err);
    res.status(500).json({ error: 'Site audit failed: ' + err.message });
  }
});

module.exports = router;
