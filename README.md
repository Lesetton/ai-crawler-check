# ai-crawler-check

Zero-dependency CLI that checks whether a site is readable by AI search crawlers.

It looks at three things most sites get wrong for ChatGPT, Perplexity, Claude and Gemini:

1. **robots.txt**: is each key AI bot allowed to fetch the homepage? Checks `OAI-SearchBot`, `GPTBot`, `PerplexityBot`, `ClaudeBot` and `Google-Extended`, using the bot's own group first and falling back to `User-agent: *`.
2. **llms.txt**: is `/llms.txt` present, and how big is it?
3. **Raw homepage HTML** (no JavaScript executed): how many words of visible text are in the HTML a crawler receives, and is JSON-LD structured data (`<script type="application/ld+json">`) present?

No dependencies. Node 18+ only (uses built-in `fetch`).

## Usage

```bash
npx github:Lesetton/ai-crawler-check example.com
npx github:Lesetton/ai-crawler-check https://example.com --json
```

A bare domain or a full URL both work.

| Option | Description |
| --- | --- |
| `--json` | Print structured JSON instead of the terminal summary |
| `-h`, `--help` | Show help |
| `-v`, `--version` | Show version |

## Sample output

```text
$ npx github:Lesetton/ai-crawler-check example.com
AI crawler check: example.com

robots.txt   not found (HTTP 404) - all bots allowed by default
  [ok]      OAI-SearchBot    allowed  ChatGPT search results
  [ok]      GPTBot           allowed  OpenAI model training
  [ok]      PerplexityBot    allowed  Perplexity search
  [ok]      ClaudeBot        allowed  Anthropic crawler
  [ok]      Google-Extended  allowed  Gemini / AI training token

llms.txt     missing (HTTP 404)

homepage     HTTP 200, 577 bytes of raw HTML
  visible words (no JS): 25  <- little text in raw HTML (small page or JS-rendered content)
  JSON-LD:               none found

Full 18-point AI-search audit -> https://citeium.com/?url=example.com
```

With `--json` you get the same data as an object (`robotsTxt.bots[]`, `llmsTxt`, `homepage`, `auditUrl`), which is handy in scripts and CI.

## OAI-SearchBot vs. GPTBot

These are two different OpenAI crawlers, and blocking one does not block the other:

- **`GPTBot`** collects content that may be used to train OpenAI's models.
- **`OAI-SearchBot`** indexes pages so they can appear and be linked in **ChatGPT search** results.

A site that blocks `GPTBot` to opt out of training can still show up in ChatGPT search, as long as `OAI-SearchBot` is allowed. Blocking `OAI-SearchBot` (on purpose or by a copied robots.txt rule) removes the site from ChatGPT search. `ai-crawler-check` reports each bot separately so you can see which one a rule actually affects.

Note: robots.txt rules are advisory and this tool reads them as published. It does not verify whether a firewall or bot-check page is served to crawlers instead of the real HTML.

## Full audit

This CLI covers the basics. For the full 18-point AI-search readiness audit with a score and copy-paste fixes, run your site through **[Citeium](https://citeium.com)**. The free scan needs no signup, and `https://citeium.com/?url=yourdomain.com` runs it automatically.

## License

[MIT](LICENSE) © 2026 Citeium
