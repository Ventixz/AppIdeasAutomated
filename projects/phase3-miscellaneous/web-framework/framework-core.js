'use strict';

/*
 * framework-core.js — a tiny Express-style web framework, built from nothing.
 *
 * The whole thing is pure logic: path compilation, URL/query parsing and a
 * layered middleware dispatcher. There is **no** `require('http')` in the hot
 * path — `createApp()` returns a plain `(req, res)` function, so the engine runs
 * against Node's real ServerResponse, a fake one in the tests, or anything that
 * implements the five-method response shape (`statusCode`, `setHeader`,
 * `getHeader`, `end`, and `headers` on the request). `listen()` is the only
 * place the `http` module is touched, and it's lazy.
 *
 * Exports: createApp, Router, compilePath, matchPath, parseQuery, parseUrl,
 * createError, METHODS.
 */

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];

// ---------------------------------------------------------------------------
// URL + query parsing (pure)
// ---------------------------------------------------------------------------

function safeDecode(s) {
  try {
    return decodeURIComponent(s);
  } catch (_) {
    return s; // malformed %xx — hand back the raw text rather than throwing
  }
}

/**
 * Parse `a=1&b=2&b=3` into an object. Repeated keys collapse into an array, `+`
 * decodes to a space, values are percent-decoded, and a leading `?` is allowed.
 */
function parseQuery(qs) {
  const out = {};
  if (!qs) return out;
  if (qs.charCodeAt(0) === 0x3f) qs = qs.slice(1); // leading '?'
  if (qs === '') return out;
  const pairs = qs.split('&');
  for (let i = 0; i < pairs.length; i++) {
    const pair = pairs[i];
    if (pair === '') continue;
    const eq = pair.indexOf('=');
    let k;
    let v;
    if (eq === -1) {
      k = pair;
      v = '';
    } else {
      k = pair.slice(0, eq);
      v = pair.slice(eq + 1);
    }
    k = safeDecode(k.replace(/\+/g, ' '));
    v = safeDecode(v.replace(/\+/g, ' '));
    if (Object.prototype.hasOwnProperty.call(out, k)) {
      if (Array.isArray(out[k])) out[k].push(v);
      else out[k] = [out[k], v];
    } else {
      out[k] = v;
    }
  }
  return out;
}

/** Split a raw request URL into `{ pathname, search, query }`. */
function parseUrl(url) {
  if (typeof url !== 'string' || url === '') url = '/';
  // Drop a fragment if one somehow arrives.
  const hash = url.indexOf('#');
  if (hash !== -1) url = url.slice(0, hash);
  const q = url.indexOf('?');
  let pathname;
  let search;
  if (q === -1) {
    pathname = url;
    search = '';
  } else {
    pathname = url.slice(0, q);
    search = url.slice(q);
  }
  if (pathname === '') pathname = '/';
  return { pathname, search, query: parseQuery(search) };
}

// ---------------------------------------------------------------------------
// Path compilation (pure) — the piece most likely to be subtly wrong
// ---------------------------------------------------------------------------

function escapeRegExp(s) {
  return s.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Compile a route pattern into a RegExp plus the ordered list of capture keys.
 *
 *   /users/:id            -> captures { id }
 *   /users/:id?           -> optional, matches /users and /users/42
 *   /files/*              -> wildcard, captures positional key "0" (may span /)
 *   /a/:b/c/:d            -> two named captures
 *   a real RegExp         -> used verbatim, no keys
 *
 * `end: true` (routes) anchors the whole path with an optional trailing slash.
 * `end: false` (mounts/middleware) matches a prefix ending on a `/` boundary,
 * so `/api` matches `/api` and `/api/x` but not `/apible`.
 */
function compilePath(path, opts) {
  opts = opts || {};
  const end = opts.end !== false;
  const sensitive = !!opts.sensitive;

  if (path instanceof RegExp) {
    return { regexp: path, keys: [], source: path, isRegExp: true };
  }
  if (typeof path !== 'string') {
    throw new TypeError('Path must be a string or RegExp');
  }

  const keys = [];
  let pattern = '';
  let i = 0;
  while (i < path.length) {
    const c = path[i];
    if (c === ':') {
      let j = i + 1;
      let name = '';
      while (j < path.length && /[A-Za-z0-9_]/.test(path[j])) {
        name += path[j];
        j++;
      }
      if (name === '') throw new TypeError('Missing parameter name at index ' + i + ' in "' + path + '"');
      let optional = false;
      if (path[j] === '?') {
        optional = true;
        j++;
      }
      keys.push({ name, optional });
      if (optional) {
        // Fold the preceding slash into the optional group so `/u/:id?`
        // matches `/u` as well as `/u/42`.
        if (pattern.charCodeAt(pattern.length - 1) === 0x2f) pattern = pattern.slice(0, -1);
        pattern += '(?:/([^/]+?))?';
      } else {
        pattern += '([^/]+?)';
      }
      i = j;
    } else if (c === '*') {
      keys.push({ name: String(keys.filter((k) => k.wildcard).length), optional: true, wildcard: true });
      pattern += '(.*)';
      i++;
    } else {
      pattern += escapeRegExp(c);
      i++;
    }
  }

  let regexpSource;
  if (end) {
    regexpSource = '^' + pattern + '/?$';
  } else {
    // Prefix match for mounts. Strip a trailing slash so `/` mounts everywhere
    // and the boundary lookahead does the real work.
    let p = pattern;
    if (p.length > 1 && p.charCodeAt(p.length - 1) === 0x2f) p = p.slice(0, -1);
    if (p === '/') p = '';
    regexpSource = '^' + p + '(?=/|$)';
  }

  const flags = sensitive ? '' : 'i';
  return { regexp: new RegExp(regexpSource, flags), keys, source: path, isRegExp: false };
}

/**
 * Run a compiled pattern against a pathname. Returns `{ params, matched }` or
 * `null`. Captured values are percent-decoded.
 */
function matchPath(compiled, pathname) {
  const m = compiled.regexp.exec(pathname);
  if (!m) return null;
  const params = {};
  for (let i = 0; i < compiled.keys.length; i++) {
    const key = compiled.keys[i];
    const raw = m[i + 1];
    params[key.name] = raw === undefined ? undefined : safeDecode(raw);
  }
  return { params, matched: m[0] };
}

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

function createError(status, message) {
  const err = new Error(message || String(status));
  err.status = status;
  err.statusCode = status;
  err.expose = status < 500;
  return err;
}

// ---------------------------------------------------------------------------
// Router — the layered middleware dispatcher
// ---------------------------------------------------------------------------

class Layer {
  constructor(method, path, handler, isMiddleware, sensitive) {
    if (typeof handler !== 'function' && !(handler && handler.__isRouter)) {
      throw new TypeError('Handler must be a function or a Router, got ' + typeof handler);
    }
    this.method = method ? method.toUpperCase() : null; // null → any method
    this.handler = handler;
    this.isMiddleware = !!isMiddleware;
    this.router = handler && handler.__isRouter ? handler : null;
    // Arity-4 non-router functions are error handlers.
    this.isErrorHandler = !this.router && handler.length === 4;
    this.compiled = compilePath(path, { end: !isMiddleware, sensitive });
    this.path = path;
  }
}

class Router {
  constructor(opts) {
    this.stack = [];
    this.sensitive = !!(opts && opts.sensitive);
    this.__isRouter = true;
  }

  use(path, ...handlers) {
    if (typeof path === 'function' || (path && path.__isRouter)) {
      handlers.unshift(path);
      path = '/';
    }
    if (handlers.length === 0) throw new TypeError('Router.use requires a middleware function');
    for (const h of handlers) {
      this.stack.push(new Layer(null, path, h, true, this.sensitive));
    }
    return this;
  }

  _route(method, path, handlers) {
    if (handlers.length === 0) throw new TypeError('A route requires at least one handler');
    for (const h of handlers) {
      this.stack.push(new Layer(method, path, h, false, this.sensitive));
    }
    return this;
  }

  all(path, ...handlers) {
    return this._route(null, path, handlers);
  }

  handle(req, res, out) {
    const stack = this.stack;
    const parentUrl = req.url;
    const parentParams = req.params || {};
    let idx = 0;

    const done =
      out ||
      function (err) {
        req.url = parentUrl;
        finalHandler(err, req, res);
      };

    function next(err) {
      // 'router' bails out of this whole router; 'route' just advances.
      if (err === 'router') {
        req.url = parentUrl;
        return done();
      }
      const realErr = err && err !== 'route' ? err : null;

      const layer = stack[idx++];
      if (!layer) {
        req.url = parentUrl;
        return done(realErr);
      }

      const parsed = parseUrl(req.url);
      const pathname = parsed.pathname;
      const match = matchPath(layer.compiled, pathname);
      if (!match) return next(err);

      // Error vs. normal layer gating.
      if (realErr) {
        if (!layer.isErrorHandler) return next(err);
      } else if (layer.isErrorHandler) {
        return next(err);
      }

      // Method filtering for routes (middleware ignores method).
      if (!layer.isMiddleware && layer.method) {
        const method = req.method ? req.method.toUpperCase() : 'GET';
        const methodOk = layer.method === method || (method === 'HEAD' && layer.method === 'GET');
        if (!methodOk) return next(err);
      }

      req.params = Object.assign({}, parentParams, match.params);
      req.query = parsed.query;
      req.path = pathname;

      if (layer.router) {
        // Strip the matched mount prefix so the sub-router sees a local URL.
        const matchedLen = match.matched.length;
        let sub = pathname.slice(matchedLen);
        if (sub === '' || sub[0] !== '/') sub = '/' + sub;
        req.url = sub + parsed.search;
        return layer.router.handle(req, res, function (e) {
          req.url = parentUrl;
          next(e);
        });
      }

      try {
        if (layer.isErrorHandler) {
          layer.handler(realErr, req, res, next);
        } else {
          layer.handler(req, res, next);
        }
      } catch (e) {
        next(e);
      }
    }

    next();
  }
}

// Attach get/post/put/... to the Router prototype.
for (const m of METHODS) {
  const name = m.toLowerCase();
  Router.prototype[name] = function (path, ...handlers) {
    return this._route(m, path, handlers);
  };
}

// ---------------------------------------------------------------------------
// Request / response decoration
// ---------------------------------------------------------------------------

function decorateRequest(req) {
  const parsed = parseUrl(req.url || '/');
  req.path = parsed.pathname;
  req.query = parsed.query;
  req.search = parsed.search;
  if (!req.params) req.params = {};
  req.get = req.header = function (name) {
    const h = this.headers || {};
    return h[String(name).toLowerCase()];
  };
  return req;
}

const MIME = {
  json: 'application/json; charset=utf-8',
  html: 'text/html; charset=utf-8',
  text: 'text/plain; charset=utf-8',
  txt: 'text/plain; charset=utf-8',
  css: 'text/css; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
};

function normalizeType(t) {
  if (t.indexOf('/') !== -1) return t;
  return MIME[t] || t;
}

function decorateResponse(res) {
  res.status = function (code) {
    this.statusCode = code;
    return this;
  };
  res.set = res.header = function (field, val) {
    if (field && typeof field === 'object') {
      for (const k of Object.keys(field)) this.setHeader(k, field[k]);
    } else {
      this.setHeader(field, val);
    }
    return this;
  };
  res.type = function (t) {
    this.setHeader('Content-Type', normalizeType(t));
    return this;
  };
  res.json = function (obj) {
    if (!this.getHeader('Content-Type')) this.setHeader('Content-Type', MIME.json);
    this.__sent = true;
    this.end(JSON.stringify(obj === undefined ? null : obj));
    return this;
  };
  res.send = function (body) {
    if (body === null || body === undefined) body = '';
    if (typeof body === 'object' && !(typeof Buffer !== 'undefined' && Buffer.isBuffer(body))) {
      return this.json(body);
    }
    if (!this.getHeader('Content-Type')) this.setHeader('Content-Type', MIME.html);
    this.__sent = true;
    this.end(typeof body === 'string' ? body : String(body));
    return this;
  };
  res.redirect = function (status, url) {
    if (url === undefined) {
      url = status;
      status = 302;
    }
    this.statusCode = status;
    this.setHeader('Location', url);
    this.__sent = true;
    this.end('');
    return this;
  };
  return res;
}

function finalHandler(err, req, res) {
  if (res.__sent || res.finished || res.writableEnded) return;
  if (err) {
    const status = err.status || err.statusCode || 500;
    res.statusCode = status;
    if (!res.getHeader('Content-Type')) res.setHeader('Content-Type', MIME.text);
    const msg = status >= 500 ? 'Internal Server Error' : err.message || String(status);
    res.__sent = true;
    res.end(status + ' ' + msg);
  } else {
    res.statusCode = 404;
    if (!res.getHeader('Content-Type')) res.setHeader('Content-Type', MIME.text);
    res.__sent = true;
    res.end('404 Not Found — Cannot ' + (req.method || 'GET') + ' ' + (req.path || req.url || '/'));
  }
}

// ---------------------------------------------------------------------------
// The app factory
// ---------------------------------------------------------------------------

function createApp(opts) {
  const router = new Router(opts);

  function app(req, res) {
    decorateRequest(req);
    decorateResponse(res);
    router.handle(req, res, function (err) {
      finalHandler(err, req, res);
    });
  }

  app.use = function (...a) {
    router.use(...a);
    return app;
  };
  app.all = function (...a) {
    router.all(...a);
    return app;
  };
  for (const m of METHODS) {
    const name = m.toLowerCase();
    app[name] = function (...a) {
      router[name](...a);
      return app;
    };
  }
  app.handle = app;
  app.router = router;
  app.listen = function (...args) {
    const http = require('http');
    const server = http.createServer(app);
    return server.listen(...args);
  };
  return app;
}

module.exports = {
  createApp,
  Router,
  compilePath,
  matchPath,
  parseQuery,
  parseUrl,
  createError,
  normalizeType,
  METHODS,
};
