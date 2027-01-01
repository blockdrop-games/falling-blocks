// Connects two devices and describes a board in a short message. The PeerJS service introduces
// the devices to each other; after that they talk directly, or through its relay if they must.
(function (root) {
  'use strict';

  // Change the number when old and new versions can no longer play together.
  const PREFIX = 'falling-blocks-1-';
  const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // without letters that look alike
  const CODE_LENGTH = 5;
  const JOIN_MS = 20000;
  const PING_MS = 2000;
  const SILENCE_MS = 10000; // no message for so long means the connection is gone
  const WEAK_MS = 4000; // from here on the player is told
  const PAUSED_SILENCE_MS = 120000; // a phone that shows another app sends nothing

  const TYPES = 'IJLOSTZX';

  function makeCode() {
    const bytes = root.crypto.getRandomValues(new Uint32Array(CODE_LENGTH));
    return Array.from(bytes, (n) => ALPHABET[n % ALPHABET.length]).join('');
  }

  // Accepts what a person types: any case, spaces. Null if it cannot be a code.
  function readCode(text) {
    const code = String(text || '').toUpperCase().replace(/[\s-]/g, '');
    return code.length === CODE_LENGTH && [...code].every((c) => ALPHABET.includes(c)) ? code : null;
  }

  // The same seed gives the same numbers, and so the same pieces, on both devices.
  function seededRandom(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), a | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // The field as one string, with the falling piece in small letters.
  function encodeBoard(game) {
    const cells = game.board.map((row) => row.map((c) => c || '.'));
    const { m, x: px, y: py, type } = game.players[0].piece;
    m.forEach((row, y) => row.forEach((on, x) => {
      if (on && cells[py + y] && cells[py + y][px + x] === '.') cells[py + y][px + x] = type.toLowerCase();
    }));
    return { type: 'board', cells: cells.flat().join(''), score: game.score, lines: game.lines, incoming: game.incoming };
  }

  const count = (n, max) => (Number.isFinite(n) ? Math.min(Math.max(Math.floor(n), 0), max) : 0);

  // Messages come from someone else's device, so only known and harmless content passes.
  function readMessage(data, size) {
    if (!data || typeof data !== 'object') return null;
    switch (data.type) {
      case 'board':
        if (typeof data.cells !== 'string' || data.cells.length !== size) return null;
        if (![...data.cells].every((c) => c === '.' || TYPES.includes(c.toUpperCase()))) return null;
        return {
          type: 'board', cells: data.cells, score: count(data.score, 1e9),
          lines: count(data.lines, 1e6), incoming: count(data.incoming, 20),
        };
      case 'attack': {
        const rows = count(data.rows, 4);
        return rows ? { type: 'attack', rows } : null;
      }
      case 'start':
        return Number.isFinite(data.seed) ? { type: 'start', seed: data.seed >>> 0, steady: data.steady === true } : null;
      case 'over': case 'again': case 'pause': case 'resume': case 'ping': case 'bye':
        return { type: data.type };
      default:
        return null;
    }
  }

  // Calls on.code(code), on.open(isHost), on.message(message), on.closed(reason).
  // Reasons: left, lost, no-game, no-service, no-connection.
  class Link {
    constructor(Peer, size, on) {
      this.Peer = Peer;
      this.size = size;
      this.on = on;
      this.connection = null;
      this.isHost = false;
      this.done = false;
      this.paused = false;
    }

    host(tries = 3) {
      this.isHost = true;
      const code = makeCode();
      const peer = new this.Peer(PREFIX + code);
      this.peer = peer;
      peer.on('open', () => { if (!this.done && !this.connection) this.on.code(code); });
      peer.on('connection', (connection) => {
        if (this.done || this.connection) connection.close(); // two players are enough
        else this.use(connection);
      });
      peer.on('error', (error) => {
        if (error.type === 'unavailable-id' && tries > 1 && !this.done) {
          peer.destroy();
          this.host(tries - 1);
        } else {
          this.failed(error);
        }
      });
    }

    join(code) {
      const peer = new this.Peer();
      this.peer = peer;
      this.joinTimer = setTimeout(() => this.finish('no-connection'), JOIN_MS);
      peer.on('open', () => {
        if (!this.done && !this.connection) this.use(peer.connect(PREFIX + code, { reliable: true, serialization: 'json' }));
      });
      peer.on('error', (error) => this.failed(error));
    }

    // Trouble with the service does not matter once the devices are connected.
    failed(error) {
      if (this.opened) return;
      if (error.type === 'peer-unavailable') this.finish('no-game');
      else if (error.type === 'webrtc') this.finish('no-connection');
      else if (!this.isHost || error.type !== 'network' || !this.peer.id) this.finish('no-service');
    }

    // A phone that showed another app loses the service; the waiting game must stay reachable.
    wake() {
      this.heard = Date.now();
      if (!this.done && !this.opened && this.peer && this.peer.disconnected && !this.peer.destroyed) this.peer.reconnect();
    }

    use(connection) {
      this.connection = connection;
      connection.on('open', () => {
        if (this.done || this.opened) return;
        this.opened = true;
        clearTimeout(this.joinTimer);
        this.heard = Date.now();
        this.lastPing = Date.now();
        this.pingTimer = setInterval(() => this.ping(), PING_MS);
        this.on.open(this.isHost);
      });
      connection.on('data', (data) => {
        if (this.done) return;
        this.heard = Date.now();
        const message = readMessage(data, this.size);
        if (!message || message.type === 'ping') return;
        if (message.type === 'bye') this.finish('left');
        else this.on.message(message);
      });
      const gone = () => {
        if (this.connection !== connection) return;
        if (this.opened) this.finish('lost');
        else if (this.isHost) this.connection = null; // a failed attempt: keep waiting
        else this.finish('no-connection');
      };
      connection.on('close', gone);
      connection.on('error', gone);
    }

    ping() {
      const now = Date.now();
      // After a long gap this device was asleep, so the silence says nothing about the other one.
      if (now - this.lastPing > PING_MS * 2) this.heard = now;
      this.lastPing = now;
      if (now - this.heard > (this.paused ? PAUSED_SILENCE_MS : SILENCE_MS)) this.finish('lost');
      else this.send({ type: 'ping' });
    }

    get silent() {
      return Boolean(this.opened) && !this.paused && Date.now() - this.heard > WEAK_MS;
    }

    send(message) {
      if (!this.done && this.opened && this.connection.open) this.connection.send(message);
    }

    finish(reason) {
      if (this.done) return;
      this.stop();
      this.on.closed(reason);
    }

    // The player leaves: tell the other one, then close.
    leave() {
      if (this.done) return;
      this.done = true;
      if (this.opened && this.connection.open) this.connection.send({ type: 'bye' });
      clearInterval(this.pingTimer);
      clearTimeout(this.joinTimer);
      setTimeout(() => this.stop(), 300); // time for the message to go out
    }

    stop() {
      this.done = true;
      clearInterval(this.pingTimer);
      clearTimeout(this.joinTimer);
      if (this.peer) this.peer.destroy();
    }
  }

  const api = { Link, makeCode, readCode, seededRandom, encodeBoard, readMessage };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Net = api;
})(typeof window === 'undefined' ? globalThis : window);
