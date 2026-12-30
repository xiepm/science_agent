'use strict';

// Public metadata only. Search never follows links supplied by a record or import.
const { setTimeout: delay } = require('node:timers/promises');
const https = require('node:https');
const { execFile } = require('node:child_process');

const entities = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–',
  mdash: '—', hellip: '…', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”',
  plusmn: '±', times: '×', alpha: 'α', beta: 'β', gamma: 'γ', mu: 'μ'
};

function decode(text) {
  return text.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (raw, name) => {
    if (name[0] !== '#') return Object.hasOwn(entities, name) ? entities[name] : raw;
    const n = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : Number(name.slice(1));
    return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : '';
  });
}

function clean(value) {
  return decode(String(value ?? ''))
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<\/?(?:[\w.-]+:)?(p|div|br|sec|title|list-item|h[1-6])\b[^<>]*>/gi, ' ')
    .replace(/<\/?[a-z][\w:.-]*(?:\s[^<>]*)?\/?>/gi, '')
    .replace(/\s+/g, ' ').trim();
}

function url(value) {
  if (!value) return '';
  try {
    const u = new URL(decode(String(value).trim()));
    return /^https?:$/.test(u.protocol) && !u.username && !u.password ? u.href : '';
  } catch { return ''; }
}

function doi(value) {
  let s = String(value ?? '').trim().replace(/^doi\s*[:：]\s*/i, '');
  if (/^(?:https?:\/\/)?(?:dx\.)?doi\.org\//i.test(s)) {
    s = s.replace(/^(?:https?:\/\/)?(?:dx\.)?doi\.org\//i, '').split(/[?#]/)[0];
    try { s = decodeURIComponent(s); } catch { return ''; }
  }
  s = s.replace(/[.,;，。；]+$/g, '');
  if (s.endsWith(')') && (s.match(/\)/g)?.length || 0) > (s.match(/\(/g)?.length || 0)) s = s.slice(0, -1);
  return /^10\.\d{4,9}\/[^\s"\\]+$/i.test(s) ? s.toLowerCase() : '';
}

function record(data) {
  const id = doi(data.doi) || doi(data.url);
  const link = id ? 'https://doi.org/' + id.split('/').map(encodeURIComponent).join('/') : '';
  return {
    title: clean(data.title), authors: clean(data.authors),
    year: String(data.year ?? '').match(/(?:^|\D)(\d{4})(?!\d)/)?.[1] || '',
    doi: id, url: url(link || data.url), abstract: clean(data.abstract),
    venue: clean(data.venue), source: clean(data.source), openUrl: url(data.openUrl)
  };
}

const key = text => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

// Do not collapse different DOIs just because their titles are identical.
function unique(rows) {
  const ids = new Map(), texts = new Map(), out = [];
  for (const row of rows) {
    if (!row.title) continue;
    const title = key(row.title);
    const tag = title && row.year && (title.length >= 15 || row.authors)
      ? title + '|' + row.year + '|' + (title.length < 15 ? key(row.authors.split(/[;,]/)[0]) : '') : '';
    const other = texts.get(tag);
    const prev = ids.get(row.doi) || (other && (!row.doi || !other.doi) && other);
    if (prev) {
      if (!prev.doi && row.doi) prev.url = row.url;
      for (const field of Object.keys(row)) if (!prev[field]) prev[field] = row[field];
      if (!prev.source.split(' · ').includes(row.source)) prev.source += ' · ' + row.source;
    } else out.push(row);
    if (row.doi) ids.set(row.doi, prev || row);
    if (tag) texts.set(tag, prev || row);
  }
  return out;
}

function fromIndex(index) {
  const words = [];
  for (const [word, positions] of Object.entries(index || {})) {
    if (Array.isArray(positions)) for (const pos of positions) {
      if (Number.isInteger(pos) && pos >= 0 && pos < 50000) words[pos] = word;
    }
  }
  return words.join(' ');
}

function sources(query, id, size) {
  return [
    {
      name: 'OpenAlex', endpoint: 'https://api.openalex.org/works',
      params: {
        ...(id ? { filter: 'doi:' + id } : { search: query }), 'per-page': size,
        select: 'id,doi,title,publication_year,authorships,primary_location,open_access,abstract_inverted_index'
      },
      rows: json => json.results,
      map: x => ({
        title: x.title, year: x.publication_year, doi: x.doi,
        authors: x.authorships?.map(a => a.author?.display_name).filter(Boolean).join('; '),
        url: x.primary_location?.landing_page_url || x.id,
        abstract: fromIndex(x.abstract_inverted_index), venue: x.primary_location?.source?.display_name,
        openUrl: x.open_access?.is_oa ? x.open_access.oa_url : ''
      })
    },
    {
      name: 'Crossref', endpoint: 'https://api.crossref.org/works',
      params: {
        ...(id ? { filter: 'doi:' + id } : { 'query.bibliographic': query }), rows: size,
        select: 'DOI,title,author,published,abstract,container-title,URL'
      },
      rows: json => json.message?.items,
      map: x => ({
        title: x.title?.[0], doi: x.DOI, year: x.published?.['date-parts']?.[0]?.[0],
        authors: x.author?.map(a => a.name || [a.given, a.family].filter(Boolean).join(' ')).filter(Boolean).join('; '),
        venue: x['container-title']?.[0], abstract: x.abstract, url: x.URL
      })
    },
    {
      name: 'Europe PMC', endpoint: 'https://www.ebi.ac.uk/europepmc/webservices/rest/search',
      params: { query: id ? 'DOI:"' + id + '"' : query, pageSize: size, resultType: 'core', format: 'json' },
      rows: json => json.resultList?.result,
      map: x => {
        const links = (x.fullTextUrlList?.fullTextUrl || []).filter(l => l.availabilityCode === 'OA');
        return {
          title: x.title, authors: x.authorString, doi: x.doi, year: x.pubYear,
          url: x.source && x.id ? 'https://europepmc.org/article/' + encodeURIComponent(x.source) + '/' + encodeURIComponent(x.id) : '',
          abstract: x.abstractText, venue: x.journalInfo?.journal?.title || x.journalInfo?.journal?.medlineAbbreviation,
          openUrl: (links.find(l => l.documentStyle === 'html') || links[0])?.url
        };
      }
    }
  ];
}

const headers = { Accept: 'application/json', 'User-Agent': 'PaperPilot/1.0 (local literature search)' };

// Node fetch doesn't automatically inherit Windows' desktop proxy. On connection
// failures, check the system route for this provider only, never passing query text.
function localProxy(endpoint) {
  if (process.platform !== 'win32' || process.env.NODE_USE_ENV_PROXY === '1') return null;
  const script = "$u=[uri]$env:PILOT_BIB_ENDPOINT; $p=[Net.WebRequest]::DefaultWebProxy.GetProxy($u); "
    + "if($p -and $p -ne $u -and $p.IsLoopback -and !$p.UserInfo){$p.GetLeftPart([System.UriPartial]::Authority)}";
  return new Promise(resolve => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script],
      { windowsHide: true, timeout: 2200, env: { ...process.env, PILOT_BIB_ENDPOINT: endpoint } },
      (error, stdout) => resolve(error ? '' : url(stdout.trim())));
  });
}

function proxyRequest(address, proxy, signal) {
  const agent = new https.Agent({ proxyEnv: { HTTPS_PROXY: proxy }, keepAlive: false });
  return new Promise((resolve, reject) => {
    https.get(address, { agent, signal, headers }, response => {
      if (response.statusCode !== 200) {
        response.resume();
        reject(new Error('HTTP ' + response.statusCode));
        return;
      }
      new Response(response).json().then(resolve, reject);
    }).on('error', reject);
  }).finally(() => agent.destroy());
}

async function direct(address, signal) {
  const response = await fetch(address, { signal, headers });
  if (!response.ok) {
    await response.body?.cancel();
    throw Object.assign(new Error('HTTP ' + response.status), { status: response.status });
  }
  return response.json();
}

async function request(api, signal) {
  const address = api.endpoint + '?' + new URLSearchParams(api.params);
  let payload;
  try {
    payload = await direct(address, AbortSignal.any([signal, AbortSignal.timeout(6500)]));
  } catch (err) {
    signal.throwIfAborted();
    if (err.status && ![500, 502, 503, 504].includes(err.status)) throw err;
    const proxy = !err.status && await localProxy(api.endpoint);
    signal.throwIfAborted();
    if (proxy) payload = await proxyRequest(address, proxy, signal);
    else {
      await delay(400, undefined, { signal });
      payload = await direct(address, signal);
    }
  }
  const rows = api.rows(payload);
  if (!Array.isArray(rows)) throw new Error('响应格式异常');
  return rows.map(row => record({ ...api.map(row), source: api.name }));
}

async function search(query, { limit = 8, signal } = {}) {
  signal?.throwIfAborted();
  const q = String(query ?? '').toWellFormed().trim();
  if (!q || q.length > 1000) return { items: [], warnings: ['请输入 1 至 1000 个字符的关键词、标题或 DOI。'] };
  const n = Math.min(40, Math.max(1, Math.floor(Number(limit)) || 8));
  const id = doi(q);
  const providers = sources(q, id, id ? 1 : Math.max(5, n));
  const timeout = AbortSignal.timeout(15000);
  const stop = signal ? AbortSignal.any([timeout, signal]) : timeout;
  const results = await Promise.allSettled(providers.map(api => request(api, stop)));
  signal?.throwIfAborted();
  const ranked = [], warnings = [], target = key(q);
  const terms = [...new Set(q.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [])];
  results.forEach((result, i) => {
    if (result.status === 'rejected') {
      const err = result.reason;
      const msg = err.name === 'TimeoutError' ? '请求超时' : err.message === 'HTTP 429' ? '请求限流，请稍后重试'
        : /^HTTP \d{3}$/.test(err.message) ? err.message : '网络或响应异常';
      warnings.push(providers[i].name + '：' + msg);
      return;
    }
    result.value.forEach((item, rank) => {
      if (id && item.doi !== id) return;
      const title = key(item.title);
      const coverage = terms.filter(t => title.includes(t)).length / Math.max(1, terms.length);
      const score = (title === target ? 8 : title.includes(target) ? 3 : 0) + coverage
        + 2 / (rank + 2) + (item.abstract ? 0.12 : 0) + (item.openUrl ? 0.03 : 0);
      ranked.push({ item, score });
    });
  });
  ranked.sort((a, b) => b.score - a.score);
  return { items: unique(ranked.map(r => r.item)).slice(0, n), warnings };
}

function ris(text) {
  const items = [];
  let fields = {}, tag = '';
  function flush() {
    const f = fields;
    const title = f.TI || f.T1 || f.CT;
    if (title) items.push(record({
      source: 'RIS', title: title[0], authors: (f.AU || f.A1 || []).join('; '),
      year: f.PY || f.Y1 || f.DA, doi: f.DO?.[0], url: f.UR?.[0],
      abstract: (f.AB || f.N2 || []).join(' '), venue: (f.JF || f.JO || f.T2 || f.JA || f.J1)?.[0]
    }));
    fields = {};
    tag = '';
  }
  for (const line of text.split(/\r\n?|\n/)) {
    const pair = line.match(/^\s*([A-Z][A-Z0-9])\s+-\s*(.*)$/);
    if (pair) {
      if (pair[1] === 'TY' || pair[1] === 'ER') flush();
      if (pair[1] !== 'ER') {
        tag = pair[1];
        (fields[tag] ||= []).push(pair[2]);
      }
    } else if (tag && line.trim()) {
      fields[tag][fields[tag].length - 1] += ' ' + line.trim();
    }
  }
  flush();
  return items;
}

function untex(s = '') {
  return s.replace(/\\(?:url|href|textit|textbf|emph|textsc)\s*(?=\{)/g, '')
    .replace(/\\([&%#_$])/g, '$1').replace(/[{}]/g, '').replace(/~/g, ' ').trim();
}

// Tokenize field values, preserving nested braces and commas in titles/author names.
function bibtex(text) {
  const items = [];
  const start = /@([a-z]+)\s*[{(]/gi, field = /([\w-]+)\s*=\s*/y;
  let entry;
  while ((entry = start.exec(text))) {
    if (/^(comment|preamble|string)$/i.test(entry[1])) continue;
    const f = Object.create(null);
    let i = start.lastIndex;
    while (i < text.length && !'@,})'.includes(text[i])) i++;
    while (i < text.length && text[i] === ',') {
      i++;
      while (/\s/.test(text[i])) i++;
      field.lastIndex = i;
      const match = field.exec(text);
      if (!match) break;
      i = field.lastIndex;
      const open = text[i];
      let begin = i;
      if (open === '{' || open === '"') {
        begin = ++i;
        let depth = 0;
        while (i < text.length) {
          const c = text[i];
          if (c === '\\') { i += 2; continue; }
          if (!depth && c === (open === '{' ? '}' : '"')) break;
          if (c === '{') depth++;
          else if (c === '}' && depth) depth--;
          i++;
        }
      } else while (i < text.length && !',})'.includes(text[i])) i++;
      f[match[1].toLowerCase()] = untex(text.slice(begin, i));
      if (open === '{' || open === '"') i++;
      while (/\s/.test(text[i])) i++;
    }
    start.lastIndex = i;
    if (f.title) items.push(record({
      source: 'BibTeX', title: f.title, authors: f.author?.replace(/\s+and\s+/gi, '; '),
      year: f.year || f.date, doi: f.doi, url: f.url, abstract: f.abstract,
      venue: f.journal || f.journaltitle || f.booktitle || f.publisher
    }));
  }
  return items;
}

function parseRefs(text) {
  const content = String(text ?? '').toWellFormed().replace(/^\uFEFF/, '');
  return unique([...ris(content), ...bibtex(content)]);
}

module.exports = { search, parseRefs };
