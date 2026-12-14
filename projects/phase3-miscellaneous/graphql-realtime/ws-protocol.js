/*
 * ws-protocol.js — the WebSocket wire protocol (RFC 6455), built from scratch.
 *
 * This file has NO dependencies — not even Node's `crypto`. It implements the
 * three things a WebSocket server needs at the protocol level:
 *
 *   1. SHA-1 + base64         — to compute the Sec-WebSocket-Accept handshake
 *                               value (pure JS, so it is testable anywhere).
 *   2. computeAcceptValue()   — the opening-handshake response key.
 *   3. encodeFrame()/decoder  — the frame format: FIN, opcode, mask, length,
 *                               and client→server unmasking.
 *
 * It works in Node and the browser alike. ws-server.js layers Node's `net`/
 * `http` on top of this to make an actual listening server; the protocol logic
 * itself lives here and is unit-tested headless.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.WSProtocol = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /* --------------------------------------------------------------------- *
   * SHA-1 — RFC 3174. Operates on an array of bytes, returns 20 bytes.    *
   * --------------------------------------------------------------------- */
  function sha1Bytes(bytes) {
    // Pre-processing: pad message so its length ≡ 448 (mod 512) then append
    // the original length as a 64-bit big-endian integer.
    const ml = bytes.length * 8;
    const withOne = bytes.slice();
    withOne.push(0x80);
    while (withOne.length % 64 !== 56) withOne.push(0x00);
    // 64-bit length (we only use the low 32 bits meaningfully for our sizes).
    for (let i = 7; i >= 0; i--) withOne.push((ml / Math.pow(2, 8 * i)) & 0xff);

    let h0 = 0x67452301, h1 = 0xEFCDAB89, h2 = 0x98BADCFE, h3 = 0x10325476, h4 = 0xC3D2E1F0;
    const rotl = (n, s) => ((n << s) | (n >>> (32 - s))) >>> 0;

    for (let chunk = 0; chunk < withOne.length; chunk += 64) {
      const w = new Array(80);
      for (let i = 0; i < 16; i++) {
        const j = chunk + i * 4;
        w[i] = ((withOne[j] << 24) | (withOne[j + 1] << 16) | (withOne[j + 2] << 8) | (withOne[j + 3])) >>> 0;
      }
      for (let i = 16; i < 80; i++) w[i] = rotl((w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16]) >>> 0, 1);

      let a = h0, b = h1, c = h2, d = h3, e = h4;
      for (let i = 0; i < 80; i++) {
        let f, k;
        if (i < 20) { f = (b & c) | (~b & d); k = 0x5A827999; }
        else if (i < 40) { f = b ^ c ^ d; k = 0x6ED9EBA1; }
        else if (i < 60) { f = (b & c) | (b & d) | (c & d); k = 0x8F1BBCDC; }
        else { f = b ^ c ^ d; k = 0xCA62C1D6; }
        const tmp = (rotl(a, 5) + f + e + k + w[i]) >>> 0;
        e = d; d = c; c = rotl(b, 30); b = a; a = tmp;
      }
      h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0;
      h3 = (h3 + d) >>> 0; h4 = (h4 + e) >>> 0;
    }

    const out = [];
    for (const h of [h0, h1, h2, h3, h4]) {
      out.push((h >>> 24) & 0xff, (h >>> 16) & 0xff, (h >>> 8) & 0xff, h & 0xff);
    }
    return out;
  }

  /* --------------------------------------------------------------------- *
   * base64 — encode an array of bytes.                                    *
   * --------------------------------------------------------------------- */
  const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  function base64Encode(bytes) {
    let out = '';
    for (let i = 0; i < bytes.length; i += 3) {
      const b0 = bytes[i];
      const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
      const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
      const triple = (b0 << 16) | (b1 << 8) | b2;
      out += B64[(triple >>> 18) & 0x3f];
      out += B64[(triple >>> 12) & 0x3f];
      out += i + 1 < bytes.length ? B64[(triple >>> 6) & 0x3f] : '=';
      out += i + 2 < bytes.length ? B64[triple & 0x3f] : '=';
    }
    return out;
  }

  function stringToBytes(str) {
    const out = [];
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
      else out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    }
    return out;
  }

  function bytesToString(bytes) {
    // UTF-8 decode.
    let out = '';
    let i = 0;
    while (i < bytes.length) {
      const b = bytes[i++];
      if (b < 0x80) out += String.fromCharCode(b);
      else if (b < 0xe0) out += String.fromCharCode(((b & 0x1f) << 6) | (bytes[i++] & 0x3f));
      else out += String.fromCharCode(((b & 0x0f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f));
    }
    return out;
  }

  // The magic GUID from RFC 6455 §1.3.
  const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

  /** Compute Sec-WebSocket-Accept from the client's Sec-WebSocket-Key. */
  function computeAcceptValue(secWebSocketKey) {
    const digest = sha1Bytes(stringToBytes(secWebSocketKey + WS_GUID));
    return base64Encode(digest);
  }

  /** Build the HTTP 101 upgrade response for a given key (and optional subprotocol). */
  function buildHandshakeResponse(secWebSocketKey, protocol) {
    const accept = computeAcceptValue(secWebSocketKey);
    const lines = [
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${accept}`,
    ];
    if (protocol) lines.push(`Sec-WebSocket-Protocol: ${protocol}`);
    return lines.join('\r\n') + '\r\n\r\n';
  }

  // Opcodes.
  const OPCODES = { continuation: 0x0, text: 0x1, binary: 0x2, close: 0x8, ping: 0x9, pong: 0xa };

  /**
   * Encode a single (unfragmented) frame. `payloadBytes` is an array of bytes.
   * Server→client frames are never masked (RFC 6455 §5.1); set opts.mask to
   * emulate a client frame (used by the from-scratch client in cli.js/tests).
   */
  function encodeFrame(payloadBytes, opts = {}) {
    const opcode = opts.opcode != null ? opts.opcode : OPCODES.text;
    const fin = opts.fin === false ? 0 : 1;
    const mask = !!opts.mask;
    const len = payloadBytes.length;
    const out = [];

    out.push((fin << 7) | (opcode & 0x0f));

    let lenByte = mask ? 0x80 : 0x00;
    if (len < 126) {
      out.push(lenByte | len);
    } else if (len < 65536) {
      out.push(lenByte | 126, (len >> 8) & 0xff, len & 0xff);
    } else {
      out.push(lenByte | 127, 0, 0, 0, 0, (len >>> 24) & 0xff, (len >>> 16) & 0xff, (len >>> 8) & 0xff, len & 0xff);
    }

    if (mask) {
      const key = opts.maskKey || [
        (Math.random() * 256) | 0, (Math.random() * 256) | 0,
        (Math.random() * 256) | 0, (Math.random() * 256) | 0,
      ];
      out.push(key[0], key[1], key[2], key[3]);
      for (let i = 0; i < len; i++) out.push(payloadBytes[i] ^ key[i % 4]);
    } else {
      for (let i = 0; i < len; i++) out.push(payloadBytes[i]);
    }
    return out;
  }

  function encodeTextFrame(str, opts = {}) {
    return encodeFrame(stringToBytes(str), Object.assign({ opcode: OPCODES.text }, opts));
  }

  function encodeCloseFrame(code = 1000, reason = '', opts = {}) {
    const bytes = [(code >> 8) & 0xff, code & 0xff].concat(stringToBytes(reason));
    return encodeFrame(bytes, Object.assign({ opcode: OPCODES.close }, opts));
  }

  /**
   * A streaming frame decoder. Feed it bytes with push(); it emits complete
   * frames via the onFrame callback. Handles partial frames across chunks,
   * the 7/16/64-bit length forms, and client masking (which it reverses).
   *
   *   const dec = new FrameDecoder((frame) => { ... });
   *   dec.push([ ...bytes ]);
   *
   * Each frame: { fin, opcode, payload: number[], text: string|null }.
   */
  class FrameDecoder {
    constructor(onFrame) {
      this.onFrame = onFrame;
      this.buf = [];
    }

    push(bytes) {
      for (let i = 0; i < bytes.length; i++) this.buf.push(bytes[i] & 0xff);
      this._drain();
    }

    _drain() {
      // Keep extracting whole frames while enough bytes are buffered.
      // eslint-disable-next-line no-constant-condition
      while (true) {
        if (this.buf.length < 2) return;
        const b0 = this.buf[0];
        const b1 = this.buf[1];
        const fin = (b0 >> 7) & 1;
        const opcode = b0 & 0x0f;
        const masked = (b1 >> 7) & 1;
        let len = b1 & 0x7f;
        let offset = 2;

        if (len === 126) {
          if (this.buf.length < offset + 2) return;
          len = (this.buf[offset] << 8) | this.buf[offset + 1];
          offset += 2;
        } else if (len === 127) {
          if (this.buf.length < offset + 8) return;
          // Use low 32 bits (our payloads are small).
          len = 0;
          for (let k = 4; k < 8; k++) len = (len * 256) + this.buf[offset + k];
          offset += 8;
        }

        let maskKey = null;
        if (masked) {
          if (this.buf.length < offset + 4) return;
          maskKey = this.buf.slice(offset, offset + 4);
          offset += 4;
        }

        if (this.buf.length < offset + len) return; // wait for more bytes

        let payload = this.buf.slice(offset, offset + len);
        if (masked) payload = payload.map((b, i) => b ^ maskKey[i % 4]);

        this.buf = this.buf.slice(offset + len);

        const isText = opcode === OPCODES.text || opcode === OPCODES.continuation;
        this.onFrame({
          fin,
          opcode,
          payload,
          text: isText ? bytesToString(payload) : null,
        });
      }
    }
  }

  return {
    sha1Bytes,
    base64Encode,
    stringToBytes,
    bytesToString,
    computeAcceptValue,
    buildHandshakeResponse,
    encodeFrame,
    encodeTextFrame,
    encodeCloseFrame,
    FrameDecoder,
    OPCODES,
    WS_GUID,
  };
});
