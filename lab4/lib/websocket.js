'use strict';

/**
 * Минимальная реализация сервера WebSocket (RFC 6455) на чистом Node.js.
 * Без внешних зависимостей: только встроенные модули crypto и events.
 * Поддерживает текстовые сообщения, ping/pong, close и фрагментацию.
 */

const crypto = require('crypto');
const { EventEmitter } = require('events');

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_PAYLOAD = 64 * 1024; // 64 КБ на одно сообщение

class WebSocketConnection extends EventEmitter {
  constructor(socket) {
    super();
    this.socket = socket;
    this.isAlive = true;
    this.closed = false;
    this._closeEmitted = false;
    this.buffer = Buffer.alloc(0);
    this.fragments = [];
    this.fragmentOpcode = null;
    this.fragmentSize = 0;

    socket.setNoDelay(true);
    socket.on('data', (chunk) => this._onData(chunk));
    socket.on('close', () => this._onSocketClose());
    socket.on('error', () => {
      try { socket.destroy(); } catch (_) { /* ignore */ }
    });
  }

  get open() {
    return !this.closed && !this.socket.destroyed;
  }

  /** Отправить текстовое сообщение. */
  send(text) {
    if (!this.open) return false;
    return this._sendFrame(0x1, Buffer.from(String(text), 'utf8'));
  }

  /** Отправить ping-кадр (браузер автоматически ответит pong). */
  ping() {
    if (this.open) this._sendFrame(0x9, Buffer.alloc(0));
  }

  /** Корректно закрыть соединение. */
  close(code = 1000, reason = '') {
    if (this.closed) return;
    const reasonBuf = Buffer.from(String(reason), 'utf8').subarray(0, 123);
    const payload = Buffer.alloc(2 + reasonBuf.length);
    payload.writeUInt16BE(code, 0);
    reasonBuf.copy(payload, 2);
    this._sendFrame(0x8, payload);
    this.closed = true;
    try { this.socket.end(); } catch (_) { /* ignore */ }
    this._emitClose(code);
  }

  /** Аварийно разорвать соединение без close-кадра. */
  terminate() {
    const wasClosed = this.closed;
    this.closed = true;
    try { this.socket.destroy(); } catch (_) { /* ignore */ }
    if (!wasClosed) this._emitClose(1006);
  }

  _emitClose(code) {
    if (this._closeEmitted) return;
    this._closeEmitted = true;
    this.emit('close', code);
  }

  _onSocketClose() {
    if (this._closeEmitted) return;
    this.closed = true;
    this._emitClose(1006);
  }

  _sendFrame(opcode, payload) {
    if (this.socket.destroyed || !this.socket.writable) return false;
    const len = payload.length;
    let header;
    if (len < 126) {
      header = Buffer.alloc(2);
      header[1] = len;
    } else if (len < 65536) {
      header = Buffer.alloc(4);
      header[1] = 126;
      header.writeUInt16BE(len, 2);
    } else {
      header = Buffer.alloc(10);
      header[1] = 127;
      header.writeUInt32BE(0, 2);
      header.writeUInt32BE(len, 6);
    }
    header[0] = 0x80 | (opcode & 0x0f); // FIN = 1
    try {
      this.socket.write(Buffer.concat([header, payload]));
      return true;
    } catch (_) {
      return false;
    }
  }

  _onData(chunk) {
    if (this.closed) return;
    this.buffer = this.buffer.length
      ? Buffer.concat([this.buffer, chunk])
      : chunk;
    try {
      this._parseFrames();
    } catch (err) {
      this.close(1002, 'Protocol error');
    }
  }

  _parseFrames() {
    while (!this.closed) {
      const buf = this.buffer;
      if (buf.length < 2) return;

      const fin = (buf[0] & 0x80) !== 0;
      const opcode = buf[0] & 0x0f;
      const masked = (buf[1] & 0x80) !== 0;
      let len = buf[1] & 0x7f;
      let offset = 2;

      if (len === 126) {
        if (buf.length < 4) return;
        len = buf.readUInt16BE(2);
        offset = 4;
      } else if (len === 127) {
        if (buf.length < 10) return;
        const high = buf.readUInt32BE(2);
        const low = buf.readUInt32BE(6);
        if (high !== 0) return this.close(1009, 'Message too big');
        len = low;
        offset = 10;
      }

      if (len > MAX_PAYLOAD) return this.close(1009, 'Message too big');
      if (!masked) return this.close(1002, 'Client frames must be masked');

      const total = offset + 4 + len;
      if (buf.length < total) return;

      const mask = buf.subarray(offset, offset + 4);
      offset += 4;
      const payload = Buffer.from(buf.subarray(offset, offset + len));
      for (let i = 0; i < payload.length; i++) {
        payload[i] ^= mask[i & 3];
      }

      this.buffer = Buffer.from(buf.subarray(total));
      this._handleFrame(fin, opcode, payload);
    }
  }

  _handleFrame(fin, opcode, payload) {
    this.isAlive = true;

    switch (opcode) {
      case 0x0: { // continuation
        if (this.fragmentOpcode === null) return this.close(1002, 'Unexpected continuation');
        this.fragmentSize += payload.length;
        if (this.fragmentSize > MAX_PAYLOAD) return this.close(1009, 'Message too big');
        this.fragments.push(payload);
        if (fin) {
          const full = Buffer.concat(this.fragments);
          const op = this.fragmentOpcode;
          this.fragments = [];
          this.fragmentOpcode = null;
          this.fragmentSize = 0;
          if (op === 0x1) this.emit('message', full.toString('utf8'));
        }
        return;
      }
      case 0x1: // text
      case 0x2: { // binary
        if (this.fragmentOpcode !== null) return this.close(1002, 'Unexpected data frame');
        if (fin) {
          if (opcode === 0x1) this.emit('message', payload.toString('utf8'));
        } else {
          this.fragmentOpcode = opcode;
          this.fragments = [payload];
          this.fragmentSize = payload.length;
        }
        return;
      }
      case 0x8: { // close
        if (this.closed) return;
        let code = 1000;
        if (payload.length >= 2) {
          const c = payload.readUInt16BE(0);
          if (c >= 1000 && c <= 4999) code = c;
        }
        this._sendFrame(0x8, payload.subarray(0, 125));
        this.closed = true;
        try { this.socket.end(); } catch (_) { /* ignore */ }
        this._emitClose(code);
        return;
      }
      case 0x9: // ping -> pong
        this._sendFrame(0xa, payload);
        return;
      case 0xa: // pong
        return;
      default:
        this.close(1002, 'Unknown opcode');
    }
  }
}

class WebSocketServer extends EventEmitter {
  /** Обработать HTTP-запрос с заголовком Upgrade. */
  handleUpgrade(req, socket, head) {
    const upgrade = String(req.headers.upgrade || '').toLowerCase();
    const key = req.headers['sec-websocket-key'];
    const version = req.headers['sec-websocket-version'];

    if (
      req.method !== 'GET' ||
      upgrade !== 'websocket' ||
      typeof key !== 'string' ||
      !key ||
      version !== '13'
    ) {
      try {
        socket.write(
          'HTTP/1.1 400 Bad Request\r\n' +
          'Connection: close\r\n' +
          'Content-Length: 0\r\n\r\n'
        );
      } catch (_) { /* ignore */ }
      socket.destroy();
      return;
    }

    const accept = crypto
      .createHash('sha1')
      .update(key + GUID)
      .digest('base64');

    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n' +
      'Upgrade: websocket\r\n' +
      'Connection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
    );

    const conn = new WebSocketConnection(socket);
    this.emit('connection', conn, req);
    if (head && head.length) conn._onData(head);
  }
}

module.exports = { WebSocketServer, WebSocketConnection };
