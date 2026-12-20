/** Ali Fawzi - client. Renders whatever state the server sends; sends only intents. */
const socket = io();
let S = null; // latest state from the server

const $ = (s) => document.querySelector(s);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const TEAM = { red: 'الأحمر', blue: 'الأزرق' };
const other = (t) => (t === 'red' ? 'blue' : 'red');

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.id); toast.id = setTimeout(() => t.classList.remove('show'), 2600);
}

socket.on('state', (s) => { S = s; render(); });
socket.on('err', toast);

// ---- Home ----
const roomFromUrl = new URLSearchParams(location.search).get('room');
if (roomFromUrl) $('#code').value = roomFromUrl;
$('#name').value = localStorage.getItem('af-name') || '';
const myName = () => { const n = $('#name').value.trim(); localStorage.setItem('af-name', n); return n; };
$('#create').onclick = () => socket.emit('create', myName());
$('#join').onclick = () => socket.emit('join', { code: $('#code').value.trim(), name: myName() });
$('#share').onclick = () => {
  const url = `${location.origin}/?room=${S.code}`;
  (navigator.share ? navigator.share({ title: 'Ali Fawzi', url }) : navigator.clipboard.writeText(url).then(() => toast('تم نسخ الرابط'))).catch(() => {});
};

// ---- Lobby / game actions ----
$('#start').onclick = () => socket.emit('start');
$('#pass').onclick = () => socket.emit('pass');
$('#again').onclick = () => socket.emit('again');
$('#clueForm').onsubmit = (e) => {
  e.preventDefault();
  socket.emit('clue', { word: $('#clueWord').value, number: $('#clueNum').value });
  $('#clueWord').value = '';
};

function render() {
  const phase = S ? S.phase : 'home';
  for (const id of ['home', 'lobby', 'game']) $('#' + id).hidden = id !== phase;
  if (phase === 'lobby') renderLobby();
  if (phase === 'game') renderGame();
}

function renderLobby() {
  $('#roomCode').textContent = S.code;
  const box = $('#teams'); box.replaceChildren();
  const label = (p) => p.name + (p.id === S.you ? ' (أنت)' : '');
  for (const team of ['red', 'blue']) {
    const col = el('div', 'team ' + team);
    const spy = S.players.find((p) => p.team === team && p.role === 'spymaster');
    const guessers = S.players.filter((p) => p.team === team && p.role === 'guesser');
    col.append(el('h3', null, 'الفريق ' + TEAM[team]),
      el('div', 'slot', 'قائد الجواسيس: ' + (spy ? label(spy) : '—')),
      el('div', 'slot', 'المخمّنون: ' + (guessers.map(label).join('، ') || '—')));
    for (const [role, text] of [['spymaster', 'كن قائد جواسيس'], ['guesser', 'كن مخمّناً']]) {
      const b = el('button', 'btn small', text);
      b.onclick = () => socket.emit('seat', { team, role });
      col.append(b);
    }
    box.append(col);
  }
  const free = S.players.filter((p) => !p.team);
  $('#unassigned').textContent = free.length ? 'بدون فريق: ' + free.map(label).join('، ') : '';
  const isHost = S.host === S.you;
  $('#start').hidden = !isHost; $('#waitHost').hidden = isHost;
}

function renderGame() {
  const g = S.game, me = S.players.find((p) => p.id === S.you);
  const isSpy = me.role === 'spymaster', myTurn = me.team === g.turn && !g.winner;
  $('#redLeft').textContent = g.left.red; $('#blueLeft').textContent = g.left.blue;
  const turn = $('#turn'); turn.textContent = g.winner ? 'انتهت اللعبة' : 'دور الفريق ' + TEAM[g.turn]; turn.className = 'turn ' + g.turn;

  $('#clueForm').hidden = !(isSpy && myTurn && !g.clue);
  $('#clueView').hidden = !g.clue;
  if (g.clue) $('#clueView').textContent = `${g.clue.word} · ${g.clue.number}   (المحاولات المتبقية: ${g.guessesLeft})`;
  $('#pass').hidden = !(myTurn && !isSpy && g.clue);

  let status = '';
  if (!g.winner) {
    if (!me.team) status = 'أنت تشاهد اللعبة';
    else if (!g.clue) status = isSpy && myTurn ? 'أعطِ فريقك تلميحاً' : 'بانتظار تلميح قائد ' + TEAM[g.turn];
    else status = myTurn && !isSpy ? 'اختر كلمة من اللوحة' : isSpy ? 'فريقك يخمّن الآن' : 'الفريق الآخر يخمّن';
  }
  $('#status').textContent = status;

  const grid = $('#grid'); grid.replaceChildren();
  g.cards.forEach((c, i) => {
    const b = el('button', 'card' + (c.revealed ? ' revealed' : ''), c.word);
    if (c.type) b.dataset.type = c.type;
    b.disabled = c.revealed || isSpy || !myTurn || !g.clue;
    b.onclick = () => socket.emit('guess', i);
    grid.append(b);
  });

  $('#over').hidden = !g.winner;
  if (g.winner) {
    $('#overTitle').textContent = `فاز الفريق ${TEAM[g.winner]} 🎉`;
    $('#overText').textContent = g.reason === 'assassin'
      ? `الفريق ${TEAM[other(g.winner)]} كشف كلمة القاتل 💀`
      : `الفريق ${TEAM[g.winner]} كشف كل كلماته`;
    $('#again').hidden = S.host !== S.you;
  }
}
render();
