'use strict';
/*
 * perch-core.js — a from-scratch HTTP/1.1 protocol engine.
 *
 * This is the whole substance of the "Build your own Web Server" exercise,
 * written by hand with NO dependencies, NO eval, NO new Function, and NO Node
 * `http` module. It is pure protocol: bytes in, parsed requests out, response
 * bytes out. It has no sockets of its own, so it runs UNCHANGED in Node and in
 * the browser (it operates on strings whose char codes are bytes 0–255).
 *
 * The Node-only TCP glue that pumps a real socket through this engine lives in
 * server.js. The exact same engine backs the browser playground.
 *
 * What's in here:
 *   • HeaderMap            — a case-insensitive, order-preserving header store
 *   • RequestParser        — an INCREMENTAL parser: feed it socket chunks and it
 *                            emits complete requests, handling Content-Length and
 *                            chunked transfer-decoding, pipelining (many requests
 *                            in one buffer) and partial reads (a request split
 *                            across chunks). Malformed input → a typed error.
 *   • parseTarget          — split request-target into a decoded path + a parsed
 *                            query string (percent-decoding, '+' → space)
 *   • Response             — a response builder, and serialize() to exact bytes
 *   • Router               — method+path routing with :params, 404 and a proper
 *                            405 + Allow header
 *   • handle(req, router)  — the pure request → response function
 *   • shouldKeepAlive      — HTTP/1.1 keep-alive vs HTTP/1.0 / Connection: close
 *
 * Exports CommonJS AND window.Perch.
 */

(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.Perch = api;
})(this, function () {

  const CRLF = '\r\n';

  // ---- Status reason phrases (RFC 7231 + common) -------------------------
  const REASONS = {
    200: 'OK', 201: 'Created', 204: 'No Content', 206: 'Partial Content',
    301: 'Moved Permanently', 302: 'Found', 304: 'Not Modified',
    400: 'Bad Request', 401: 'Unauthorized', 403: 'Forbidden',
    404: 'Not Found', 405: 'Method Not Allowed', 408: 'Request Timeout',
    411: 'Length Required', 413: 'Payload Too Large', 414: 'URI Too Long',
    415: 'Unsupported Media Type', 426: 'Upgrade Required',
    431: 'Request Header Fields Too Large', 500: 'Internal Server Error',
    501: 'Not Implemented', 505: 'HTTP Version Not Supported',
  };
  function reasonFor(code) { return REASONS[code] || 'Unknown'; }

  // ---- percent-decoding --------------------------------------------------
  // Decode %XX escapes. `plus` controls whether '+' means a space (true for
  // query-string components, false for path segments). Invalid escapes are
  // left verbatim rather than throwing, which is what tolerant servers do.
  const HEX = '0123456789abcdefABCDEF';
  function percentDecode(str, plus) {
    let out = '';
    for (let i = 0; i < str.length; i++) {
      const c = str[i];
      if (c === '%' && i + 2 < str.length && HEX.indexOf(str[i + 1]) >= 0 && HEX.indexOf(str[i + 2]) >= 0) {
        out += String.fromCharCode(parseInt(str.substr(i + 1, 2), 16));
        i += 2;
      } else if (c === '+' && plus) {
        out += ' ';
      } else {
        out += c;
      }
    }
    return out;
  }

  // ---- query string → { key: value | [values] } -------------------------
  function parseQuery(qs) {
    const out = {};
    if (!qs) return out;
    for (const pair of qs.split('&')) {
      if (pair === '') continue;
      const eq = pair.indexOf('=');
      let k, v;
      if (eq === -1) { k = pair; v = ''; }
      else { k = pair.slice(0, eq); v = pair.slice(eq + 1); }
      k = percentDecode(k, true);
      v = percentDecode(v, true);
      if (Object.prototype.hasOwnProperty.call(out, k)) {
        if (Array.isArray(out[k])) out[k].push(v);
        else out[k] = [out[k], v];
      } else {
        out[k] = v;
      }
    }
    return out;
  }

  // ---- request-target → { rawPath, path, query, queryString } ------------
  function parseTarget(target) {
    // A fragment is never meant for the server; strip it from the whole target
    // before anything else.
    const hash = target.indexOf('#');
    if (hash >= 0) target = target.slice(0, hash);
    let rawPath = target, queryString = '';
    const q = target.indexOf('?');
    if (q >= 0) { rawPath = target.slice(0, q); queryString = target.slice(q + 1); }
    // Decode each path segment individually so an encoded %2F does not become a
    // separator (the standard path-vs-%2F distinction).
    const path = rawPath.split('/').map((s) => percentDecode(s, false)).join('/');
    return { rawPath, path, query: parseQuery(queryString), queryString };
  }

  // ---- HeaderMap: case-insensitive, order-preserving ---------------------
  class HeaderMap {
    constructor() { this._list = []; this._idx = new Map(); } // _idx: lower → [positions]
    static _norm(name) { return String(name).toLowerCase(); }

    append(name, value) {
      const key = HeaderMap._norm(name);
      this._list.push([name, String(value)]);
      const arr = this._idx.get(key) || [];
      arr.push(this._list.length - 1);
      this._idx.set(key, arr);
      return this;
    }
    set(name, value) {
      this.delete(name);
      return this.append(name, value);
    }
    has(name) { return this._idx.has(HeaderMap._norm(name)); }
    // First value for a name, or null.
    get(name) {
      const arr = this._idx.get(HeaderMap._norm(name));
      if (!arr || !arr.length) return null;
      return this._list[arr[0]][1];
    }
    // All values for a name.
    all(name) {
      const arr = this._idx.get(HeaderMap._norm(name)) || [];
      return arr.map((i) => this._list[i][1]);
    }
    // RFC 7230: multiple headers of the same name are equivalent to one header
    // with the values joined by ", ".
    combined(name) {
      const a = this.all(name);
      return a.length ? a.join(', ') : null;
    }
    delete(name) {
      const key = HeaderMap._norm(name);
      if (!this._idx.has(key)) return;
      const drop = new Set(this._idx.get(key));
      this._list = this._list.filter((_, i) => !drop.has(i));
      this._reindex();
    }
    _reindex() {
      this._idx = new Map();
      this._list.forEach(([n], i) => {
        const key = HeaderMap._norm(n);
        const arr = this._idx.get(key) || [];
        arr.push(i); this._idx.set(key, arr);
      });
    }
    entries() { return this._list.map((p) => [p[0], p[1]]); }
    get size() { return this._list.length; }
    toObject() { // lower-cased, combined — convenient for tests/inspection
      const o = {};
      for (const key of this._idx.keys()) o[key] = this.combined(key);
      return o;
    }
  }

  // ---- a parse error carries the status the server should answer with ----
  function parseError(status, message) {
    return { error: true, status, message, reason: reasonFor(status) };
  }

  // ---- chunked transfer-decoding (incremental) ---------------------------
  // Decode a chunked body sitting in `buf` starting at `start`. Returns
  //   { body, end }         when a complete chunked body is present (end = index
  //                         just past the terminating CRLF),
  //   null                  when more bytes are needed, or
  //   a parseError(...)     when the framing is broken.
  function decodeChunked(buf, start, maxBody) {
    let i = start, body = '';
    for (;;) {
      const nl = buf.indexOf(CRLF, i);
      if (nl === -1) return null;                 // need the size line
      let sizeLine = buf.slice(i, nl);
      const semi = sizeLine.indexOf(';');          // drop chunk extensions
      if (semi >= 0) sizeLine = sizeLine.slice(0, semi);
      sizeLine = sizeLine.trim();
      if (!/^[0-9a-fA-F]+$/.test(sizeLine)) return parseError(400, 'bad chunk size');
      const size = parseInt(sizeLine, 16);
      const dataStart = nl + 2;
      if (size === 0) {
        // last-chunk: optional trailer headers, then a final CRLF
        const end = buf.indexOf(CRLF + CRLF, nl); // size line CRLF + (trailers) CRLF
        // Simple case: "0\r\n\r\n" — the trailer block ends at the first CRLFCRLF
        // at/after the size line.
        const trailerEnd = buf.indexOf(CRLF, dataStart);
        if (trailerEnd === -1) return null;
        // Find the blank line terminating any trailers.
        let j = dataStart;
        for (;;) {
          const tnl = buf.indexOf(CRLF, j);
          if (tnl === -1) return null;
          if (tnl === j) { return { body, end: tnl + 2 }; } // blank line → done
          j = tnl + 2;
        }
        void end;
      }
      if (buf.length < dataStart + size + 2) return null; // chunk data + CRLF
      body += buf.slice(dataStart, dataStart + size);
      if (maxBody != null && body.length > maxBody) return parseError(413, 'body too large');
      if (buf.slice(dataStart + size, dataStart + size + 2) !== CRLF) return parseError(400, 'chunk not CRLF-terminated');
      i = dataStart + size + 2;
    }
  }

  // ---- the incremental request parser ------------------------------------
  class RequestParser {
    constructor(opts) {
      opts = opts || {};
      this.buf = '';
      this.maxHeaderBytes = opts.maxHeaderBytes || 64 * 1024;
      this.maxBodyBytes = opts.maxBodyBytes != null ? opts.maxBodyBytes : 10 * 1024 * 1024;
      this.fatal = null; // once set, the connection is poisoned
    }

    // Feed a chunk of bytes. Returns an array whose entries are either a parsed
    // request object or a parseError. On the first error, parsing stops.
    feed(chunk) {
      if (this.fatal) return [];
      if (chunk) this.buf += chunk;
      const out = [];
      for (;;) {
        const r = this._tryOne();
        if (r === null) break;              // need more bytes
        out.push(r);
        if (r.error) { this.fatal = r; break; }
      }
      return out;
    }

    _tryOne() {
      const headerEnd = this.buf.indexOf(CRLF + CRLF);
      if (headerEnd === -1) {
        if (this.buf.length > this.maxHeaderBytes) return parseError(431, 'headers too large');
        return null;
      }
      if (headerEnd > this.maxHeaderBytes) return parseError(431, 'headers too large');

      const head = this.buf.slice(0, headerEnd);
      const rawLines = head.split(CRLF);
      const requestLine = rawLines[0];

      // Request line: METHOD SP request-target SP HTTP-version
      const parts = requestLine.split(' ');
      if (parts.length !== 3) return parseError(400, 'malformed request line');
      const [method, target, version] = parts;
      if (!/^[A-Z]+$/.test(method)) return parseError(400, 'bad method');
      const vm = /^HTTP\/(\d)\.(\d)$/.exec(version);
      if (!vm) return parseError(400, 'bad http version');
      const major = +vm[1], minor = +vm[2];
      if (major !== 1) return parseError(505, 'only HTTP/1.x supported');

      // Headers. Obsolete line folding (a continuation line starting with SP/HT)
      // is rejected per RFC 7230.
      const headers = new HeaderMap();
      for (let i = 1; i < rawLines.length; i++) {
        const line = rawLines[i];
        if (line === '') continue;
        if (line[0] === ' ' || line[0] === '\t') return parseError(400, 'obsolete header folding');
        const colon = line.indexOf(':');
        if (colon <= 0) return parseError(400, 'bad header line');
        const name = line.slice(0, colon);
        if (!/^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(name)) return parseError(400, 'bad header name');
        const value = line.slice(colon + 1).replace(/^[ \t]+|[ \t]+$/g, '');
        headers.append(name, value);
      }

      const bodyStart = headerEnd + 4;
      const te = headers.combined('transfer-encoding');
      const clRaw = headers.all('content-length');

      let body = '', consumedEnd;

      if (te && te.toLowerCase().split(',').map((s) => s.trim()).indexOf('chunked') >= 0) {
        const res = decodeChunked(this.buf, bodyStart, this.maxBodyBytes);
        if (res === null) return null;          // need more
        if (res.error) return res;
        body = res.body; consumedEnd = res.end;
      } else if (clRaw.length) {
        // All Content-Length values must agree and be valid.
        const uniq = Array.from(new Set(clRaw.map((s) => s.trim())));
        if (uniq.length !== 1 || !/^\d+$/.test(uniq[0])) return parseError(400, 'bad content-length');
        const len = parseInt(uniq[0], 10);
        if (len > this.maxBodyBytes) return parseError(413, 'body too large');
        if (this.buf.length - bodyStart < len) return null; // need more
        body = this.buf.slice(bodyStart, bodyStart + len);
        consumedEnd = bodyStart + len;
      } else {
        body = ''; consumedEnd = bodyStart;     // no body framing → empty body
      }

      this.buf = this.buf.slice(consumedEnd);

      const tgt = parseTarget(target);
      return {
        error: false,
        method,
        target,
        httpVersion: major + '.' + minor,
        httpMajor: major, httpMinor: minor,
        path: tgt.path,
        rawPath: tgt.rawPath,
        query: tgt.query,
        queryString: tgt.queryString,
        headers,
        body,
      };
    }
  }

  // ---- keep-alive decision ------------------------------------------------
  function shouldKeepAlive(req) {
    const conn = (req.headers.combined('connection') || '').toLowerCase();
    const tokens = conn.split(',').map((s) => s.trim());
    if (req.httpMinor >= 1) {                     // HTTP/1.1: keep-alive by default
      return tokens.indexOf('close') === -1;
    }
    return tokens.indexOf('keep-alive') >= 0;     // HTTP/1.0: close by default
  }

  // ---- Response -----------------------------------------------------------
  class Response {
    constructor(status) {
      this.status = status || 200;
      this.headers = new HeaderMap();
      this.body = '';
      this.keepAlive = null;   // decided by the server layer if left null
    }
    setStatus(code) { this.status = code; return this; }
    set(name, value) { this.headers.set(name, value); return this; }
    append(name, value) { this.headers.append(name, value); return this; }
    type(ct) { return this.set('Content-Type', ct); }
    send(text) { this.body = text == null ? '' : String(text); return this; }
    json(obj) { this.set('Content-Type', 'application/json'); this.body = stableStringify(obj); return this; }

    // Serialize to exact wire bytes. `opts.head` omits the body (HEAD requests)
    // but keeps the computed Content-Length, exactly as a real server does.
    serialize(opts) {
      opts = opts || {};
      const h = new HeaderMap();
      for (const [n, v] of this.headers.entries()) h.append(n, v);
      // Content-Length, unless the caller is doing chunked or already set one.
      const isChunked = (h.combined('transfer-encoding') || '').toLowerCase().indexOf('chunked') >= 0;
      if (!isChunked && !h.has('content-length') && this.status !== 204 && this.status !== 304) {
        h.set('Content-Length', String(this.body.length));
      }
      if (this.keepAlive != null && !h.has('connection')) {
        h.set('Connection', this.keepAlive ? 'keep-alive' : 'close');
      }
      let out = 'HTTP/1.1 ' + this.status + ' ' + (reasonFor(this.status)) + CRLF;
      for (const [n, v] of h.entries()) out += n + ': ' + v + CRLF;
      out += CRLF;
      if (!opts.head && this.status !== 204 && this.status !== 304) out += this.body;
      return out;
    }
  }

  // Build a Response from whatever a handler returned (a Response, a string, or
  // a plain object → JSON).
  function toResponse(ret) {
    if (ret instanceof Response) return ret;
    if (typeof ret === 'string') { const r = new Response(200); r.type('text/plain; charset=utf-8'); r.send(ret); return r; }
    if (ret && typeof ret === 'object') { const r = new Response(200); r.json(ret); return r; }
    return new Response(204);
  }

  // Deterministic JSON (sorted keys) so response bytes are reproducible/testable.
  function stableStringify(obj) {
    const seen = new Set();
    function enc(v) {
      if (v === null) return 'null';
      const t = typeof v;
      if (t === 'number') return Number.isFinite(v) ? String(v) : 'null';
      if (t === 'boolean') return v ? 'true' : 'false';
      if (t === 'string') return JSON.stringify(v);
      if (Array.isArray(v)) return '[' + v.map(enc).join(',') + ']';
      if (t === 'object') {
        if (seen.has(v)) throw new Error('cycle');
        seen.add(v);
        const keys = Object.keys(v).sort();
        const s = '{' + keys.map((k) => JSON.stringify(k) + ':' + enc(v[k])).join(',') + '}';
        seen.delete(v);
        return s;
      }
      return 'null';
    }
    return enc(obj);
  }

  // ---- Router -------------------------------------------------------------
  // Paths register as "/a/:id/b"; ":name" captures one segment, "*name" (only
  // as the final segment) captures the rest.
  function compilePath(pattern) {
    const segs = pattern.split('/').filter((s, i) => !(i === 0 && s === ''));
    return segs.map((s) => {
      if (s[0] === ':') return { type: 'param', name: s.slice(1) };
      if (s[0] === '*') return { type: 'wild', name: s.slice(1) || 'rest' };
      return { type: 'lit', value: s };
    });
  }
  class Router {
    constructor() { this.routes = []; }
    add(method, pattern, handler) { this.routes.push({ method: method.toUpperCase(), segs: compilePath(pattern), handler, pattern }); return this; }
    get(p, h) { return this.add('GET', p, h); }
    post(p, h) { return this.add('POST', p, h); }
    put(p, h) { return this.add('PUT', p, h); }
    delete(p, h) { return this.add('DELETE', p, h); }

    _matchPath(segs, parts) {
      const params = {};
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i];
        if (s.type === 'wild') { params[s.name] = parts.slice(i).join('/'); return params; }
        if (i >= parts.length) return null;
        if (s.type === 'lit') { if (s.value !== parts[i]) return null; }
        else if (s.type === 'param') { params[s.name] = parts[i]; }
      }
      return parts.length === segs.length ? params : null;
    }

    // Returns { handler, params } | { allow: [...] } (path matched, method not) | null
    match(method, path) {
      const parts = path.split('/').filter((s, i) => !(i === 0 && s === ''));
      const allow = new Set();
      for (const r of this.routes) {
        const params = this._matchPath(r.segs, parts);
        if (params !== null) {
          if (r.method === method) return { handler: r.handler, params };
          allow.add(r.method);
          if (method === 'HEAD' && r.method === 'GET') return { handler: r.handler, params, head: true };
        }
      }
      if (allow.size) return { allow: Array.from(allow).sort() };
      return null;
    }
  }

  // ---- handle(): the pure request → Response function --------------------
  function handle(req, router) {
    let m;
    try { m = router.match(req.method, req.path); }
    catch (e) { const r = new Response(500); r.type('text/plain; charset=utf-8'); r.send('Internal Server Error'); return r; }

    if (m === null) { const r = new Response(404); r.type('text/plain; charset=utf-8'); r.send('Not Found'); return r; }
    if (m.allow) {
      const r = new Response(405);
      r.set('Allow', m.allow.join(', '));
      r.type('text/plain; charset=utf-8'); r.send('Method Not Allowed');
      return r;
    }
    let ret;
    try { ret = m.handler(req, m.params); }
    catch (e) { const r = new Response(500); r.type('text/plain; charset=utf-8'); r.send('Internal Server Error'); return r; }
    const res = toResponse(ret);
    if (m.head) res._head = true;   // signal to the server layer to drop the body
    return res;
  }

  return {
    CRLF, REASONS, reasonFor,
    percentDecode, parseQuery, parseTarget,
    HeaderMap, RequestParser, decodeChunked,
    shouldKeepAlive, Response, toResponse, stableStringify,
    Router, compilePath, handle,
  };
});
