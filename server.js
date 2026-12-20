/**
 * Ali Fawzi - game server (Express + Socket.io).
 * All game rules live here; clients only send intents and render the state they receive.
 * Key point: guessers never receive the colour of unrevealed cards.
 */
const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const WORDS = require('./words');

const app = express();
const server = http.createServer(app);
const io = new Server(server);
app.use(express.static(path.join(__dirname, 'public')));

const rooms = new Map(); // code -> room
const other = (team) => (team === 'red' ? 'blue' : 'red');
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const newCode = () => { let c; do { c = String(1000 + Math.floor(Math.random() * 9000)); } while (rooms.has(c)); return c; };
const clean = (s, n) => String(s || '').trim().slice(0, n);

/** Build a new 5x5 board: 9 cards for the starting team, 8 for the other, 7 neutral, 1 assassin. */
function newGame() {
  const first = Math.random() < 0.5 ? 'red' : 'blue';
  const types = shuffle([...Array(9).fill(first), ...Array(8).fill(other(first)), ...Array(7).fill('neutral'), 'assassin']);
  const words = shuffle([...WORDS]).slice(0, 25);
  return {
    cards: words.map((word, i) => ({ word, type: types[i], revealed: false })),
    turn: first, clue: null, guessesLeft: 0, winner: null, reason: null,
  };
}
const left = (g, team) => g.cards.filter((c) => c.type === team && !c.revealed).length;

/** Per-player view of the room. Card colours are hidden from guessers until revealed. */
function viewFor(room, id) {
  const me = room.players.get(id);
  const g = room.game;
  const seeKey = me.role === 'spymaster' || (g && g.winner);
  return {
    code: room.code, host: room.host, you: id, phase: g ? 'game' : 'lobby',
    players: [...room.players].map(([pid, p]) => ({ id: pid, name: p.name, team: p.team, role: p.role })),
    game: g && {
      turn: g.turn, clue: g.clue, guessesLeft: g.guessesLeft, winner: g.winner, reason: g.reason,
      left: { red: left(g, 'red'), blue: left(g, 'blue') },
      cards: g.cards.map((c) => ({ word: c.word, revealed: c.revealed, type: c.revealed || seeKey ? c.type : null })),
    },
  };
}
const broadcast = (room) => { for (const id of room.players.keys()) io.to(id).emit('state', viewFor(room, id)); };

function endTurn(g) { g.turn = other(g.turn); g.clue = null; g.guessesLeft = 0; }
function finish(g, winner, reason) { g.winner = winner; g.reason = reason; g.clue = null; }

io.on('connection', (socket) => {
  let room = null;
  const err = (m) => socket.emit('err', m);
  const me = () => room && room.players.get(socket.id);
  const enter = (r, name) => {
    room = r; socket.join(r.code);
    r.players.set(socket.id, { name, team: null, role: null });
    broadcast(r);
  };

  socket.on('create', (name) => {
    name = clean(name, 16); if (!name) return err('اكتب اسمك أولاً');
    const r = { code: newCode(), host: socket.id, players: new Map(), game: null };
    rooms.set(r.code, r); enter(r, name);
  });
    socket.on('join', ({ code, name } = {}) => {
    name = clean(name, 16); const r = rooms.get(clean(code, 4));
    if (!name) return err('اكتب اسمك أولاً');
    if (!r) return err('الغرفة غير موجودة');
    if (r.players.size >= 16) return err('الغرفة ممتلئة');
    if (r.game) return err('اللعبة بدأت بالفعل');
    enter(r, name);
  });

  // Choose a team and role (lobby only). One spymaster per team.
  socket.on('seat', ({ team, role } = {}) => {
    const p = me(); if (!p || room.game) return;
    if (!['red', 'blue'].includes(team) || !['spymaster', 'guesser'].includes(role)) return;
    const taken = [...room.players].some(([id, q]) => id !== socket.id && q.team === team && q.role === 'spymaster');
    if (role === 'spymaster' && taken) return err('قائد الجواسيس محجوز');
    p.team = team; p.role = role; broadcast(room);
  });

  socket.on('start', () => {
    if (!room || room.host !== socket.id || room.game) return;
    const ps = [...room.players.values()];
    for (const t of ['red', 'blue']) {
      if (!ps.some((p) => p.team === t && p.role === 'spymaster') || !ps.some((p) => p.team === t && p.role === 'guesser'))
        return err('كل فريق يحتاج قائد جواسيس ومخمّناً واحداً على الأقل');
    }
    room.game = newGame(); broadcast(room);
  });
  // Spymaster gives a one-word clue and a number (1-9).
  socket.on('clue', ({ word, number } = {}) => {
    const p = me(), g = room && room.game;
    if (!g || g.winner || p.role !== 'spymaster' || p.team !== g.turn || g.clue) return;
    word = clean(word, 20); number = parseInt(number, 10);
    if (!word || /\s/.test(word)) return err('التلميح يجب أن يكون كلمة واحدة');
    if (!(number >= 1 && number <= 9)) return err('اختر رقماً من 1 إلى 9');
    if (g.cards.some((c) => !c.revealed && c.word === word)) return err('لا يمكن استخدام كلمة من اللوحة');
    g.clue = { word, number }; g.guessesLeft = number + 1; broadcast(room);
  });

  socket.on('guess', (i) => {
    const p = me(), g = room && room.game;
    if (!g || g.winner || p.role !== 'guesser' || p.team !== g.turn || !g.clue) return;
    const c = g.cards[i]; if (!c || c.revealed) return;
    c.revealed = true;
    if (c.type === 'assassin') finish(g, other(g.turn), 'assassin');          // assassin: hitting team loses
    else if (left(g, 'red') === 0) finish(g, 'red', 'all');                    // a team found all its words
    else if (left(g, 'blue') === 0) finish(g, 'blue', 'all');
    else if (c.type === g.turn && --g.guessesLeft > 0) { /* correct: keep guessing */ }
    else endTurn(g);                                                           // wrong card or out of guesses
    broadcast(room);
  });
  socket.on('pass', () => {
    const p = me(), g = room && room.game;
    if (!g || g.winner || p.role !== 'guesser' || p.team !== g.turn || !g.clue) return;
    endTurn(g); broadcast(room);
  });

  socket.on('again', () => { // host returns everyone to the lobby for a new round
    if (room && room.host === socket.id && room.game && room.game.winner) { room.game = null; broadcast(room); }
  });

  socket.on('disconnect', () => {
    if (!room) return;
    room.players.delete(socket.id);
    if (!room.players.size) return void rooms.delete(room.code);
    if (room.host === socket.id) room.host = room.players.keys().next().value;
    broadcast(room);
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Ali Fawzi running on http://localhost:${PORT}`));
