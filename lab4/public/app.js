(() => {
  'use strict';

  const STORAGE_KEYS = { token: 'ttt_token', name: 'ttt_name' };
  const MAX_NAME = 20;

  const $ = (selector) => document.querySelector(selector);

  const storage = {
    get(key) {
      try { return localStorage.getItem(key); } catch (_) { return null; }
    },
    set(key, value) {
      try { localStorage.setItem(key, value); } catch (_) { /* ignore */ }
    }
  };

  // -------------------------------------------------------------------------
  // Идентификатор игрока (хранится в localStorage, переживает перезагрузку)
  // -------------------------------------------------------------------------

  function generateToken() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return window.crypto.randomUUID();
    }
    const bytes = new Uint8Array(16);
    if (window.crypto && window.crypto.getRandomValues) {
      window.crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    }
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }

  function loadToken() {
    let token = storage.get(STORAGE_KEYS.token);
    if (!token || !/^[A-Za-z0-9_-]{8,100}$/.test(token)) {
      token = generateToken();
      storage.set(STORAGE_KEYS.token, token);
    }
    return token;
  }

  // -------------------------------------------------------------------------
  // Состояние приложения
  // -------------------------------------------------------------------------

  const state = {
    ws: null,
    connected: false,
    reconnectAttempt: 0,
    reconnectTimer: null,
    pendingMessage: null,
    suppressReconnect: false,
    token: loadToken(),
    room: null,
    movePending: false,
    moveTimer: null
  };

  const el = {
    banner: $('#connection-banner'),
    bannerText: $('#connection-banner-text'),
    viewLobby: $('#view-lobby'),
    viewGame: $('#view-game'),
    inputName: $('#input-name'),
    inputCode: $('#input-code'),
    formJoin: $('#form-join'),
    btnCreate: $('#btn-create'),
    btnQuick: $('#btn-quick'),
    btnJoin: $('#btn-join'),
    inviteHint: $('#invite-hint'),
    roomCode: $('#btn-copy-code'),
    btnCopyCode: $('#btn-copy-code'),
    btnInvite: $('#btn-invite'),
    btnLeave: $('#btn-leave'),
    btnCopyLink: $('#btn-copy-link'),
    btnRematch: $('#btn-rematch'),
    board: $('#board'),
    waitingOverlay: $('#waiting-overlay'),
    statusBar: $('#status-bar'),
    statusText: $('#status-text'),
    statusSub: $('#status-sub'),
    gameActions: $('#game-actions'),
    toasts: $('#toasts'),
    playerX: $('#player-x'),
    playerO: $('#player-o')
  };

  const playerParts = {
    X: {
      card: el.playerX,
      name: el.playerX.querySelector('.player__name'),
      you: el.playerX.querySelector('.player__you'),
      status: el.playerX.querySelector('.player__status-text'),
      dot: el.playerX.querySelector('.dot'),
      score: el.playerX.querySelector('.player__score')
    },
    O: {
      card: el.playerO,
      name: el.playerO.querySelector('.player__name'),
      you: el.playerO.querySelector('.player__you'),
      status: el.playerO.querySelector('.player__status-text'),
      dot: el.playerO.querySelector('.dot'),
      score: el.playerO.querySelector('.player__score')
    }
  };

  const cellEls = [];

  function buildBoard() {
    for (let i = 0; i < 9; i++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cell cell--empty';
      btn.dataset.index = String(i);
      btn.setAttribute('aria-label', `Клетка ${i + 1}: пусто`);

      const content = document.createElement('span');
      content.className = 'cell__content';
      content.setAttribute('aria-hidden', 'true');
      btn.appendChild(content);

      btn.addEventListener('click', () => onCellClick(i));
      el.board.appendChild(btn);
      cellEls.push(btn);
    }
  }

  function normalizeCode(raw) {
    return String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
  }

  function saveName() {
    const name = el.inputName.value.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);
    storage.set(STORAGE_KEYS.name, name);
    return name;
  }

  // -------------------------------------------------------------------------
  // Уведомления
  // -------------------------------------------------------------------------

  function showToast(message, type = 'info', duration = 3500) {
    const toast = document.createElement('div');
    toast.className = `toast toast--${type}`;

    const text = document.createElement('span');
    text.className = 'toast__text';
    text.textContent = message;

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'toast__close';
    closeBtn.setAttribute('aria-label', 'Закрыть');
    closeBtn.textContent = '×';

    let removed = false;
    const remove = () => {
      if (removed) return;
      removed = true;
      toast.classList.add('toast--out');
      setTimeout(() => toast.remove(), 200);
    };

    closeBtn.addEventListener('click', remove);
    toast.append(text, closeBtn);
    el.toasts.appendChild(toast);

    while (el.toasts.children.length > 4) {
      el.toasts.firstElementChild.remove();
    }

    setTimeout(remove, duration);
  }

  function setBanner(text, mode) {
    if (!mode) {
      el.banner.hidden = true;
      el.banner.classList.remove('conn-banner--warning');
      document.body.classList.remove('has-banner');
      return;
    }
    el.bannerText.textContent = text;
    el.banner.classList.toggle('conn-banner--warning', mode === 'warning');
    el.banner.hidden = false;
    document.body.classList.add('has-banner');
  }

  // -------------------------------------------------------------------------
  // WebSocket: подключение, переподключение, отправка
  // -------------------------------------------------------------------------

  function wsUrl() {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${location.host}/ws`;
  }

  function scheduleReconnect() {
    if (state.suppressReconnect || state.reconnectTimer) return;
    const delay = Math.min(400 * Math.pow(1.8, state.reconnectAttempt), 5000);
    state.reconnectAttempt += 1;
    state.reconnectTimer = setTimeout(() => {
      state.reconnectTimer = null;
      connect();
    }, delay);
  }

  function connect() {
    if (state.ws && (state.ws.readyState === WebSocket.OPEN || state.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    clearTimeout(state.reconnectTimer);
    state.reconnectTimer = null;
    if (!state.connected) {
      setBanner(
        state.room ? 'Связь потеряна. Восстанавливаем соединение…' : 'Подключаемся к серверу…',
        'loading'
      );
    }

    let ws;
    try {
      ws = new WebSocket(wsUrl());
    } catch (_) {
      scheduleReconnect();
      return;
    }
    state.ws = ws;

    ws.onopen = () => {
      if (state.ws !== ws) return;
      state.connected = true;
      state.reconnectAttempt = 0;
      state.suppressReconnect = false;
      setBanner('', null);
      document.body.classList.remove('is-offline');

      if (state.pendingMessage) {
        const pending = state.pendingMessage;
        state.pendingMessage = null;
        ws.send(JSON.stringify(pending));
      } else if (state.token) {
        ws.send(JSON.stringify({ type: 'resume', token: state.token }));
      }

      if (state.room) {
        render();
      } else {
        el.inputName.focus();
      }
    };

    ws.onmessage = (event) => {
      if (state.ws !== ws) return;
      handleServerMessage(event.data);
    };

    ws.onclose = (event) => {
      if (state.ws !== ws) return;
      state.ws = null;
      state.connected = false;
      state.movePending = false;
      clearTimeout(state.moveTimer);
      document.body.classList.add('is-offline');

      // 4001 — этот же игрок открыл игру в другом окне
      if (event.code === 4001) {
        state.suppressReconnect = true;
        state.pendingMessage = null;
        state.room = null;
        showLobby();
        setBanner('Игра открыта в другом окне. Нажмите «Создать игру» или войдите по коду, чтобы продолжить здесь.', 'warning');
        showToast('Сессия открыта в другом окне', 'warning');
        return;
      }

      setBanner(
        state.room
          ? 'Связь потеряна. Восстанавливаем соединение…'
          : 'Нет соединения с сервером. Подключаемся…',
        'loading'
      );

      if (state.room) render();
      scheduleReconnect();
    };

    ws.onerror = () => {
      // Закрытие обработает onclose
    };
  }

  function sendMessage(payload) {
    if (state.ws && state.connected && state.ws.readyState === WebSocket.OPEN) {
      state.ws.send(JSON.stringify(payload));
      return true;
    }
    return false;
  }

  function sendOrQueue(payload) {
    if (sendMessage(payload)) return;
    state.pendingMessage = payload;
    state.suppressReconnect = false;
    connect();
  }

  // -------------------------------------------------------------------------
  // Обработка сообщений сервера
  // -------------------------------------------------------------------------

  function handleServerMessage(raw) {
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch (_) {
      return;
    }
    if (!msg || typeof msg !== 'object') return;

    switch (msg.type) {
      case 'state':
        state.room = msg.state;
        state.movePending = false;
        clearTimeout(state.moveTimer);
        showGame();
        render();
        break;

      case 'no_session':
        if (state.room) {
          state.room = null;
          state.movePending = false;
          showLobby();
          showToast('Сохранённая партия не найдена', 'info');
        }
        break;

      case 'error': {
        state.movePending = false;
        clearTimeout(state.moveTimer);
        const text = msg.message || 'Произошла ошибка';
        const warningCodes = ['conflict', 'not_your_turn', 'cell_taken', 'game_over', 'bad_state', 'bad_request'];
        if (msg.code === 'conflict') {
          showToast(text, 'warning', 5000);
        } else if (warningCodes.includes(msg.code)) {
          showToast(text, 'warning');
        } else {
          showToast(text, 'error');
        }
        if (msg.code === 'not_in_room') {
          state.room = null;
          showLobby();
        } else if (state.room) {
          render();
        }
        break;
      }

      case 'room_closed':
        state.room = null;
        state.movePending = false;
        clearTimeout(state.moveTimer);
        showLobby();
        showToast(msg.message || 'Комната закрыта', 'warning', 4500);
        break;

      case 'left':
        state.room = null;
        state.movePending = false;
        clearTimeout(state.moveTimer);
        showLobby();
        break;

      default:
        break;
    }
  }

  // -------------------------------------------------------------------------
  // Переключение экранов
  // -------------------------------------------------------------------------

  function showLobby() {
    el.viewGame.hidden = true;
    el.viewLobby.hidden = false;
    document.title = 'Крестики-нолики — онлайн';
  }

  function showGame() {
    if (el.viewGame.hidden) {
      el.viewLobby.hidden = true;
      el.viewGame.hidden = false;
    }
    if (state.room) {
      document.title = `Комната ${state.room.code} · Крестики-нолики`;
    }
    if (location.search) {
      try {
        history.replaceState(null, '', location.pathname);
      } catch (_) { /* ignore */ }
    }
  }

  // -------------------------------------------------------------------------
  // Отрисовка игрового экрана
  // -------------------------------------------------------------------------

  function render() {
    const room = state.room;
    if (!room) return;

    el.roomCode.textContent = room.code;

    renderPlayer('X', room);
    renderPlayer('O', room);
    renderBoard(room);
    renderStatus(room);
    renderActions(room);

    el.waitingOverlay.hidden = Boolean(room.players.O);
  }

  function playerStatusText(room, mark, player) {
    if (!player) return mark === 'O' ? 'Ещё не подключился' : '—';
    if (!player.connected) return 'Не в сети';
    if (room.status === 'playing') {
      return room.turn === mark ? 'Ходит' : 'Ожидает хода';
    }
    if (room.status === 'waiting') {
      return mark === 'X' ? 'Ожидает соперника' : '—';
    }
    if (room.status === 'won' || room.status === 'draw') {
      return room.rematchVotes && room.rematchVotes[mark] ? 'Готов сыграть ещё' : 'Партия завершена';
    }
    return '';
  }

  function renderPlayer(mark, room) {
    const parts = playerParts[mark];
    const player = room.players[mark];
    const isSelf = room.you === mark;
    const isActive = Boolean(
      player && player.connected && room.status === 'playing' && room.turn === mark
    );

    parts.card.classList.toggle('player--self', isSelf);
    parts.card.classList.toggle('player--active', isActive);
    parts.card.classList.toggle('player--offline', Boolean(player && !player.connected));
    parts.card.classList.toggle('player--missing', !player);

    parts.name.textContent = player ? player.name : 'Ожидание…';
    parts.name.title = player ? player.name : '';
    parts.you.hidden = !isSelf;
    parts.score.textContent = String(room.score[mark] || 0);

    parts.status.textContent = playerStatusText(room, mark, player);

    let dotClass = 'dot--offline';
    if (player && player.connected) {
      if (isActive) dotClass = 'dot--active';
      else if (room.status === 'waiting') dotClass = 'dot--waiting';
      else dotClass = 'dot--online';
    }
    parts.dot.className = `dot ${dotClass}`;
  }

  function renderBoard(room) {
    const isMyTurn = room.status === 'playing' && room.turn === room.you;
    const canClick = isMyTurn && state.connected && !state.movePending;

    el.board.classList.toggle('board--you-x', room.you === 'X');
    el.board.classList.toggle('board--you-o', room.you === 'O');
    el.board.classList.toggle('board--locked', !canClick);

    for (let i = 0; i < 9; i++) {
      const cell = cellEls[i];
      const content = cell.firstElementChild;
      const value = room.board[i];
      const prev = cell.dataset.value || '';
      const empty = value === null;
      const inWinLine = Array.isArray(room.winningLine) && room.winningLine.includes(i);

      cell.classList.toggle('cell--x', value === 'X');
      cell.classList.toggle('cell--o', value === 'O');
      cell.classList.toggle('cell--empty', empty);
      cell.classList.toggle('cell--win', inWinLine);
      cell.classList.toggle('cell--dim', room.status === 'won' && !inWinLine && value !== null);

      if (prev !== (value || '')) {
        cell.dataset.value = value || '';
        content.textContent = value || '';
        if (value) {
          content.classList.remove('pop');
          void content.offsetWidth;
          content.classList.add('pop');
        }
      }

      const clickable = canClick && empty;
      if (clickable) {
        cell.dataset.ghost = room.you;
      } else {
        delete cell.dataset.ghost;
      }
      cell.disabled = !clickable;
      cell.setAttribute(
        'aria-label',
        value ? `Клетка ${i + 1}: ${value}` : `Клетка ${i + 1}: пусто`
      );
    }
  }

  function renderStatus(room) {
    const oppMark = room.you === 'X' ? 'O' : 'X';
    const opp = room.players[oppMark];
    let main = '';
    let sub = '';
    let tone = 'wait';

    if (!opp) {
      main = 'Ожидаем соперника';
      sub = `Код комнаты: ${room.code}`;
      tone = 'wait';
    } else if (room.status === 'playing') {
      if (!opp.connected) {
        main = 'Соперник отключился';
        sub = 'Партия сохранена — игра продолжится, когда он вернётся';
        tone = 'wait';
      } else if (room.turn === room.you) {
        main = 'Ваш ход';
        sub = `Вы играете за ${room.you} · Раунд ${room.round}`;
        tone = 'turn';
      } else {
        main = 'Ход соперника';
        sub = `Вы играете за ${room.you} · Раунд ${room.round}`;
        tone = 'wait';
      }
    } else if (room.status === 'won') {
      if (room.winner === room.you) {
        main = 'Вы победили!';
        tone = 'win';
      } else {
        main = 'Победил соперник';
        tone = 'lose';
      }
      sub = `Раунд ${room.round} завершён`;
    } else if (room.status === 'draw') {
      main = 'Ничья';
      sub = `Раунд ${room.round} завершён`;
      tone = 'draw';
    }

    el.statusText.textContent = main;
    el.statusSub.textContent = sub;
    el.statusBar.dataset.tone = tone;
  }

  function renderActions(room) {
    const finished = room.status === 'won' || room.status === 'draw';
    el.gameActions.hidden = !finished;

    if (!finished) return;

    const voted = Boolean(room.rematchVotes && room.rematchVotes[room.you]);
    el.btnRematch.disabled = voted || !state.connected;
    el.btnRematch.textContent = voted ? 'Ожидаем соперника…' : 'Сыграть ещё';
  }

  // -------------------------------------------------------------------------
  // Действия игрока
  // -------------------------------------------------------------------------

  function onCellClick(index) {
    const room = state.room;
    if (!room || !state.connected || state.movePending) return;
    if (room.status !== 'playing' || room.turn !== room.you) return;
    if (room.board[index] !== null) return;

    state.movePending = true;
    clearTimeout(state.moveTimer);
    state.moveTimer = setTimeout(() => {
      state.movePending = false;
      if (state.room) render();
    }, 3000);

    sendMessage({
      type: 'move',
      token: state.token,
      cell: index,
      expectedVersion: room.version
    });

    render();
  }

  function roomLink(code) {
    return `${location.origin}/?room=${encodeURIComponent(code)}`;
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (_) { /* переходим к запасному способу */ }

    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.className = 'clipboard-helper';
      ta.setAttribute('readonly', '');
      document.body.appendChild(ta);
      ta.select();
      ta.setSelectionRange(0, ta.value.length);
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch (_) {
      return false;
    }
  }

  async function copyWithToast(text, okMessage) {
    const ok = await copyText(text);
    if (ok) showToast(okMessage, 'success');
    else showToast('Не удалось скопировать. Скопируйте вручную.', 'error');
  }

  function bindEvents() {
    el.inputName.addEventListener('input', () => {
      storage.set(STORAGE_KEYS.name, el.inputName.value.slice(0, MAX_NAME));
    });

    el.inputName.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      const code = normalizeCode(el.inputCode.value);
      if (code.length === 5) {
        el.formJoin.requestSubmit();
      } else {
        el.btnCreate.click();
      }
    });

    el.inputCode.addEventListener('input', () => {
      const pos = el.inputCode.selectionStart;
      const clean = normalizeCode(el.inputCode.value);
      if (clean !== el.inputCode.value) {
        el.inputCode.value = clean;
        try { el.inputCode.setSelectionRange(pos, pos); } catch (_) { /* ignore */ }
      }
    });

    el.btnCreate.addEventListener('click', () => {
      const name = saveName();
      sendOrQueue({ type: 'create', token: state.token, name });
    });

    el.btnQuick.addEventListener('click', () => {
      const name = saveName();
      sendOrQueue({ type: 'quick', token: state.token, name });
    });

    el.formJoin.addEventListener('submit', (event) => {
      event.preventDefault();
      const code = normalizeCode(el.inputCode.value);
      el.inputCode.value = code;
      if (code.length !== 5) {
        showToast('Введите 5-символьный код комнаты', 'warning');
        el.inputCode.focus();
        return;
      }
      const name = saveName();
      sendOrQueue({ type: 'join', token: state.token, room: code, name });
    });

    el.btnCopyCode.addEventListener('click', () => {
      if (!state.room) return;
      copyWithToast(state.room.code, `Код ${state.room.code} скопирован`);
    });

    const invite = () => {
      if (!state.room) return;
      copyWithToast(roomLink(state.room.code), 'Ссылка-приглашение скопирована');
    };
    el.btnInvite.addEventListener('click', invite);
    el.btnCopyLink.addEventListener('click', invite);

    el.btnRematch.addEventListener('click', () => {
      if (!state.room || !state.connected || el.btnRematch.disabled) return;
      el.btnRematch.disabled = true;
      el.btnRematch.textContent = 'Ожидаем соперника…';
      sendMessage({ type: 'rematch', token: state.token });
    });

    el.btnLeave.addEventListener('click', () => {
      const token = state.token;
      const wasConnected = state.connected;

      state.room = null;
      state.movePending = false;
      clearTimeout(state.moveTimer);
      showLobby();

      if (wasConnected) {
        sendMessage({ type: 'leave', token });
      } else {
        state.pendingMessage = { type: 'leave', token };
        state.suppressReconnect = false;
        connect();
      }
    });

    window.addEventListener('online', () => {
      if (!state.connected && !state.suppressReconnect) connect();
    });

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && !state.connected && !state.suppressReconnect) {
        connect();
      }
    });
  }

  // -------------------------------------------------------------------------
  // Запуск
  // -------------------------------------------------------------------------

  function init() {
    buildBoard();
    bindEvents();

    el.inputName.value = storage.get(STORAGE_KEYS.name) || '';

    const params = new URLSearchParams(location.search);
    const inviteCode = normalizeCode(params.get('room') || '');
    if (inviteCode.length === 5) {
      el.inputCode.value = inviteCode;
      el.inviteHint.textContent = `Вас пригласили в комнату ${inviteCode}. Введите имя и нажмите «Войти».`;
      el.inviteHint.hidden = false;
    }

    el.inputName.focus();
    connect();
  }

  init();
})();
