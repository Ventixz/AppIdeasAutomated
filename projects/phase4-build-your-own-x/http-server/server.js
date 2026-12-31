'use strict';
/*
 * server.js — the Node-only TCP glue that pumps a real socket through the
 * dependency-free protocol engine in perch-core.js.
 *
 * This is the ONLY file that touches the operating system (`net`). Everything
 * that defines HTTP — parsing, framing, routing, serialization — lives in the
 * engine and runs unchanged in the browser. Here we just:
 *   • accept TCP connections,
 *   • set latin1 so a byte is a char (binary-safe for the string engine),
 *   • feed each chunk to a per-connection RequestParser,
 *   • call handle() for every complete request,
 *   • write back serialized responses, honouring keep-alive and pipelining,
 *   • add a Date header and a Server name (the realistic bits a server adds),
 *   • and close the socket on a fatal parse error or when keep-alive is off.
 */

const net = require('net');
const Perch = require('./perch-core');

function createServer(router, opts) {
  opts = opts || {};
  const keepAliveTimeout = opts.keepAliveTimeout != null ? opts.keepAliveTimeout : 5000;
  const serverName = opts.serverName || 'Perch';
  const withDate = opts.date !== false;

  const srv = net.createServer((socket) => {
    socket.setEncoding('latin1');
    const parser = new Perch.RequestParser({
      maxHeaderBytes: opts.maxHeaderBytes,
      maxBodyBytes: opts.maxBodyBytes,
    });
    let closing = false;

    function writeResponse(res, headRequest) {
      if (withDate && !res.headers.has('date')) res.set('Date', new Date().toUTCString());
      if (!res.headers.has('server')) res.set('Server', serverName);
      const head = headRequest || res._head === true;
      socket.write(res.serialize({ head }));
    }

    socket.on('data', (chunk) => {
      if (closing) return;
      const items = parser.feed(chunk);
      for (const item of items) {
        if (item.error) {
          const res = new Perch.Response(item.status);
          res.type('text/plain; charset=utf-8');
          res.send(item.reason);
          res.keepAlive = false;
          writeResponse(res, false);
          closing = true;
          socket.end();
          return;
        }
        const keep = Perch.shouldKeepAlive(item);
        const res = Perch.handle(item, router);
        res.keepAlive = keep;
        writeResponse(res, item.method === 'HEAD');
        if (!keep) { closing = true; socket.end(); return; }
      }
      if (!closing && keepAliveTimeout > 0) socket.setTimeout(keepAliveTimeout);
    });

    socket.on('timeout', () => { socket.end(); });
    socket.on('error', () => { /* client vanished — ignore */ });
  });

  return srv;
}

module.exports = { createServer };
