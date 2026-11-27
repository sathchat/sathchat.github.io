/* NBA schedule builder. Same CSV columns, IDs and filename as the original nba_game_input.html. */
(function () {
  'use strict';
  var teams = [{"id":1610612737,"city":"Atlanta","name":"Hawks"},{"id":1610612738,"city":"Boston","name":"Celtics"},{"id":1610612751,"city":"Brooklyn","name":"Nets"},{"id":1610612766,"city":"Charlotte","name":"Hornets"},{"id":1610612741,"city":"Chicago","name":"Bulls"},{"id":1610612739,"city":"Cleveland","name":"Cavaliers"},{"id":1610612742,"city":"Dallas","name":"Mavericks"},{"id":1610612743,"city":"Denver","name":"Nuggets"},{"id":1610612765,"city":"Detroit","name":"Pistons"},{"id":1610612744,"city":"Golden State","name":"Warriors"},{"id":1610612745,"city":"Houston","name":"Rockets"},{"id":1610612754,"city":"Indiana","name":"Pacers"},{"id":1610612746,"city":"LA","name":"Clippers"},{"id":1610612747,"city":"Los Angeles","name":"Lakers"},{"id":1610612763,"city":"Memphis","name":"Grizzlies"},{"id":1610612748,"city":"Miami","name":"Heat"},{"id":1610612749,"city":"Milwaukee","name":"Bucks"},{"id":1610612750,"city":"Minnesota","name":"Timberwolves"},{"id":1610612740,"city":"New Orleans","name":"Pelicans"},{"id":1610612752,"city":"New York","name":"Knicks"},{"id":1610612760,"city":"Oklahoma City","name":"Thunder"},{"id":1610612753,"city":"Orlando","name":"Magic"},{"id":1610612755,"city":"Philadelphia","name":"76ers"},{"id":1610612756,"city":"Phoenix","name":"Suns"},{"id":1610612757,"city":"Portland","name":"Trail Blazers"},{"id":1610612758,"city":"Sacramento","name":"Kings"},{"id":1610612759,"city":"San Antonio","name":"Spurs"},{"id":1610612761,"city":"Toronto","name":"Raptors"},{"id":1610612762,"city":"Utah","name":"Jazz"},{"id":1610612764,"city":"Washington","name":"Wizards"}];
  var STORE = 'nba-schedule-builder:v1';
  var $ = function (id) { return document.getElementById(id); };
  var home = $('home'), away = $('away'), date = $('date'), time = $('time');
  var tbody = $('rows'), msg = $('msg'), exportBtn = $('export'), clearBtn = $('clear'), count = $('count');
  var games = [];

  function label(id) { var t = teams.find(function (x) { return x.id === id; }); return t.city + ' ' + t.name; }
  teams.forEach(function (t, i) {
    home.add(new Option(label(t.id), t.id));
    away.add(new Option(label(t.id), t.id, false, i === 1));
  });
  date.value = Theme.localDateString(new Date());

  // Same scheme as the original tool: YYYYMMDD + last 3 digits of home id + last 3 of away id.
  function gameId(ymd, h, a) { return ymd.replace(/-/g, '') + String(h).slice(-3) + String(a).slice(-3); }

  function say(text, kind) { msg.textContent = text; msg.setAttribute('data-kind', kind || 'info'); }
  function save() { try { localStorage.setItem(STORE, JSON.stringify(games)); } catch (e) { /* private mode */ } }
  function load() { try { games = JSON.parse(localStorage.getItem(STORE)) || []; } catch (e) { games = []; } }

  function render() {
    tbody.textContent = '';
    if (!games.length) {
      var tr = tbody.insertRow(); tr.className = 'empty';
      var td = tr.insertCell(); td.colSpan = 7;
      td.textContent = 'No games yet. Pick two teams and a date, then add the game.';
    }
    games.forEach(function (g, i) {
      var tr = tbody.insertRow();
      [g.gameId, g.gameDate, g.hometeamId, g.awayteamId, label(g.hometeamId), label(g.awayteamId)].forEach(function (v) {
        tr.insertCell().textContent = v;
      });
      var b = document.createElement('button');
      b.className = 'remove'; b.type = 'button'; b.textContent = 'Remove';
      b.setAttribute('aria-label', 'Remove ' + label(g.awayteamId) + ' at ' + label(g.hometeamId));
      b.addEventListener('click', function () { games.splice(i, 1); save(); render(); say('Game removed.'); });
      tr.insertCell().appendChild(b);
    });
    exportBtn.disabled = clearBtn.disabled = !games.length;
    count.textContent = games.length === 1 ? '1 game' : games.length + ' games';
  }

  $('form').addEventListener('submit', function (e) {
    e.preventDefault();
    var h = +home.value, a = +away.value;
    if (h === a) return say('Home and away must be different teams.', 'error');
    if (!date.value) return say('Choose a date for the game.', 'error');
    var t = (time.value || '19:30') + ':00';
    var g = { gameId: gameId(date.value, h, a), gameDate: date.value + ' ' + t.slice(0, 8), hometeamId: h, awayteamId: a };
    if (games.some(function (x) { return x.gameId === g.gameId; })) return say('That matchup is already on this date.', 'error');
    games.push(g); save(); render();
    say('Added ' + label(a) + ' at ' + label(h) + '.');
  });

  exportBtn.addEventListener('click', function () {
    var lines = ['gameId,gameDate,hometeamId,awayteamId'].concat(games.map(function (g) {
      return [g.gameId, g.gameDate, g.hometeamId, g.awayteamId].join(',');
    }));
    var url = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' }));
    var link = document.createElement('a'); link.href = url; link.download = 'custom_schedule.csv';
    document.body.appendChild(link); link.click(); link.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    say('Exported custom_schedule.csv.');
  });
  clearBtn.addEventListener('click', function () { games = []; save(); render(); say('All games cleared.'); });

  load(); render();
})();
