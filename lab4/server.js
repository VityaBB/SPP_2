'use strict';

/**
 * Многопользовательские крестики-нолики в реальном времени.
 * Чистый JavaScript (Node.js без фреймворков и внешних библиотек).
 *
 * - WebSocket-синхронизация состояния всем участникам комнаты
 * - Сервер — единственный источник истины, проверяет каждый ход
 * - Сохранение комнат и сессий в JSON-файл (атомарная запись)
 * - Разрешение конфликтов через версию состояния (optimistic concurrency)
 * - Восстановление партии после переподключения по токену игрока
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('./lib/websocket');

// ---------------------------------------------------------------------------
// Конфигурация
// ---------------------------------------------------------------------------

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, 'data', 'state.json');
const DATA_DIR = path.dirname(DATA_FILE);

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_CODE_LENGTH = 5;
const ROOM_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 дней без активности
const TOKEN_RE = /^[A-Za-z0-9_-]{8,100}$/;

const WIN_LINES = [
  [0, 1, 2], [3, 4, 5], [6, 7, 8],
  [0, 3, 6], [1, 4, 7], [2, 5, 8],
  [0, 4, 8], [2, 4, 6]
];

const STATIC_FILES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/styles.css': ['styles.css', 'text/css; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/favicon.svg': ['favicon.svg', 'image/svg+xml']
};

// ---------------------------------------------------------------------------
// Состояние в памяти + персистентность
// ---------------------------------------------------------------------------

/** @type {Map<string, object>} code -> комната */
const rooms = new Map();
/** @type {Map<string, {roomCode: string, mark: 'X'|'O', name: string, lastSeen: number}>} */
const sessions = new Map();
/** @type {Map<string, import('./lib/websocket').WebSocketConnection>} token -> соединение */
const clients = new Map();
/** @type {Set<import('./lib/websocket').WebSocketConnection>} все открытые соединения */
const connections = new Set();

function loadState() {
  let raw;
  try {
    raw = fs.readFileSync(DATA_FILE, 'utf8');
  } catch (err) {
    if (err.code !== 'ENOENT') {
      console.error('[storage] Failed to read state file:', err.message);
    }
    return;
  }

  try {
    const data = JSON.parse(raw);
    for (const [code, room] of Object.entries(data.rooms || {})) {
      if (!room || typeof room !== 'object') continue;
      rooms.set(code, normalizeRoom(room, code));
    }
    for (const [token, session] of Object.entries(data.sessions || {})) {
      if (!token || !session || typeof session !== 'object') continue;
      if (!rooms.has(session.roomCode)) continue;
      if (session.mark !== 'X' && session.mark !== 'O') continue;
      sessions.set(token, session);
    }
    console.log(`[storage] Loaded ${rooms.size} room(s) and ${sessions.size} session(s) from ${DATA_FILE}`);
  } catch (err) {
    console.error('[storage] State file is corrupted:', err.message);
    // Сохраняем повреждённый файл, чтобы не потерять данные
    try {
      fs.renameSync(DATA_FILE, `${DATA_FILE}.corrupt-${Date.now()}`);
    } catch (_) { /* ignore */ }
  }
}

function normalizeRoom(room, code) {
  const clean = {
    code,
    createdAt: Number(room.createdAt) || Date.now(),
    updatedAt: Number(room.updatedAt) || Date.now(),
    version: Number(room.version) || 1,
    board: Array.isArray(room.board) && room.board.length === 9 ? room.board : Array(9).fill(null),
    players: { X: null, O: null },
    turn: room.turn === 'O' ? 'O' : 'X',
    status: ['waiting', 'playing', 'won', 'draw'].includes(room.status) ? room.status : 'waiting',
    winner: room.winner === 'X' || room.winner === 'O' ? room.winner : null,
    winningLine: Array.isArray(room.winningLine) ? room.winningLine : null,
    moveCount: Number(room.moveCount) || 0,
    round: Number(room.round) || 1,
    starter: room.starter === 'O' ? 'O' : 'X',
    score: {
      X: Number(room.score && room.score.X) || 0,
      O: Number(room.score && room.score.O) || 0,
      draws: Number(room.score && room.score.draws) || 0
    },
    history: Array.isArray(room.history) ? room.history.slice(-50) : [],
    rematchVotes: {
      X: Boolean(room.rematchVotes && room.rematchVotes.X),
      O: Boolean(room.rematchVotes && room.rematchVotes.O)
    }
  };

  for (const mark of ['X', 'O']) {
    const p = room.players && room.players[mark];
    if (!p || typeof p !== 'object' || typeof p.token !== 'string' || typeof p.name !== 'string') {
      clean.players[mark] = null;
    } else {
      // После перезапуска сервера все соединения считаются разорванными
      clean.players[mark] = { token: p.token, name: p.name.slice(0, 20), connected: false };
    }
  }

  return clean;
}

let saveTimer = null;

/** Атомарная запись состояния на диск (tmp + rename). */
function saveState() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const payload = {
      savedAt: new Date().toISOString(),
      rooms: Object.fromEntries(rooms),
      sessions: Object.fromEntries(sessions)
    };
    const tmpFile = `${DATA_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(payload, null, 2), 'utf8');
    fs.renameSync(tmpFile, DATA_FILE);
  } catch (err) {
    console.error('[storage] Failed to save state:', err.message);
    // Повтор через секунду, если файл временно занят
    if (!saveTimer) {
      saveTimer = setTimeout(() => {
        saveTimer = null;
        saveState();
      }, 1000);
      saveTimer.unref();
    }
  }
}

// ---------------------------------------------------------------------------
// Вспомогательные функции
// ---------------------------------------------------------------------------

function send(conn, payload) {
  if (conn && conn.open) conn.send(JSON.stringify(payload));
}

function sendError(conn, code, message) {
  send(conn, { type: 'error', code, message });
}

function cleanName(raw) {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 20);
}

function validToken(raw) {
  return typeof raw === 'string' && TOKEN_RE.test(raw) ? raw : null;
}

function normalizeCode(raw) {
  return String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, ROOM_CODE_LENGTH);
}

function generateRoomCode() {
  for (let attempt = 0; attempt < 1000; attempt++) {
    let code = '';
    for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
      code += ROOM_CODE_ALPHABET[crypto.randomInt(0, ROOM_CODE_ALPHABET.length)];
    }
    if (!rooms.has(code)) return code;
  }
  throw new Error('Unable to generate unique room code');
}

function findWinningLine(board, mark) {
  for (const line of WIN_LINES) {
    if (line.every((idx) => board[idx] === mark)) return line;
  }
  return null;
}

function publicState(room, viewer) {
  const publicPlayer = (mark) => {
    const p = room.players[mark];
    if (!p) return null;
    return { name: p.name, connected: Boolean(p.connected) };
  };

  return {
    code: room.code,
    version: room.version,
    board: room.board,
    turn: room.turn,
    status: room.status,
    winner: room.winner,
    winningLine: room.winningLine,
    moveCount: room.moveCount,
    round: room.round,
    starter: room.starter,
    score: { ...room.score },
    players: { X: publicPlayer('X'), O: publicPlayer('O') },
    rematchVotes: { ...room.rematchVotes },
    you: viewer,
    updatedAt: room.updatedAt
  };
}

function sendState(conn, room, viewer) {
  send(conn, { type: 'state', state: publicState(room, viewer) });
}

function broadcastState(room) {
  for (const mark of ['X', 'O']) {
    const player = room.players[mark];
    if (!player) continue;
    const conn = clients.get(player.token);
    if (conn) sendState(conn, room, mark);
  }
}

function createRoom(code, token, name) {
  const now = Date.now();
  return {
    code,
    createdAt: now,
    updatedAt: now,
    version: 1,
    board: Array(9).fill(null),
    players: {
      X: { token, name, connected: true },
      O: null
    },
    turn: 'X',
    status: 'waiting',
    winner: null,
    winningLine: null,
    moveCount: 0,
    round: 1,
    starter: 'X',
    score: { X: 0, O: 0, draws: 0 },
    history: [],
    rematchVotes: { X: false, O: false }
  };
}

/** Привязать соединение к токену. Старое соединение с тем же токеном закрывается. */
function bindConnection(conn, token) {
  if (conn.token && conn.token !== token && clients.get(conn.token) === conn) {
    clients.delete(conn.token);
  }
  const oldConn = clients.get(token);
  if (oldConn && oldConn !== conn) {
    oldConn.token = null;
    oldConn.close(4001, 'Session opened in another window');
  }
  conn.token = token;
  clients.set(token, conn);
}

function touchSession(token, session) {
  session.lastSeen = Date.now();
  sessions.set(token, session);
}

// ---------------------------------------------------------------------------
// Комнаты и игровая логика
// ---------------------------------------------------------------------------

/** Закрыть комнату и уведомить всех, кроме exceptToken. */
function closeRoom(room, exceptToken, message) {
  rooms.delete(room.code);

  for (const mark of ['X', 'O']) {
    const player = room.players[mark];
    if (!player) continue;

    const session = sessions.get(player.token);
    if (session && session.roomCode === room.code) sessions.delete(player.token);

    if (player.token !== exceptToken) {
      const conn = clients.get(player.token);
      if (conn) send(conn, { type: 'room_closed', message });
    }
  }

  saveState();
}

/** Выйти из текущей комнаты (например, при создании/входе в другую). */
function leaveCurrentRoom(token, notifyMessage) {
  const session = sessions.get(token);
  if (!session) return;
  sessions.delete(token);
  const room = rooms.get(session.roomCode);
  if (room) closeRoom(room, token, notifyMessage);
  else saveState();
}

function finishRound(room, lastMark) {
  const line = findWinningLine(room.board, lastMark);

  if (line) {
    room.status = 'won';
    room.winner = lastMark;
    room.winningLine = line;
    room.score[lastMark] += 1;
  } else if (room.moveCount === 9) {
    room.status = 'draw';
    room.winner = null;
    room.winningLine = null;
    room.score.draws += 1;
  }
}

function startNewRound(room) {
  // В первом раунде всегда ходит X, далее первый ход чередуется независимо от исхода раунда
  room.round += 1;
  room.starter = room.starter === 'X' ? 'O' : 'X';
  room.turn = room.starter;
  room.board = Array(9).fill(null);
  room.status = 'playing';
  room.winner = null;
  room.winningLine = null;
  room.moveCount = 0;
  room.history = [];
  room.rematchVotes = { X: false, O: false };
  room.version += 1;
  room.updatedAt = Date.now();
}

// ---------------------------------------------------------------------------
// Обработчики сообщений клиента
// ---------------------------------------------------------------------------

function handleCreate(conn, msg) {
  const token = validToken(msg.token);
  if (!token) return sendError(conn, 'bad_token', 'Некорректный идентификатор игрока');

  const name = cleanName(msg.name) || 'Игрок';

  // Если игрок уже был в комнате — закрываем её для соперника
  leaveCurrentRoom(token, 'Соперник перешёл в другую комнату');

  const code = generateRoomCode();
  const room = createRoom(code, token, name);
  rooms.set(code, room);

  bindConnection(conn, token);
  touchSession(token, { roomCode: code, mark: 'X', name, lastSeen: Date.now() });
  saveState();
  sendState(conn, room, 'X');
}

function joinExistingRoom(conn, token, rawName, room) {
  const existingMark = ['X', 'O'].find(
    (mark) => room.players[mark] && room.players[mark].token === token
  );

  // Тот же игрок (например, перешёл по ссылке-приглашению в своём же браузере)
  if (existingMark) {
    const player = room.players[existingMark];
    const name = cleanName(rawName);
    if (name) player.name = name;

    bindConnection(conn, token);
    player.connected = true;
    room.updatedAt = Date.now();
    touchSession(token, { roomCode: room.code, mark: existingMark, name: player.name, lastSeen: Date.now() });
    saveState();
    broadcastState(room);
    return true;
  }

  if (room.players.O) {
    sendError(conn, 'room_full', 'Комната уже заполнена');
    return false;
  }

  // Если игрок был в другой комнате — выводим его оттуда
  leaveCurrentRoom(token, 'Соперник перешёл в другую комнату');

  const name = cleanName(rawName) || 'Игрок';
  bindConnection(conn, token);

  room.players.O = { token, name, connected: true };
  room.status = 'playing';
  room.version += 1;
  room.updatedAt = Date.now();

  touchSession(token, { roomCode: room.code, mark: 'O', name, lastSeen: Date.now() });
  saveState();
  broadcastState(room);
  return true;
}

function handleJoin(conn, msg) {
  const token = validToken(msg.token);
  if (!token) return sendError(conn, 'bad_token', 'Некорректный идентификатор игрока');

  const code = normalizeCode(msg.room);
  const room = rooms.get(code);
  if (!room) {
    return sendError(conn, 'room_not_found', 'Комната с таким кодом не найдена');
  }

  joinExistingRoom(conn, token, msg.name, room);
}

function handleQuick(conn, msg) {
  const token = validToken(msg.token);
  if (!token) return sendError(conn, 'bad_token', 'Некорректный идентификатор игрока');

  // Если игрок уже находится в активной комнате — возвращаем его в игру
  const session = sessions.get(token);
  const existingRoom = session && rooms.get(session.roomCode);
  if (existingRoom && existingRoom.players[session.mark] && existingRoom.players[session.mark].token === token) {
    const player = existingRoom.players[session.mark];
    const name = cleanName(msg.name);
    if (name) player.name = name;

    bindConnection(conn, token);
    player.connected = true;
    existingRoom.updatedAt = Date.now();
    touchSession(token, { roomCode: existingRoom.code, mark: session.mark, name: player.name, lastSeen: Date.now() });
    saveState();
    broadcastState(existingRoom);
    return;
  }

  // Ищем комнату, которая ждёт второго игрока
  let waitingRoom = null;
  for (const room of rooms.values()) {
    if (
      room.status === 'waiting' &&
      !room.players.O &&
      room.players.X &&
      room.players.X.token !== token
    ) {
      waitingRoom = room;
      break;
    }
  }

  if (waitingRoom) {
    joinExistingRoom(conn, token, msg.name, waitingRoom);
    return;
  }

  const name = cleanName(msg.name) || 'Игрок';
  const code = generateRoomCode();
  const room = createRoom(code, token, name);
  rooms.set(code, room);
  bindConnection(conn, token);
  touchSession(token, { roomCode: code, mark: 'X', name, lastSeen: Date.now() });
  saveState();
  sendState(conn, room, 'X');
}

function handleResume(conn, msg) {
  const token = validToken(msg.token);
  if (!token) return send(conn, { type: 'no_session' });

  const session = sessions.get(token);
  const room = session && rooms.get(session.roomCode);
  const player = room && room.players[session.mark];

  if (!session || !room || !player || player.token !== token) {
    if (session) sessions.delete(token);
    return send(conn, { type: 'no_session' });
  }

  bindConnection(conn, token);
  player.connected = true;
  room.updatedAt = Date.now();
  touchSession(token, session);
  saveState();
  broadcastState(room);
}

function handleMove(conn, msg) {
  const token = conn.token;
  const session = token && sessions.get(token);
  const room = session && rooms.get(session.roomCode);

  if (!session || !room || !room.players[session.mark]) {
    return sendError(conn, 'not_in_room', 'Вы не находитесь в комнате');
  }

  const mark = session.mark;
  const cell = msg.cell;

  if (!Number.isInteger(cell) || cell < 0 || cell > 8) {
    return sendError(conn, 'bad_cell', 'Некорректная клетка');
  }
  if (!Number.isInteger(msg.expectedVersion)) {
    return sendError(conn, 'bad_request', 'Не передана версия состояния');
  }

  // Проверка актуальности: клиент мог прислать ход на основе устаревшего состояния.
  // Сообщения обрабатываются последовательно, поэтому из двух одновременных
  // ходов первый увеличивает версию, а второй отклоняется как конфликт.
  if (msg.expectedVersion !== room.version) {
    sendError(
      conn,
      'conflict',
      'Конфликт ходов: состояние партии уже изменилось. Доска синхронизирована.'
    );
    sendState(conn, room, mark);
    return;
  }

  if (room.status === 'waiting') {
    return sendError(conn, 'not_started', 'Ожидаем второго игрока');
  }
  if (room.status !== 'playing') {
    sendState(conn, room, mark);
    return sendError(conn, 'game_over', 'Партия уже завершена. Начните новый раунд.');
  }
  if (room.turn !== mark) {
    sendError(conn, 'not_your_turn', 'Сейчас ход соперника');
    sendState(conn, room, mark);
    return;
  }
  if (room.board[cell] !== null) {
    sendError(conn, 'cell_taken', 'Клетка уже занята');
    sendState(conn, room, mark);
    return;
  }

  // Применяем ход
  room.board[cell] = mark;
  room.moveCount += 1;
  room.version += 1;
  room.updatedAt = Date.now();
  room.history.push({ cell, mark, move: room.moveCount, at: room.updatedAt });
  if (room.history.length > 50) room.history = room.history.slice(-50);

  if (room.moveCount >= 5) finishRound(room, mark);

  if (room.status === 'playing') {
    room.turn = mark === 'X' ? 'O' : 'X';
  }
  room.rematchVotes = { X: false, O: false };

  saveState();
  broadcastState(room);
}

function handleRematch(conn, msg) {
  const token = conn.token;
  const session = token && sessions.get(token);
  const room = session && rooms.get(session.roomCode);

  if (!session || !room || !room.players[session.mark]) {
    return sendError(conn, 'not_in_room', 'Вы не находитесь в комнате');
  }

  const mark = session.mark;
  if (!room.players.O) {
    return sendError(conn, 'not_started', 'Ожидаем второго игрока');
  }
  if (room.status !== 'won' && room.status !== 'draw') {
    sendState(conn, room, mark);
    return sendError(conn, 'bad_state', 'Партия ещё не завершена');
  }

  if (room.rematchVotes[mark]) {
    sendState(conn, room, mark);
    return;
  }

  room.rematchVotes[mark] = true;
  const other = mark === 'X' ? 'O' : 'X';

  if (room.rematchVotes[other]) {
    startNewRound(room);
  } else {
    room.updatedAt = Date.now();
  }

  saveState();
  broadcastState(room);
}

function handleLeave(conn, msg) {
  // Токен из сообщения нужен, если игрок выходит из комнаты, будучи офлайн,
  // и сообщение отправляется сразу после переподключения (до resume).
  const token = conn.token || validToken(msg && msg.token);
  if (!token) return send(conn, { type: 'left' });

  if (clients.get(token) === conn) clients.delete(token);
  if (conn.token === token) conn.token = null;

  const session = sessions.get(token);
  if (!session) {
    send(conn, { type: 'left' });
    return;
  }

  const room = rooms.get(session.roomCode);
  sessions.delete(token);

  if (room) {
    closeRoom(room, token, 'Соперник покинул комнату');
  } else {
    saveState();
  }

  send(conn, { type: 'left' });
}

function handleClientMessage(conn, raw) {
  let msg;
  try {
    msg = JSON.parse(raw);
  } catch (_) {
    return sendError(conn, 'bad_json', 'Некорректный формат сообщения');
  }

  if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') {
    return sendError(conn, 'bad_json', 'Некорректный формат сообщения');
  }

  try {
    switch (msg.type) {
      case 'resume':
        handleResume(conn, msg);
        break;
      case 'create':
        handleCreate(conn, msg);
        break;
      case 'join':
        handleJoin(conn, msg);
        break;
      case 'quick':
        handleQuick(conn, msg);
        break;
      case 'move':
        handleMove(conn, msg);
        break;
      case 'rematch':
        handleRematch(conn, msg);
        break;
      case 'leave':
        handleLeave(conn, msg);
        break;
      default:
        sendError(conn, 'unknown_type', 'Неизвестный тип сообщения');
    }
  } catch (err) {
    console.error('[ws] Handler error:', err);
    sendError(conn, 'server_error', 'Внутренняя ошибка сервера');
  }
}

function handleConnectionClose(conn) {
  const token = conn.token;
  if (!token) return;
  if (clients.get(token) !== conn) return;

  clients.delete(token);

  const session = sessions.get(token);
  const room = session && rooms.get(session.roomCode);
  const player = room && room.players[session.mark];

  if (room && player && player.token === token) {
    player.connected = false;
    room.updatedAt = Date.now();
    saveState();
    broadcastState(room);
  }
}

// ---------------------------------------------------------------------------
// HTTP-сервер и статика
// ---------------------------------------------------------------------------

function sendText(res, status, text) {
  const body = Buffer.from(String(text), 'utf8');
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': body.length,
    'X-Content-Type-Options': 'nosniff'
  });
  res.end(body);
}

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    "connect-src 'self' ws: wss:",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'"
  ].join('; ')
};

const server = http.createServer((req, res) => {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  } catch (_) {
    return sendText(res, 400, 'Bad request');
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return sendText(res, 405, 'Method Not Allowed');
  }

  if (pathname === '/health') {
    const body = Buffer.from(
      JSON.stringify({ ok: true, rooms: rooms.size, clients: clients.size }),
      'utf8'
    );
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': body.length,
      'Cache-Control': 'no-store'
    });
    res.end(req.method === 'HEAD' ? undefined : body);
    return;
  }

  const entry = STATIC_FILES[pathname];
  if (!entry) return sendText(res, 404, 'Not found');

  const [file, contentType] = entry;
  fs.readFile(path.join(PUBLIC_DIR, file), (err, data) => {
    if (err) {
      console.error('[http] Failed to read static file:', file, err.message);
      return sendText(res, 500, 'Internal error');
    }
    res.writeHead(200, {
      ...SECURITY_HEADERS,
      'Content-Type': contentType,
      'Content-Length': data.length,
      'Cache-Control': 'no-cache'
    });
    res.end(req.method === 'HEAD' ? undefined : data);
  });
});

const wss = new WebSocketServer();

server.on('upgrade', (req, socket, head) => {
  let pathname = '';
  try {
    pathname = new URL(req.url, 'http://localhost').pathname;
  } catch (_) { /* ignore */ }

  if (pathname !== '/ws') {
    try {
      socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
    } catch (_) { /* ignore */ }
    socket.destroy();
    return;
  }

  wss.handleUpgrade(req, socket, head);
});

wss.on('connection', (conn) => {
  connections.add(conn);

  conn.on('message', (raw) => handleClientMessage(conn, raw));
  conn.on('close', () => {
    connections.delete(conn);
    handleConnectionClose(conn);
  });
});

// ---------------------------------------------------------------------------
// Фоновая очистка и heartbeat
// ---------------------------------------------------------------------------

const heartbeat = setInterval(() => {
  for (const conn of connections) {
    if (!conn.isAlive) {
      conn.terminate();
      continue;
    }
    conn.isAlive = false;
    conn.ping();
  }
}, 25000);
heartbeat.unref();

function cleanupRooms() {
  const cutoff = Date.now() - ROOM_TTL_MS;
  let changed = false;

  for (const [code, room] of rooms) {
    const hasConnected = ['X', 'O'].some(
      (mark) => room.players[mark] && room.players[mark].connected
    );
    if (!hasConnected && room.updatedAt < cutoff) {
      closeRoom(room, null, 'Срок хранения комнаты истёк');
      changed = true;
    }
  }

  if (changed) saveState();
}

const cleanupTimer = setInterval(cleanupRooms, 60 * 60 * 1000);
cleanupTimer.unref();

// ---------------------------------------------------------------------------
// Запуск и остановка
// ---------------------------------------------------------------------------

function shutdown(signal) {
  console.log(`\n[server] ${signal} received, shutting down...`);
  saveState();
  clearInterval(heartbeat);
  clearInterval(cleanupTimer);
  for (const conn of connections) {
    conn.close(1001, 'Server shutting down');
  }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

loadState();
cleanupRooms();

server.listen(PORT, HOST, () => {
  console.log(`[server] Tic-tac-toe is running on http://localhost:${PORT}`);
  console.log(`[server] State file: ${DATA_FILE}`);
});
