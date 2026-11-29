// The packs' shared widget kit, put in front of every widget's own main.js when a pack is built.
// It sits on Lightair's widget bridge (window.lightair, /lightair.js) and gives each widget:
//   - its settings applied live: every field as a CSS variable on <html> (--accent, --textSize)
//     and as a data attribute (data-palette="aqua", data-reduce-motion="true"), on load and
//     whenever the streamer changes one (Lightair sends new values without reloading the page);
//   - small helpers for names, amounts, chat lines, time and storage;
//   - Kit.alerts(): the alert flow for a skin of Lightair's alert box (one alert at a time from
//     Lightair's queue, per-kind on/off and minimums, read-aloud, Skip).
var Kit = (function () {
  var root = document.documentElement;
  var listeners = [];
  var fields = {};

  function kebab(k) { return String(k).replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase(); }

  function apply(f) {
    fields = f || {};
    Object.keys(fields).forEach(function (k) {
      var v = fields[k];
      if (typeof v === 'number') root.style.setProperty('--' + k, String(v));
      else if (typeof v === 'string' && /^(#[0-9a-f]{3,8}|rgba?\(|hsla?\()/i.test(v.trim())) root.style.setProperty('--' + k, v.trim());
      if (typeof v === 'boolean' || (typeof v === 'string' && v.length <= 40 && !/[\n<>"]/.test(v))) {
        root.setAttribute('data-' + kebab(k), String(v));
      }
    });
    var reduce = fields.reduceMotion === true ||
      (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    root.classList.toggle('reduce-motion', !!reduce);
    listeners.forEach(function (fn) { try { fn(fields); } catch (e) { console.error(e); } });
  }

  if (window.lightair) {
    lightair.on('load', function (api) { apply(api.fields); });
    lightair.on('reload', function (api) { apply(api.fields); });
    lightair.on('fields', apply);
  }

  function esc(s) { return window.lightair ? lightair.escape(s) : String(s == null ? '' : s); }

  // what kind of event: follow, sub, paid, cheer, raid, redeem, message, deletion, notice
  function kind(e) {
    if (!e) return '';
    if (e.kind && e.kind.type === 'notice' && e.paid && e.paid.currency === 'CHANNEL_POINTS') return 'redeem';
    if (e.kind && e.kind.type === 'deletion') return 'deletion';
    return window.lightair ? lightair.kindOf(e) : (e.kind && e.kind.type) || '';
  }

  function name(e) { return (e && e.user && (e.user.display_name || e.user.login)) || (e && e.name) || ''; }

  // an event's amount as shown: "$25.00", "500 bits", "84 viewers", "7 months"
  function amount(e) {
    var k = kind(e);
    if (k === 'raid') return (e.kind.viewers || 0) + ' viewers';
    if (e.paid && e.paid.display) return e.paid.display;
    if (k === 'sub' && e.headline) {
      var m = /(\d+)\s*months?/i.exec(e.headline);
      if (m) return m[1] + (m[1] === '1' ? ' month' : ' months');
    }
    return '';
  }

  // the roles Lightair gives a user: broadcaster, moderator, vip, subscriber, member, verified
  function roles(e) { return (e && e.user && e.user.roles || []).map(function (r) { return String(r).toLowerCase(); }); }

  // the most important role, for a badge: broadcaster, mod, vip, sub, or ''
  function badge(e) {
    var r = roles(e);
    if (r.indexOf('broadcaster') >= 0) return 'host';
    if (r.indexOf('moderator') >= 0) return 'mod';
    if (r.indexOf('vip') >= 0) return 'vip';
    if (r.indexOf('subscriber') >= 0 || r.indexOf('member') >= 0) return 'sub';
    return '';
  }

  // a message as safe HTML: text, emotes as pictures, never the sender's own HTML
  function message(e, emoteSize) { return window.lightair ? lightair.render(e, emoteSize) : esc(e && e.text); }

  function icon(platform) { return window.lightair ? lightair.icon(platform) : ''; }

  // "{name} gave {amount}" with an event's values
  function format(template, e) { return window.lightair ? lightair.format(template, e) : String(template || ''); }

  // "2m", "1h", "now"
  function ago(ts, now) {
    var s = Math.max(0, Math.round(((now || Date.now()) - ts) / 1000));
    if (s < 45) return 'now';
    if (s < 3600) return Math.round(s / 60) + 'm';
    if (s < 86400) return Math.round(s / 3600) + 'h';
    return Math.round(s / 86400) + 'd';
  }

  // 3725 s -> "1:02:05"; 125 s -> "2:05"
  function clock(totalSeconds, alwaysHours) {
    var t = Math.max(0, Math.floor(totalSeconds));
    var h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60;
    var mm = (h || alwaysHours) && m < 10 ? '0' + m : String(m);
    return (h || alwaysHours ? h + ':' : '') + mm + ':' + (s < 10 ? '0' + s : s);
  }

  function get(k, fallback) {
    var v = window.lightair && lightair.storage ? lightair.storage[k] : undefined;
    return v === undefined || v === null ? fallback : v;
  }
  function put(k, v) { if (window.lightair) lightair.store(k, v); }

  // every event Lightair has sent so far (the recent ones first given on load, then live),
  // oldest first, without repeats; fn(list, newest) runs each time it changes
  function history(fn, max) {
    var list = [], seen = {};
    max = max || 100;
    function add(e) {
      if (!e || seen[e.id]) return false;
      seen[e.id] = true;
      if (kind(e) === 'deletion') {
        var k = e.kind;
        list = list.filter(function (x) {
          return !((k.native_id && x.native_id === k.native_id) || (k.user_id && x.user && x.user.id === k.user_id));
        });
        return true;
      }
      list.push(e);
      if (list.length > max) list.shift();
      return true;
    }
    if (window.lightair) {
      lightair.on('load', function (api) { (api.recents || []).forEach(add); fn(list, null); });
      lightair.on('event', function (e) { if (add(e)) fn(list, e); });
    }
    return { list: function () { return list; } };
  }

  // The alert flow for a skin of Lightair's alert box. opts:
  //   show(e, kind, fields): put the alert on screen (return nothing)
  //   hide(): start taking it off
  //   outMs: how long hide's exit takes (default 500)
  // Fields it reads (the built-in alert box's names): duration, speak, <kind>Enabled, paidMin,
  // cheerMin, <kind>Text, <kind>Sound, volume.
  function alerts(opts) {
    var timer = null, showing = false, audio = new Audio();
    function end() {
      if (!showing) return;
      showing = false;
      clearTimeout(timer);
      try { opts.hide(); } catch (err) { console.error(err); }
      setTimeout(function () { lightair.done(); }, opts.outMs == null ? 500 : opts.outMs);
    }
    if (!window.lightair) return;
    lightair.on('skip', end);
    lightair.on('sound', function (m) {
      var a = new Audio(lightair.file(m.file));
      a.volume = Math.min(1, (+m.volume || 100) / 100);
      a.play().catch(function () {});
    });
    lightair.on('alert', function (e) {
      var f = fields, k = kind(e);
      var min = k === 'paid' ? +f.paidMin || 0 : k === 'cheer' ? +f.cheerMin || 0 : 0;
      if (f[k + 'Enabled'] === false || (e.paid && e.paid.amount < min)) return lightair.done();
      showing = true;
      try { opts.show(e, k, f); } catch (err) { console.error(err); }
      var snd = f[k + 'Sound'];
      if (snd) {
        audio.src = lightair.file(snd);
        audio.volume = Math.min(1, (+f.volume || 0) / 100);
        audio.play().catch(function () {});
      }
      if (f.speak && e.text && (k === 'paid' || k === 'cheer')) lightair.speak(e.text);
      clearTimeout(timer);
      timer = setTimeout(end, Math.max(1, +f.duration || 8) * 1000);
    });
  }

  return {
    onFields: function (fn) { listeners.push(fn); if (window.lightair && lightair.loaded) fn(fields); },
    fields: function () { return fields; },
    esc: esc, kind: kind, name: name, amount: amount, roles: roles, badge: badge, message: message,
    icon: icon, format: format, ago: ago, clock: clock, get: get, put: put, history: history, alerts: alerts
  };
})();

// First Snow's theme and icons, shared by every widget in the pack.
var FS = (function () {
  var root = document.documentElement;
  function lum(hex) {
    var h = String(hex || '').replace('#', '');
    if (h.length === 3) h = h.split('').map(function (c) { return c + c; }).join('');
    var c = [0, 2, 4].map(function (i) { return (parseInt(h.substr(i, 2), 16) || 0) / 255; });
    var f = function (v) { return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
  }
  function theme(f) {
    var cr = f.palette === 'cranberry', op = (+f.plateOpacity || 94) / 100;
    var custom = f.accent && String(f.accent).toUpperCase() !== '#B8274A';
    var acc = custom ? f.accent : (cr ? '#EAF4F7' : '#B8274A');
    var set = function (k, v) { root.style.setProperty(k, v); };
    set('--acc', acc);
    set('--on', lum(acc) > 0.4 ? '#10201C' : '#FFFFFF');
    set('--k1', cr ? '#B8274A' : acc);
    set('--k2', '#EAF4F7');
    set('--plate', cr ? 'rgba(59,16,32,' + op + ')' : 'rgba(16,44,38,' + op + ')');
    set('--s', String((+f.textSize || 100) / 100));
  }
  Kit.onFields(theme);

  var P = {
    follow: '<path d="M32 6v52M9 19l46 26M9 45l46-26M24 10l8 7 8-7M24 54l8-7 8 7"/>',
    sub: '<path class="f" d="M32 5l7.4 15.6 17 2-12.4 11.7 3.2 16.9L32 42.8 16.8 51.2 20 34.3 7.6 22.6l17-2z"/>',
    paid: '<rect x="10" y="28" width="44" height="26"/><rect x="6" y="18" width="52" height="10"/><path d="M32 18v36M32 18c-8-12-18-6-12 0M32 18c8-12 18-6 12 0"/>',
    cheer: '<circle cx="32" cy="38" r="19"/><path d="M26 19h12M32 8v11M20 38q4-8 12-8"/>',
    raid: '<path class="f" d="M32 4L18 24h8L14 40h10L10 56h44L40 40h10L38 24h8z"/>',
    redeem: '<path d="M10 26h34v16a14 14 0 01-14 14h-6a14 14 0 01-14-14zM44 31h4a6 6 0 010 13h-4M20 8q-4 5 0 10M30 8q-4 5 0 10"/>',
    link: '<circle cx="17" cy="17" r="6"/><path d="M23 17v3c0 3 6 3 6-3a12 12 0 10-5 10"/>'
  };
  // icon(kind, size, ink, stroke): the kind's 64-unit icon, outlined (filled where the shape is solid)
  function icon(kind, size, ink, stroke) {
    var vb = kind === 'link' ? '0 0 34 34' : '0 0 64 64', sw = stroke || 5;
    var body = (P[kind] || '').replace(/class="f"/g, 'fill="' + ink + '" stroke="none"');
    return '<svg class="ic" width="' + size + '" height="' + size + '" viewBox="' + vb + '" fill="none" stroke="' + ink + '" stroke-width="' + (kind === 'link' ? 3.5 : sw) +
      '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + body + '</svg>';
  }
  var B = {
    host: '<path d="M10 1v18M2.5 5.5l15 9M2.5 14.5l15-9" stroke="#FFC46B" stroke-width="2" stroke-linecap="round" fill="none"/>',
    mod: '<path d="M10 1L5 8h3l-4 6h4l-3 5h10l-3-5h4l-4-6h3z" fill="#7FD3A0"/>',
    sub: '<path d="M10 1.5l2.5 5.5 6 .7-4.4 4.1 1.2 5.9L10 14.7l-5.3 3 1.2-5.9L1.5 7.7l6-.7z" fill="#F4A3B5"/>',
    vip: '<path d="M10 2l7 8-7 8-7-8z" fill="#FFC46B"/>'
  };
  function badge(name) {
    return B[name] ? '<svg class="bd" width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">' + B[name] + '</svg>' : '';
  }
  var NAMES = ['#7FD3A0', '#9ED8F0', '#F4A3B5', '#FFE08A', '#C9B6F2'];
  function nameColour(n) {
    var h = 0;
    for (var i = 0; i < n.length; i++) h = (h * 31 + n.charCodeAt(i)) >>> 0;
    return NAMES[h % NAMES.length];
  }
  return { icon: icon, badge: badge, nameColour: nameColour };
})();

// First Snow countdown: days, hours, minutes and seconds until a date, or for a length of time
// with start / pause / reset (kept in Lightair's storage so it survives the page reloading).
function target(f) {
  var s = String(f.until || '').trim(), now = new Date(), m;
  if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{2})$/.exec(s))) return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], 0, 0);
  if ((m = /^(\d{1,2}):(\d{2})$/.exec(s))) {
    var t = new Date(now); t.setHours(+m[1], +m[2], 0, 0);
    if (t < now && now - t > 12 * 3600000) t.setDate(t.getDate() + 1);
    return t;
  }
  return null;
}
function left() {
  var f = Kit.fields(), total = Math.max(1, +f.minutes || 60) * 60000;
  if (f.mode !== 'length') {
    var t = target(f);
    if (!t) return { ms: 0, done: false, date: null };
    return { ms: Math.max(0, t - Date.now()), done: t - Date.now() <= 0, date: t };
  }
  var running = Kit.get('running', false), end = Kit.get('endAt', null), rem = Kit.get('remaining', null);
  var v = running && end ? end - Date.now() : rem != null ? rem : total;
  return { ms: Math.max(0, v), total: total, done: v <= 0 && (running || rem === 0), date: null };
}
function draw() {
  var f = Kit.fields(), l = left(), el = document.getElementById('time'), p = function (n) { return (n < 10 ? '0' : '') + n; };
  document.getElementById('title').textContent = f.title || '';
  var cap = f.caption || (l.date ? l.date.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
  document.getElementById('cap').textContent = cap;
  if (l.done) { el.textContent = f.doneText || ''; el.classList.add('done'); return; }
  var t = Math.ceil(l.ms / 1000), d = Math.floor(t / 86400), h = Math.floor(t % 86400 / 3600), m = Math.floor(t % 3600 / 60), s = t % 60;
  el.classList.remove('done');
  el.innerHTML = p(d) + '<u>' + Kit.esc(f.dWord || 'd') + '</u>' + p(h) + '<u>' + Kit.esc(f.hWord || 'h') + '</u>' + p(m) + '<u>' + Kit.esc(f.mWord || 'm') + '</u>' + p(s) + '<u>' + Kit.esc(f.sWord || 's') + '</u>';
}
lightair.on('button', function (name) {
  var l = left(), running = Kit.get('running', false);
  if (name === 'start' && !running) { Kit.put('running', true); Kit.put('endAt', Date.now() + (l.ms || l.total)); }
  if (name === 'pause' && running) { Kit.put('running', false); Kit.put('remaining', l.ms); }
  if (name === 'reset') { Kit.put('running', false); Kit.put('remaining', null); Kit.put('endAt', null); }
  draw();
});
lightair.on('storage', draw);
Kit.onFields(draw);
setInterval(draw, 500);
