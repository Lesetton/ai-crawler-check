#!/usr/bin/env node
// ai-crawler-check: zero-dependency check of how readable a site is for AI search crawlers.

const VERSION = '0.1.0';
const TIMEOUT_MS = 10000;
const UA = `ai-crawler-check/${VERSION} (+https://citeium.com)`;
const BOTS = [
  ['OAI-SearchBot', 'ChatGPT search results'],
  ['GPTBot', 'OpenAI model training'],
  ['PerplexityBot', 'Perplexity search'],
  ['ClaudeBot', 'Anthropic crawler'],
  ['Google-Extended', 'Gemini / AI training token'],
];

const HELP = `ai-crawler-check v${VERSION}

Check whether a site is readable by AI search crawlers.

Usage:
  ai-crawler-check <domain-or-url> [--json]
  npx ai-crawler-check example.com

Options:
  --json       Print structured JSON instead of the terminal summary
  -h, --help   Show this help
  -v, --version  Show version

Checks: robots.txt rules for OAI-SearchBot, GPTBot, PerplexityBot, ClaudeBot and
Google-Extended; /llms.txt presence; homepage raw HTML word count (no JS) and JSON-LD.

Full 18-point AI-search audit -> https://citeium.com
`;

const isLocal = (h) => h === 'localhost' || h === '127.0.0.1' || h === '[::1]';

function normalizeTarget(input) {
  let s = String(input).trim();
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  let u;
  try { u = new URL(s); } catch { return null; }
  if (u.protocol === 'http:' && !isLocal(u.hostname)) u.protocol = 'https:';
  if (!u.hostname || (!u.hostname.includes('.') && !isLocal(u.hostname))) return null;
  return { origin: u.origin, domain: u.host.replace(/^www\./i, '') };
}

async function get(url) {
  try {
    const res = await fetch(url, {
      headers: { 'user-agent': UA, accept: 'text/html,text/plain,*/*' },
      redirect: 'follow',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const text = await res.text();
    return { ok: res.ok, status: res.status, url: res.url, type: res.headers.get('content-type') || '', text };
  } catch (err) {
    const reason = err?.name === 'TimeoutError' ? `timeout after ${TIMEOUT_MS / 1000}s` : (err?.cause?.code || err?.message || 'fetch failed');
    return { ok: false, status: 0, error: reason, text: '' };
  }
}

const looksLikeHtml = (r) => /html/i.test(r.type || '') || /^\s*<(!doctype|html)/i.test(r.text || '');

// Split robots.txt into groups of { agents: [...], rules: [{type, path}] }.
function parseRobots(txt) {
  const groups = [];
  let cur = null, lastWasAgent = false;
  for (let line of txt.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    line = line.replace(/#.*$/, '').trim();
    const m = /^([a-z-]+)\s*:\s*(.*)$/i.exec(line);
    if (!m) continue;
    const key = m[1].toLowerCase(), val = m[2].trim();
    if (key === 'user-agent') {
      if (!cur || !lastWasAgent) { cur = { agents: [], rules: [] }; groups.push(cur); }
      cur.agents.push(val.toLowerCase());
      lastWasAgent = true;
    } else if (key === 'allow' || key === 'disallow') {
      if (cur) cur.rules.push({ type: key, path: val });
      lastWasAgent = false;
    } else {
      lastWasAgent = false;
    }
  }
  return groups;
}

function ruleMatches(pattern, path) {
  if (pattern === '') return false;
  const anchored = pattern.endsWith('$');
  const body = anchored ? pattern.slice(0, -1) : pattern;
  const re = new RegExp('^' + body.split('*').map((p) => p.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + (anchored ? '$' : ''));
  return re.test(path);
}

// Evaluate whether `path` is allowed for a bot. Specific UA groups win over "*".
function robotsVerdict(groups, bot, path = '/') {
  const b = bot.toLowerCase();
  let matched = groups.filter((g) => g.agents.some((a) => a !== '*' && b.startsWith(a)));
  let source = matched.length ? matched.flatMap((g) => g.agents.filter((a) => a !== '*' && b.startsWith(a)))[0] : null;
  if (!matched.length) {
    matched = groups.filter((g) => g.agents.includes('*'));
    source = matched.length ? '*' : null;
  }
  const rules = matched.flatMap((g) => g.rules).filter((r) => ruleMatches(r.path, path));
  let winner = null;
  for (const r of rules) {
    if (!winner || r.path.length > winner.path.length || (r.path.length === winner.path.length && r.type === 'allow')) winner = r;
  }
  const allowed = !winner || winner.type === 'allow' || winner.path === '';
  return { allowed, group: source, rule: winner ? `${winner.type === 'allow' ? 'Allow' : 'Disallow'}: ${winner.path}` : null };
}

function visibleWordCount(html) {
  const text = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|template|svg)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<head\b[\s\S]*?<\/head>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&[a-z#0-9]+;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text ? text.split(' ').filter((w) => /[\p{L}\p{N}]/u.test(w)).length : 0;
}

function countJsonLd(html) {
  return (html.match(/<script\b[^>]*\btype\s*=\s*["']?\s*application\/ld\+json/gi) || []).length;
}

async function check(target) {
  const [robots, llms, home] = await Promise.all([
    get(target.origin + '/robots.txt'),
    get(target.origin + '/llms.txt'),
    get(target.origin + '/'),
  ]);

  const robotsFound = robots.ok && !looksLikeHtml(robots);
  const groups = robotsFound ? parseRobots(robots.text) : [];
  const bots = BOTS.map(([name, role]) => {
    const v = robotsFound ? robotsVerdict(groups, name) : { allowed: true, group: null, rule: null };
    return { bot: name, role, allowed: v.allowed, matchedGroup: v.group, matchedRule: v.rule };
  });

  const llmsFound = llms.ok && !looksLikeHtml(llms) && llms.text.trim().length > 0;
  const homeHtml = home.ok && home.text ? home.text : '';
  const words = homeHtml ? visibleWordCount(homeHtml) : 0;
  const jsonLd = homeHtml ? countJsonLd(homeHtml) : 0;

  return {
    domain: target.domain,
    origin: target.origin,
    checkedAt: new Date().toISOString(),
    robotsTxt: {
      status: robots.status,
      found: robotsFound,
      ...(robots.error ? { error: robots.error } : {}),
      bots,
    },
    llmsTxt: {
      status: llms.status,
      present: llmsFound,
      bytes: llmsFound ? Buffer.byteLength(llms.text, 'utf8') : 0,
      ...(llms.error ? { error: llms.error } : {}),
    },
    homepage: {
      status: home.status,
      finalUrl: home.url || null,
      ...(home.error ? { error: home.error } : {}),
      htmlBytes: Buffer.byteLength(homeHtml, 'utf8'),
      visibleWords: words,
      jsonLdPresent: jsonLd > 0,
      jsonLdBlocks: jsonLd,
    },
    auditUrl: `https://citeium.com/?url=${encodeURIComponent(target.domain)}`,
  };
}

function render(r) {
  const L = [];
  const pad = (s, n) => String(s).padEnd(n);
  L.push(`AI crawler check: ${r.domain}`);
  L.push('');
  const rs = r.robotsTxt;
  L.push(rs.found ? `robots.txt   found (HTTP ${rs.status})` : `robots.txt   ${rs.error ? 'error: ' + rs.error : `not found (HTTP ${rs.status})`} - all bots allowed by default`);
  for (const b of rs.bots) {
    const via = b.matchedGroup ? `  (via ${b.matchedGroup === '*' ? 'User-agent: *' : b.matchedGroup}${b.matchedRule ? ', ' + b.matchedRule : ''})` : '';
    L.push(`  ${b.allowed ? '[ok]     ' : '[blocked]'} ${pad(b.bot, 16)} ${pad(b.allowed ? 'allowed' : 'blocked', 8)} ${b.role}${via}`);
  }
  L.push('');
  const lt = r.llmsTxt;
  L.push(`llms.txt     ${lt.present ? `present (${lt.bytes.toLocaleString('en-US')} bytes)` : lt.error ? 'error: ' + lt.error : `missing (HTTP ${lt.status})`}`);
  L.push('');
  const h = r.homepage;
  if (h.error || !h.status || h.status >= 400) {
    L.push(`homepage     could not read raw HTML (${h.error ? h.error : 'HTTP ' + h.status})`);
  } else {
    L.push(`homepage     HTTP ${h.status}, ${h.htmlBytes.toLocaleString('en-US')} bytes of raw HTML`);
    L.push(`  visible words (no JS): ${h.visibleWords.toLocaleString('en-US')}${h.visibleWords < 50 ? '  <- little text in raw HTML (small page or JS-rendered content)' : ''}`);
    L.push(`  JSON-LD:               ${h.jsonLdPresent ? `present (${h.jsonLdBlocks} block${h.jsonLdBlocks === 1 ? '' : 's'})` : 'none found'}`);
  }
  L.push('');
  L.push(`Full 18-point AI-search audit -> ${r.auditUrl}`);
  return L.join('\n');
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes('-h') || args.includes('--help') || args.length === 0) {
    process.stdout.write(HELP);
    process.exit(args.length === 0 ? 1 : 0);
  }
  if (args.includes('-v') || args.includes('--version')) {
    console.log(VERSION);
    return;
  }
  const json = args.includes('--json');
  const unknown = args.filter((a) => a.startsWith('-') && a !== '--json');
  if (unknown.length) {
    console.error(`Unknown option: ${unknown[0]}\n\n${HELP}`);
    process.exit(1);
  }
  const positional = args.filter((a) => !a.startsWith('-'));
  const target = positional.length === 1 ? normalizeTarget(positional[0]) : null;
  if (!target) {
    console.error(`Please provide exactly one domain or URL, e.g. ai-crawler-check example.com\n`);
    process.exit(1);
  }
  const result = await check(target);
  console.log(json ? JSON.stringify(result, null, 2) : render(result));
}

main().catch((err) => {
  console.error(`ai-crawler-check: ${err?.message || err}`);
  process.exit(1);
});
