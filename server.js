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
