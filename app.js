/* 拆词 · 六级 300 —— 单页应用 v3（PWA / 离线版） */
(function () {
  'use strict';

  var DAY = 86400000;
  var APP_VERSION = '3.0.14';
  var KEY = 'chaici.v3';                       /* 键名带版本号 */
  var LEGACY_KEYS = ['chaici.cet6.v1'];        /* 旧版本键名，读取时迁移 */

  var BASE_WORDS = window.WORDS || [];
  var STORIES = window.STORIES || [];
  BASE_WORDS.forEach(function (w) {
    if ((!w.cn || !w.cn.length) && w.sed && w.sed.length) w.cn = w.sed.join('；');
  });
  var WORDS = BASE_WORDS.slice();
  var MAP = new Map();
  var TOPICS = [];

  function normCustom(c) {
    var cn = String(c.cn || '').trim();
    return {
      w: String(c.w || '').trim(),
      ph: c.ph || '', pos: c.pos || '',
      cn: cn, sed: [cn], core: cn,
      topic: c.topic || '自定义',
      ex: c.ex || '', exCn: c.exCn || '',
      hook: c.hook || '', conf: '', custom: 1
    };
  }
  function rebuildWords() {
    WORDS = BASE_WORDS.concat((S.custom || []).map(normCustom).filter(function (w) { return w.w; }));
    MAP = new Map();
    WORDS.forEach(function (w) { MAP.set(w.w.toLowerCase(), w); });
    var set = [];
    WORDS.forEach(function (w) { if (set.indexOf(w.topic) < 0) set.push(w.topic); });
    TOPICS = ['全部'].concat(set);
  }

  /* ---------------- 工具 ---------------- */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function pad(n) { return String(n).padStart(2, '0'); }
  function dkey(ts) {
    var d = new Date(ts == null ? Date.now() : ts);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function today() { return dkey(); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function shuffle(a) {
    var r = a.slice();
    for (var i = r.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = r[i]; r[i] = r[j]; r[j] = t;
    }
    return r;
  }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function norm(s) { return String(s || '').toLowerCase().replace(/[^a-z]/g, ''); }
  function pct(a, b) { return b ? Math.round(a / b * 100) : 0; }
  function ago(t) {
    var s = Math.round((Date.now() - t) / 1000);
    if (s < 60) return '刚刚';
    if (s < 3600) return Math.floor(s / 60) + ' 分钟前';
    if (s < 86400) return Math.floor(s / 3600) + ' 小时前';
    return Math.floor(s / 86400) + ' 天前';
  }
  function storageHealth() {
    var o = { ls: false, idb: !!idb, cards: Object.keys((S && S.cards) || {}).length, at: (S && S._at) || 0 };
    try {
      localStorage.setItem('__p', '1');
      o.ls = localStorage.getItem('__p') === '1';
      localStorage.removeItem('__p');
    } catch (e) { }
    return o;
  }

  /* 不规则变形（少数字，够用就行） */
  var IRREG = {
    cling: 'clung', uphold: 'upheld', withhold: 'withheld',
    arise: 'arose', bear: 'bore', seek: 'sought', flee: 'fled',
    stride: 'strode', undergo: 'underwent', fling: 'flung', spin: 'spun',
    shrink: 'shrank', withdraw: 'withdrew', overcome: 'overcame', overthrow: 'overthrown'
  };

  /* 一个词的“变形友好”正则：处理 y→ies、双写、e 省略、不规则 */
  function wordRe(w, flags) {
    var b = String(w).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    var alts = [b];
    if (/y$/.test(w)) alts.push(b.slice(0, -1) + 'i');
    if (/e$/.test(w)) alts.push(b.slice(0, -1));
    if (/[bcdfghjklmnpqrstvwxz]$/.test(w)) alts.push(b + b.slice(-1));
    if (IRREG[w.toLowerCase()]) alts.push(IRREG[w.toLowerCase()]);
    return new RegExp('\\b(?:' + alts.join('|') + ')(?:s|es|ed|d|ing|ly)?\\b', flags || 'i');
  }

  /* ---------------- 状态 ---------------- */
  function defaults() {
    return {
      v: 3,
      cards: {}, days: {}, sessions: [],
      checkins: {},
      wrong: [], fav: [], read: {}, custom: [],
      streak: { cur: 0, best: 0, last: '' },
      settings: {
        newPerDay: 15, perRound: 5, dailyGoal: 40,
        autoSpeak: true, hideCn: true,
        rate: 0.92, voiceName: '', voiceLang: '',
        examDate: '', autoQuota: true, autoWrong: 3, theme: 'fresh', autoBackup: true, __v: 1
      }
    };
  }
  var S;
  var corrupted = false;

  function normalizeState(s) {
    var d = defaults();
    s.v = 3;
    s.cards = s.cards || {};
    s.days = s.days || {};
    s.sessions = s.sessions || [];
    s.checkins = s.checkins || {};
    s.wrong = s.wrong || [];
    s.fav = s.fav || [];
    s.read = s.read || {};
    s.custom = s.custom || [];
    s.streak = Object.assign(d.streak, s.streak || {});
    s.settings = Object.assign(d.settings, s.settings || {});
    if (!s.settings.__v) { s.settings.autoWrong = 3; s.settings.__v = 1; }
    Object.keys(s.cards).forEach(function (k) {
      var c = s.cards[k] || {};
      s.cards[k] = {
        st: c.st || 0,
        ivl: c.ivl || 0,
        ease: c.ease || 2.5,
        due: c.due || Date.now(),
        reps: c.reps || 0,
        lapses: c.lapses || 0,
        last: c.last || 0,
        wrongHits: c.wrongHits || 0
      };
    });
    return s;
  }

  function load() {
    var d = defaults(), raw = null, from = '';
    try {
      raw = localStorage.getItem(KEY);
      if (raw) from = KEY;
      for (var i = 0; !raw && i < LEGACY_KEYS.length; i++) {
        var lr = localStorage.getItem(LEGACY_KEYS[i]);
        if (lr) { raw = lr; from = LEGACY_KEYS[i]; }
      }
    } catch (e) { return d; }
    if (!raw) return d;

    var s;
    try { s = JSON.parse(raw); } catch (e) { corrupted = true; return d; }
    if (!s || typeof s !== 'object') return d;
    normalizeState(s);
    if (from && from !== KEY) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { } }
    return s;
  }

  /* ---------------- 双保险：IndexedDB 镜像 ---------------- */
  var idb = null, idbTimer = null;
  function openDB() {
    return new Promise(function (resolve) {
      if (!window.indexedDB) return resolve(null);
      var req;
      try { req = indexedDB.open('chaici-db', 1); } catch (e) { return resolve(null); }
      req.onupgradeneeded = function () { try { req.result.createObjectStore('kv'); } catch (e) { } };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { resolve(null); };
    });
  }
  function idbPut(rec) {
    if (!idb) return;
    try { idb.transaction('kv', 'readwrite').objectStore('kv').put(rec, 'state'); } catch (e) { }
  }
  function idbGet() {
    return new Promise(function (resolve) {
      if (!idb) return resolve(null);
      try {
        var r = idb.transaction('kv', 'readonly').objectStore('kv').get('state');
        r.onsuccess = function () { resolve(r.result || null); };
        r.onerror = function () { resolve(null); };
      } catch (e) { resolve(null); }
    });
  }
  function idbMirror() {
    clearTimeout(idbTimer);
    idbTimer = setTimeout(function () { idbPut({ at: S._at || Date.now(), data: S }); }, 400);
  }

  /* ================= 云同步（GitHub 私有仓库） =================
   * 令牌只从 URL 的 ?s=<base64> 里读，绝不写进仓库。
   * 打开时：先本地 → 再拉云端，比 savedAt，谁新用谁。
   * 改数据：先写本地，2.5 秒防抖后 PUT 云端。
   */
  var SYNC = {
    on: false, owner: '', repo: '', path: 'chaici-state.json', token: '',
    sha: null, state: 'off', msg: '', lastOk: 0, timer: null, busy: false
  };

  function b64utf8(s) { return btoa(unescape(encodeURIComponent(s))); }
  function unb64utf8(s) { return decodeURIComponent(escape(atob(s))); }

  function readSyncParam() {
    var m = (location.search || '').match(/[?&]s=([^&]*)/);
    if (!m) return null;
    var raw = decodeURIComponent(m[1]).replace(/-/g, '+').replace(/_/g, '/');
    while (raw.length % 4) raw += '=';
    try { return JSON.parse(unb64utf8(raw)); } catch (e) { return null; }
  }
  function syncApi() {
    return 'https://api.github.com/repos/' + SYNC.owner + '/' + SYNC.repo +
      '/contents/' + encodeURIComponent(SYNC.path);
  }
  function syncHeaders() {
    return {
      'Authorization': 'Bearer ' + SYNC.token,
      'Accept': 'application/vnd.github+json',
      'Content-Type': 'application/json'
    };
  }
  function snapshot() {
    return { app: 'chaici-cet6', v: 3, savedAt: S._at || Date.now(), data: S };
  }
  function friendlyErr(e) {
    var m = (e && e.message) || '';
    if (/Failed to fetch|NetworkError|Load failed|network/i.test(m)) return '网络不通，等联网后会自动重试';
    if (/401/.test(m)) return '令牌无效或已过期';
    if (/403/.test(m)) return '没有权限（令牌可能缺少 repo 权限）';
    if (/404/.test(m)) return '仓库不存在或令牌无权访问';
    if (/409/.test(m)) return '版本冲突，请点「立即同步」';
    return m || '未知错误';
  }
  function pullCloud() {
    return fetch(syncApi() + '?ref=main&t=' + Date.now(), { headers: syncHeaders(), cache: 'no-store' })
      .then(function (r) {
        if (r.status === 404) return null;
        if (r.status === 401) throw new Error('令牌无效或已过期');
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json().then(function (j) {
          SYNC.sha = j.sha;
          try { return JSON.parse(unb64utf8((j.content || '').replace(/\n/g, ''))); } catch (e) { return null; }
        });
      });
  }
  function pushCloud() {
    if (!SYNC.on) return Promise.resolve();
    if (SYNC.busy) { schedulePush(); return Promise.resolve(); }
    SYNC.busy = true;
    var body = {
      message: 'chai ci sync ' + new Date().toISOString(),
      content: b64utf8(JSON.stringify(snapshot())),
      branch: 'main'
    };
    if (SYNC.sha) body.sha = SYNC.sha;
    return fetch(syncApi(), { method: 'PUT', headers: syncHeaders(), body: JSON.stringify(body) })
      .then(function (r) {
        if (r.status === 401) throw new Error('令牌无效或已过期');
        if (r.status === 409) throw new Error('版本冲突，请重新同步');
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json().then(function (j) { SYNC.sha = j.content && j.content.sha; });
      })
      .then(function () {
        SYNC.state = 'ok'; SYNC.lastOk = Date.now(); SYNC.msg = '';
      })
      .catch(function (e) {
        SYNC.state = 'err'; SYNC.msg = friendlyErr(e);
      })
      .then(function () {
        SYNC.busy = false;
        renderSyncBar();
      });
  }
  function schedulePush() {
    if (!SYNC.on) return;
    clearTimeout(SYNC.timer);
    SYNC.state = 'sync';
    renderSyncBar();
    SYNC.timer = setTimeout(function () { pushCloud(); }, 2500);
  }

  function syncText() {
    if (SYNC.state === 'ok') return '已同步' + (SYNC.lastOk ? ' · ' + ago(SYNC.lastOk) : '');
    if (SYNC.state === 'err') return '同步失败：' + (SYNC.msg || '网络不通');
    return '正在同步…';
  }
  function renderSyncBar() {
    var el = document.getElementById('syncbar');
    if (!el) return;
    el.className = 'syncbar ' + (SYNC.state === 'ok' ? 'ok' : SYNC.state === 'err' ? 'err' : 'pending');
    el.innerHTML = '<span class="sdot"></span>' + esc(syncText());
  }
  function syncBar() {
    if (!SYNC.on) return '';
    return '<div id="syncbar" class="syncbar ' +
      (SYNC.state === 'ok' ? 'ok' : SYNC.state === 'err' ? 'err' : 'pending') + '">' +
      '<span class="sdot"></span>' + esc(syncText()) + '</div>';
  }

  var quotaNoticed = false;
  function save() {
    S._at = Date.now();
    var ok = false;
    try { localStorage.setItem(KEY, JSON.stringify(S)); ok = true; }
    catch (e) {
      if (!quotaNoticed) {
        quotaNoticed = true;
        setTimeout(function () {
          alert('保存失败：浏览器存储空间可能满了。\n\n请先到「我的 → 导出文件」备份一次，再清掉一些旧记录。');
        }, 0);
      }
    }
    idbMirror();
    schedulePush();
    return ok;
  }
  S = load();
  rebuildWords();

  /* 请求持久化存储，减少被浏览器回收的概率 */
  try {
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
  } catch (e) { }

  /* 打开 IndexedDB，必要时用镜像恢复 */
  openDB().then(function (db) {
    idb = db;
    if (!idb) return;
    idbGet().then(function (rec) {
      if (!rec || !rec.data) { idbPut({ at: S._at || Date.now(), data: S }); return; }
      var localAt = S._at || 0;
      if (corrupted || rec.at > localAt + 1000) {
        S = normalizeState(rec.data);
        rebuildWords();
        save();
        render();
        setTimeout(function () { toast('已从本地备份恢复上一次的学习记录'); }, 300);
      } else {
        idbPut({ at: S._at || Date.now(), data: S });
      }
    });
  });

  /* 切后台 / 关闭页面时再存一次 */
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') save();
  });
  window.addEventListener('pagehide', function () {
    save();
    idbPut({ at: S._at || Date.now(), data: S });
  });

  var ui = {
    tab: 'home',
    bookFilter: { topic: '全部', status: '全部', q: '' },
    bookLimit: 200,
    session: null,
    sheetWord: null
  };

  function dayLog(k) {
    if (!S.days[k]) S.days[k] = { nw: 0, rv: 0, ok: 0, bad: 0, ms: 0 };
    return S.days[k];
  }

  /* 0 未学 · 1 学习中 · 2 已掌握 · 3 熟词（不再考） */
  function stOf(key) {
    var c = S.cards[key];
    if (!c || c.st === 0) return 0;
    if (c.st === 3) return 3;
    if (c.st === 2 && c.ivl >= 21) return 2;
    return 1;
  }
  function isKnown(key) { var c = S.cards[key]; return !!c && c.st === 3; }
  function counts() {
    var c = { due: 0, fresh: 0, learn: 0, mastered: 0, known: 0, total: WORDS.length, now: Date.now() };
    WORDS.forEach(function (o) {
      var k = o.w.toLowerCase(), st = stOf(k), card = S.cards[k];
      if (st === 0) c.fresh++;
      else if (st === 3) c.known++;
      else {
        if (st === 2) c.mastered++; else c.learn++;
        if (card && (card.st === 1 || card.st === 2) && card.due <= c.now) c.due++;
      }
    });
    return c;
  }
  function topicStats() {
    var m = {};
    WORDS.forEach(function (o) {
      if (!m[o.topic]) m[o.topic] = { total: 0, done: 0 };
      m[o.topic].total++;
      var st = stOf(o.w.toLowerCase());
      if (st >= 1) m[o.topic].done++;
    });
    return m;
  }

  /* 距离考试还有几天（没设置就是 null） */
  function daysToExam() {
    if (!S.settings.examDate) return null;
    var t = Date.parse(S.settings.examDate + 'T00:00:00');
    if (isNaN(t)) return null;
    return Math.ceil((t - Date.now()) / DAY);
  }
  /* 每天实际要学几个新词：开了自动配额就按剩余天数算 */
  function newPerDay() {
    var base = S.settings.newPerDay || 15;
    var d = daysToExam();
    if (!S.settings.autoQuota || d == null || d <= 0) return base;
    var c = counts();
    var need = c.fresh + c.learn;
    if (need <= 0) return 0;
    return Math.max(1, Math.min(80, Math.ceil(need / d)));
  }

  /* ---------------- 间隔重复 ---------------- */
  function applyGrade(key, g) {
    var now = Date.now();
    var c = S.cards[key];
    var isNew = !c || c.st === 0;
    if (!c) c = { st: 0, ivl: 0, ease: 2.5, due: now, reps: 0, lapses: 0 };
    c.reps = (c.reps || 0) + 1;

    if (isNew) {
      if (g === 0) { c.st = 1; c.ivl = 10 / 1440; }
      else if (g === 1) { c.st = 1; c.ivl = 1; }
      else if (g === 2) { c.st = 2; c.ivl = 1; }
      else { c.st = 2; c.ivl = 3; }
      c.ease = 2.5;
    } else {
      var e = c.ease || 2.5;
      if (g === 0) { c.lapses = (c.lapses || 0) + 1; c.st = 1; c.ivl = 10 / 1440; c.ease = Math.max(1.3, e - 0.2); }
      else if (g === 1) { c.st = 1; c.ivl = Math.max(1, (c.ivl || 1) * 1.2); c.ease = Math.max(1.3, e - 0.15); }
      else if (g === 2) { c.st = 2; c.ivl = Math.min(180, Math.max(1, (c.ivl || 1) * e)); c.ease = Math.min(2.8, e + 0.02); }
      else { c.st = 2; c.ivl = Math.min(180, Math.max(1, (c.ivl || 1) * e * 1.3)); c.ease = Math.min(2.8, e + 0.1); }
    }
    var fuzz = 1 + (Math.random() * 0.1 - 0.05);
    c.due = now + Math.max(60, Math.round(c.ivl * DAY * fuzz));
    c.last = now;
    S.cards[key] = c;
    save();
  }

  function markKnown(key) {
    var now = Date.now();
    var c = S.cards[key] || { reps: 0, lapses: 0, ivl: 0, ease: 2.5 };
    c.st = 3; c.due = now + 3650 * DAY; c.last = now;
    c.knownAt = now;
    S.cards[key] = c;
    var i = S.wrong.indexOf(key);
    if (i >= 0) S.wrong.splice(i, 1);
    save();
  }
  function unmarkKnown(key) {
    var c = S.cards[key];
    if (!c) return;
    c.st = 1; c.ivl = 1; c.due = Date.now();
    save();
  }
  function toggleWrong(key) {
    var i = S.wrong.indexOf(key);
    if (i >= 0) S.wrong.splice(i, 1); else S.wrong.unshift(key);
    save();
  }

  function touchStreak() {
    var t = today();
    if (S.streak.last === t) return;
    var y = dkey(Date.now() - DAY);
    S.streak.cur = S.streak.last === y ? S.streak.cur + 1 : 1;
    S.streak.last = t;
    S.streak.best = Math.max(S.streak.best || 0, S.streak.cur);
  }

  /* ---------------- 语音 ---------------- */
  var synth = window.speechSynthesis;
  var voice = null;
  var speakWarned = false;
  var UA = navigator.userAgent || '';
  var isIOS = /iPad|iPhone|iPod/.test(UA) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var inWeChat = /MicroMessenger/i.test(UA);
  var speechUnlocked = false;

  /* 手机上第一次触摸时“解锁”语音引擎（iOS 必须由用户手势触发一次） */
  function unlockSpeech() {
    if (speechUnlocked || !synth) return;
    speechUnlocked = true;
    try {
      var u = new SpeechSynthesisUtterance('a');
      u.volume = 0.01;
      u.rate = 2;
      synth.speak(u);
    } catch (e) { }
  }
  document.addEventListener('pointerdown', unlockSpeech, { once: true, passive: true });
  document.addEventListener('touchstart', unlockSpeech, { once: true, passive: true });
  function pickVoice() {
    if (!synth) return null;
    var vs = synth.getVoices() || [];
    if (!vs.length) return null;
    var en = vs.filter(function (v) { return /^en[-_]/i.test(v.lang); });
    var us = en.filter(function (v) { return /^en[-_]US/i.test(v.lang); });
    var pool = us.length ? us : (en.length ? en : vs);
    var local = pool.filter(function (v) { return v.localService; });
    return local[0] || pool[0] || null;
  }
  if (synth) {
    voice = pickVoice();
    if (synth.onvoiceschanged !== undefined) {
      synth.onvoiceschanged = function () {
        voice = pickVoice();
        if (ui && ui.tab === 'me') render();
      };
    }
  }
  function voiceCount() { return synth ? (synth.getVoices() || []).length : 0; }

  /* 没有内置语音时，用有道的公开音频接口兜底（只需网络） */
  var audioEl = null, lastAudioUrl = '';
  function speakOnline(text) {
    var t = String(text || '').trim();
    if (!t) return false;
    if (t.length > 220) t = t.slice(0, 220);
    var url = 'https://dict.youdao.com/dictvoice?type=2&audio=' + encodeURIComponent(t);
    try {
      if (!audioEl) {
        audioEl = new Audio();
        audioEl.preload = 'auto';
      }
      lastAudioUrl = url;
      audioEl.src = url;
      var p = audioEl.play();
      if (p && p.catch) p.catch(function () { });
      return true;
    } catch (e) {
      return false;
    }
  }
  function currentVoice() {
    if (!synth) return null;
    var vs = synth.getVoices() || [];
    var want = S.settings.voiceName;
    if (want) {
      for (var i = 0; i < vs.length; i++) {
        if (vs[i].name === want && (!S.settings.voiceLang || vs[i].lang === S.settings.voiceLang)) return vs[i];
      }
    }
    return pickVoice();
  }
  function toast(msg) {
    var t = document.createElement('div');
    t.className = 'toast';
    t.textContent = msg;
    document.body.appendChild(t);
   setTimeout(function () { t.classList.add('out'); }, 3600);
   setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 4300);
 }

  /* ---------- 打卡音效（WebAudio 合成，不依赖音频文件） ---------- */
  var actx = null;
  function tone(freq, at, dur, vol) {
    if (!actx) return;
    var o = actx.createOscillator(), g = actx.createGain();
    o.type = 'sine';
    o.frequency.value = freq;
    var t0 = actx.currentTime + at;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g);
    g.connect(actx.destination);
    o.start(t0);
    o.stop(t0 + dur + 0.05);
  }
  function checkinSound() {
    try {
      if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
      if (actx.state === 'suspended') actx.resume();
      [523.25, 659.25, 783.99, 1046.50].forEach(function (f, i) { tone(f, i * 0.085, 0.32, 0.16); });
      tone(1318.51, 0.38, 0.5, 0.10);
    } catch (e) { }
  }

  /* ---------- 礼花 ---------- */
  function confetti() {
    var cv = document.createElement('canvas');
    var dpr = window.devicePixelRatio || 1;
    var W = window.innerWidth, H = window.innerHeight;
    cv.width = W * dpr;
    cv.height = H * dpr;
    cv.style.cssText = 'position:fixed;left:0;top:0;width:' + W + 'px;height:' + H +
      'px;pointer-events:none;z-index:9999';
    document.body.appendChild(cv);
    var ctx = cv.getContext('2d');
    ctx.scale(dpr, dpr);
    var colors = ['#f4a742', '#0ea5a4', '#5b6ee1', '#ef6a5b', '#fbbf24', '#7fd8d6', '#ffffff'];
    var parts = [];
    for (var i = 0; i < 130; i++) {
      parts.push({
        x: W * 0.5 + (Math.random() - 0.5) * 140,
        y: H * 0.40,
        vx: (Math.random() - 0.5) * 11,
        vy: -Math.random() * 12 - 3,
        g: 0.26 + Math.random() * 0.14,
        s: 5 + Math.random() * 6,
        c: colors[(Math.random() * colors.length) | 0],
        r: Math.random() * Math.PI,
        vr: (Math.random() - 0.5) * 0.32
      });
    }
    var last = performance.now();
    function frame(now) {
      var dt = Math.min(32, now - last) / 16;
      last = now;
      ctx.clearRect(0, 0, W, H);
      var alive = 0;
      for (var i = 0; i < parts.length; i++) {
        var p = parts[i];
        p.vy += p.g * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.r += p.vr * dt;
        if (p.y > H + 50) continue;
        alive++;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.r);
        ctx.fillStyle = p.c;
        ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2);
        ctx.restore();
      }
      if (alive > 0) requestAnimationFrame(frame);
      else if (cv.parentNode) cv.parentNode.removeChild(cv);
    }
    requestAnimationFrame(frame);
    setTimeout(function () { if (cv.parentNode) cv.parentNode.removeChild(cv); }, 4500);
  }
  function warnSpeak(msg) {
    if (speakWarned) return;
    speakWarned = true;
    if (msg) { toast(msg); return; }
    var tip;
    if (inWeChat) {
      tip = '微信内置浏览器不支持朗读。点右上角「⋯」→「在浏览器中打开」，就能听到发音了。';
    } else if (isIOS) {
      tip = 'iPhone 上先确认三件事：① 侧面的静音拨片不在静音档；② 用 Safari 打开（不是微信/QQ 内置）；③ 媒体音量没调到 0。';
    } else {
      tip = '这台设备可能没装英文语音。Android 可在「设置 → 系统 → 语言与输入 → 文字转语音」装一个英文语音包；Windows 在「设置 → 时间和语言 → 语言」里添加 English (United States)。';
    }
    toast('没有听到声音。' + tip);
  }
  function speak(text, rate) {
    if (text && typeof text === 'object') text = text.w || '';
    text = String(text || '').trim();
    if (!text) return;
    /* 华为浏览器等没有 speechSynthesis，直接走联网音频 */
    if (!synth) {
      if (!speakOnline(text)) warnSpeak('这个浏览器没有内置朗读，联网音频也加载失败了。');
      return;
    }
    var fellBack = false;
    try {
      if (synth.paused) synth.resume();
      if (synth.speaking || synth.pending) synth.cancel();
      var u = new SpeechSynthesisUtterance(text);
      u.lang = 'en-US';
      u.rate = rate || S.settings.rate || 0.92;
      u.volume = 1;
      var v = currentVoice();
      if (v) { u.voice = v; u.lang = v.lang || 'en-US'; }
      var started = false;
      u.onstart = function () { started = true; };
      u.onerror = function (ev) {
        var e = (ev && ev.error) || '';
        if (e === 'interrupted' || e === 'canceled') return;
        warnSpeak();
      };
      synth.speak(u);
      setTimeout(function () {
        if (started || synth.speaking || synth.pending) return;
        try { synth.speak(u); } catch (e) { }
      }, 160);
      setTimeout(function () {
        if (started || synth.speaking || synth.pending) return;
        if (!fellBack && speakOnline(text)) { fellBack = true; return; }
        warnSpeak();
      }, 2600);
    } catch (e) { warnSpeak(); }
  }

  /* ---------------- 题目 ---------------- */
  function distractors(w, n) {
    var pool = WORDS.filter(function (o) { return o.w !== w.w && o.topic === w.topic; });
    if (pool.length < n) pool = WORDS.filter(function (o) { return o.w !== w.w; });
    return shuffle(pool).slice(0, n);
  }
  function blankOf(w) {
    var ex = w.ex || '';
    var re = wordRe(w.w, 'i');
    var m = ex.match(re);
    if (!m) return { pre: ex, post: '', answer: w.w };
    return { pre: ex.slice(0, m.index), post: ex.slice(m.index + m[0].length), answer: m[0] };
  }
  function questionFor(w, g) {
    var hard = g >= 2, r = Math.random(), type;
    if (hard) type = r < 0.3 ? 'spell' : (r < 0.62 ? 'fill' : 'choice');
    else type = r < 0.45 ? 'choice' : 'listen';
    if (type === 'listen' && !synth) type = 'choice';
    if (type === 'fill' && !w.ex) type = 'spell';   /* 自定义词没有例句，不出填空题 */
    if (type === 'listen' && !w.w) type = 'choice';
    if (type === 'choice' || type === 'listen') {
      var opts = [{ t: w.core || w.cn, ok: true }].concat(
        distractors(w, 3).map(function (o) { return { t: o.core || o.cn, ok: false }; })
      );
      return { type: type, opts: shuffle(opts) };
    }
    if (type === 'fill') {
      var b = blankOf(w);
      return { type: type, pre: b.pre, post: b.post, answer: b.answer, base: w.w };
    }
    return { type: type, answer: w.w };
  }
  function highlight(w) {
    var re = wordRe(w.w, 'gi');
    var out = w.ex || '';
    var res = [], last = 0, m;
    re.lastIndex = 0;
    while ((m = re.exec(out)) !== null) {
      res.push(esc(out.slice(last, m.index)));
      res.push('<span class="hl">' + esc(m[0]) + '</span>');
      last = m.index + m[0].length;
      if (m[0].length === 0) re.lastIndex++;
    }
    res.push(esc(out.slice(last)));
    return res.join('');
  }

  /* 音标：把 ' 和 , 统一成 IPA 的 ˈ / ˌ，并加粗重读音节 */
  function phonHtml(w) {
    var p = String(w.ph || '');
    p = p.replace(/\u02c8/g, "'").replace(/\u02cc/g, ',');
    p = p.replace(/'/g, 'ˈ').replace(/,/g, 'ˌ');
    p = esc(p);
    p = p.replace(/ˈ([^ˈˌ\s<]+)/g, '<b>ˈ$1</b>');
    return '/' + p + '/';
  }

  /* ---------------- 组一局 ---------------- */
  function pickRound(n) {
    var now = Date.now();
    var due = WORDS.filter(function (o) {
      var c = S.cards[o.w.toLowerCase()];
      return c && (c.st === 1 || c.st === 2) && c.due <= now;
    }).sort(function (a, b) {
      return S.cards[a.w.toLowerCase()].due - S.cards[b.w.toLowerCase()].due;
    });
    var log = dayLog(today());
    var left = Math.max(0, newPerDay() - log.nw);
    /* 按词书顺序推进：这样每 15 个词正好对应一篇故事 */
    var fresh = WORDS.filter(function (o) {
      var c = S.cards[o.w.toLowerCase()];
      return !c || c.st === 0;
    }).slice(0, left);
    var out = [], nDue = Math.min(due.length, Math.max(1, Math.ceil(n * 0.6))), i;
    for (i = 0; i < nDue && out.length < n; i++) out.push(due[i]);
    for (i = 0; i < fresh.length && out.length < n; i++) out.push(fresh[i]);
    for (i = nDue; i < due.length && out.length < n; i++) out.push(due[i]);
    return out.map(function (o) { return o.w.toLowerCase(); });
  }

  function startSession(mode, list) {
    var keys = [], n = S.settings.perRound || 5;
    if (mode === 'wrong') keys = shuffle(list || S.wrong).slice(0, n);
    else if (mode === 'list') keys = list.slice();
    else if (mode === 'due') {
      keys = WORDS.filter(function (o) {
        var c = S.cards[o.w.toLowerCase()];
        return c && (c.st === 1 || c.st === 2) && c.due <= Date.now();
      }).slice(0, n).map(function (o) { return o.w.toLowerCase(); });
    } else if (mode === 'one') keys = list.slice(0, 1);
    else if (mode === 'known') keys = list.slice(0, n);
    else {
      keys = pickRound(n);
      var c = counts();
      if (!keys.length) {
        keys = shuffle(WORDS.filter(function (o) {
          var cc = S.cards[o.w.toLowerCase()];
          return cc && (cc.st === 1 || cc.st === 2);
        })).slice(0, n).map(function (o) { return o.w.toLowerCase(); });
      }
      if (!keys.length) { alert('词库里还没有可学的词'); return; }
    }
    if (!keys.length) { alert('这里还没有词'); return; }

    ui.session = {
      queue: keys.slice(), i: 0, target: keys.length, passed: 0,
      phase: 'recall', revealed: false, g: null, q: null,
      attempts: {}, counted: {}, results: [], t0: Date.now(), mode: mode || 'mix'
    };
    renderSession();
  }

  function sWord() { var s = ui.session; return MAP.get(s.queue[s.i]); }

  function logOnce(key, isNew) {
    var s = ui.session;
    if (s.counted[key]) return;
    s.counted[key] = 1;
    var log = dayLog(today());
    if (isNew) log.nw++; else log.rv++;
  }

  function passWord(key, g) {
    var s = ui.session;
    var fails = s.attempts[key] || 0;
    applyGrade(key, fails > 0 ? 1 : g);
    dayLog(today()).ok++;
    touchStreak();
    s.passed++;
    s.results.push({ w: key, ok: true, tries: fails + 1 });
    save();
  }

  function failWord(key) {
    dayLog(today()).bad++;
    var c = S.cards[key];
    if (!c) {
      c = S.cards[key] = { st: 0, ivl: 0, ease: 2.5, due: Date.now(), reps: 0, lapses: 0, last: 0, wrongHits: 0 };
    }
    c.wrongHits = (c.wrongHits || 0) + 1;
    var th = S.settings.autoWrong || 0;
    if (th > 0 && c.wrongHits >= th && S.wrong.indexOf(key) < 0) {
      S.wrong.unshift(key);
      if (S.wrong.length > 120) S.wrong.length = 120;
      toast('这个词错了 ' + c.wrongHits + ' 次，已自动收进错词本');
    }
    save();
  }

  /* 把这个词挪到队列后面，过两三个词再考一次 */
  function requeue(key) {
    var s = ui.session;
    s.attempts[key] = (s.attempts[key] || 0) + 1;
    failWord(key);
    var at = Math.min(s.queue.length, s.i + 3);
    if (at === s.i + 1) at = Math.min(s.queue.length, s.i + 2);
    s.queue.splice(at, 0, key);
  }

  function advance() {
    var s = ui.session;
    s.i++;
    s.g = null; s.q = null; s.revealed = false; s.lastOk = null;
    if (s.passed >= s.target) {
      s.phase = 'summary';
      var spent = Date.now() - s.t0;
      var log = dayLog(today());
      log.ms += spent;
      S.sessions.unshift({ t: Date.now(), n: s.target, ok: s.passed, ms: spent, mode: s.mode || 'mix' });
      if (S.sessions.length > 100) S.sessions.length = 100;
      save();
    } else if (s.i >= s.queue.length) {
      s.phase = 'summary';
    } else {
      s.phase = 'recall';
    }
    renderSession();
  }

  /* ---------------- 渲染：通用 ---------------- */
  function senseHtml(w, withPos) {
    var sed = w.sed && w.sed.length ? w.sed : [w.cn];
    var rest = sed.slice(1);
    return '<div class="sense">' +
      (withPos && w.pos ? '<span class="pill">' + esc(w.pos) + '</span> ' : '') +
      '<b>' + esc(sed[0]) + '</b>' +
      (rest.length ? '<div class="rest">' + rest.map(esc).join('；') + '</div>' : '') + '</div>';
  }
  function trToggle() {
    return '<button class="tog" data-act="togCn">显示译文</button>';
  }
  function excnBlock(w) {
    return '<div class="excn" hidden>' + esc(w.exCn) + '</div>';
  }
  function ring(p, num, cap) {
    var r = 44, c = 2 * Math.PI * r, off = c * (1 - clamp(p, 0, 1));
    return '<div class="ring"><svg width="104" height="104" viewBox="0 0 104 104">' +
      '<circle cx="52" cy="52" r="' + r + '" fill="none" style="stroke:var(--line)" stroke-width="9"/>' +
      '<circle cx="52" cy="52" r="' + r + '" fill="none" style="stroke:var(--teal)" stroke-width="9" stroke-linecap="round" ' +
      'stroke-dasharray="' + c.toFixed(1) + '" stroke-dashoffset="' + off.toFixed(1) + '"/></svg>' +
      '<div class="num"><b>' + num + '</b><span>' + cap + '</span></div></div>';
  }
  function segBar(c) {
    var p1 = pct(c.fresh, c.total), p2 = pct(c.learn, c.total), p3 = pct(c.mastered, c.total), p4 = pct(c.known, c.total);
    return '<div class="seg">' +
      '<i class="k1" style="width:' + p1 + '%"></i>' +
      '<i class="k2" style="width:' + p2 + '%"></i>' +
      '<i class="k3" style="width:' + p3 + '%"></i>' +
      '<i class="k4" style="width:' + p4 + '%"></i></div>' +
      '<div class="legend"><span><i class="k1" style="background:#cfdfe2"></i>未学 ' + c.fresh + '</span>' +
      '<span><i style="background:var(--yellow)"></i>学习中 ' + c.learn + '</span>' +
      '<span><i style="background:var(--teal)"></i>已掌握 ' + c.mastered + '</span>' +
      '<span><i style="background:var(--green)"></i>熟词 ' + c.known + '</span></div>';
  }
  function chart7() {
    var bars = [];
    for (var i = 6; i >= 0; i--) {
      var k = dkey(Date.now() - i * DAY), l = S.days[k] || { nw: 0, rv: 0 };
      bars.push({ k: k, v: (l.nw || 0) + (l.rv || 0) });
    }
    var sum = bars.reduce(function (a, b) { return a + b.v; }, 0);
    if (!sum) return '<div class="card mut small" style="text-align:center;padding:24px 10px">还没有记录 · 完成一局就会出现</div>';
    var max = Math.max.apply(null, bars.map(function (b) { return b.v; }).concat([1]));
    var w = 100 / bars.length;
    var svg = '<svg viewBox="0 0 100 44" preserveAspectRatio="none" style="width:100%;height:88px">';
    bars.forEach(function (b, i) {
      var h = (b.v / max) * 36, x = i * w + w * 0.27;
      svg += '<rect x="' + x.toFixed(2) + '" y="' + (38 - h).toFixed(2) + '" width="' + (w * 0.46).toFixed(2) +
        '" height="' + h.toFixed(2) + '" rx="1.4" fill="' + (i === bars.length - 1 ? '#0ea5a4' : '#bfe6e4') + '"/>';
    });
    svg += '</svg>';
    var labels = '<div class="between mut small" style="font-size:10.5px">';
    bars.forEach(function (b) { labels += '<span>' + b.k.slice(5).replace('-', '/') + '</span>'; });
    labels += '</div>';
    return '<div class="card">' + svg + labels + '</div>';
  }

  /* ---------------- 渲染：首页 ---------------- */
  function viewHome() {
    var c = counts(), log = dayLog(today());
    var done = log.nw + log.rv, goal = S.settings.dailyGoal || 40;
    var newLeft = Math.max(0, newPerDay() - log.nw);
    var avail = c.due + newLeft;
    var daysLeft = c.fresh > 0 ? Math.ceil(c.fresh / Math.max(1, newPerDay())) : 0;
    var d = new Date();
    var dateStr = (d.getMonth() + 1) + '月' + d.getDate() + '日 · 周' + '日一二三四五六'[d.getDay()];

    var h = '<div class="hero"><div class="between"><h1 class="h1">今天</h1>' +
      '<span class="mut small">' + dateStr + '</span></div></div>';
    h += syncBar();

    /* 一条记录都没有：很可能是浏览器清过数据，直接给恢复入口 */
    if (!Object.keys(S.cards).length) {
      h += '<div class="card" style="border:1.5px solid var(--yellow);background:#fffdf6">' +
        '<div class="h2" style="margin:0 0 6px">还没有学习记录</div>' +
        '<div class="mut small" style="line-height:1.6">如果你之前背过，多半是浏览器把本站数据清掉了。' +
        '用之前存到手机的备份文件恢复一下，进度就能找回来。</div>' +
        '<div class="actrow">' +
        '<button class="act on" data-act="restoreFromFile">从备份恢复</button>' +
        '<button class="act" data-act="start">从头开始</button></div></div>';
    }

    h += '<div class="card"><div class="ringwrap">' + ring(done / goal, done, '/ ' + goal + ' 词次') +
      '<div><div style="font-size:15px;font-weight:650;margin-bottom:6px">' +
      (avail === 0 ? '今天能背的都背完了' : done >= goal ? '今天的目标完成了' : '还差 ' + (goal - done) + ' 词次') + '</div>' +
      '<div class="mut small">' + (daysLeft > 0 ? '每天 ' + newPerDay() + ' 个新词 · 还需 ' + daysLeft + ' 天' : '词书已全部学过一遍') + '</div></div></div>' +
      '<div class="stats">' +
      '<div class="stat"><b>' + c.due + '</b><span>待复习</span></div>' +
      '<div class="stat"><b>' + newLeft + '</b><span>待学新词</span></div>' +
      '<div class="stat"><b>' + c.mastered + '</b><span>已掌握</span></div>' +
      '</div><div class="streakbar"><span class="fire">🔥</span>连续 ' + S.streak.cur + ' 天' +
      '<span class="mut small">· 最长 ' + (S.streak.best || 0) + ' 天</span></div></div>';

    h += '<div style="margin:16px 0"><button class="btn wide" data-act="start">' +
      (avail === 0 ? '加练一局 · ' : '开始一局 · ') + (S.settings.perRound || 5) + ' 词</button>' +
      '<div class="mut small" style="text-align:center;margin-top:9px">' +
      (avail > 0 ? '先复习到期词，再学新词 · 约 2 分钟' : '新词配额和到期复习都清完了 · 加练随机抽已学过的词') + '</div></div>';

    /* 今日打卡 */
    var quota = newPerDay();
    var checked = !!S.checkins[today()];
    var met = quota > 0 && log.nw >= quota;
    if (met && !checked) {
      h += '<div class="card checkin-card">' +
        '<div class="checkin-emoji">🎉</div>' +
        '<div class="h2" style="margin:6px 0 4px">今天 ' + quota + ' 个新词学完了</div>' +
        '<div class="mut small">打个卡，把这一天记下来</div>' +
        '<button class="btn wide" style="margin-top:12px" data-act="checkin">打卡</button></div>';
    } else if (checked) {
      h += '<div class="card checkin-done"><span>✅</span> 今天已打卡 · 连续 ' + S.streak.cur + ' 天</div>';
    }

    h += '<div class="quick">' +
      '<button class="qcard" data-act="tab" data-t="bag"><b>' + S.wrong.length + '</b><span>错词本</span></button>' +
      '<button class="qcard" data-act="tab" data-t="bag"><b>' + c.known + '</b><span>熟词本</span></button>' +
      '</div>';

    // 今天背过的词，哪篇故事里有
    var tk = today(), todayWords = {};
    Object.keys(S.cards).forEach(function (k) {
      var cc = S.cards[k];
      if (cc && cc.last && dkey(cc.last) === tk) todayWords[k] = 1;
    });
    var pickStory = -1, pickHit = 0;
    STORIES.forEach(function (s, i) {
      var hit = s.words.filter(function (w) { return todayWords[w.toLowerCase()]; }).length;
      if (hit > pickHit) { pickHit = hit; pickStory = i; }
    });
    if (pickStory >= 0 && pickHit >= 3) {
      h += '<div class="story" style="margin-top:14px;border:1.5px solid var(--teal);background:linear-gradient(180deg,#f2fbfa,#fff)">' +
        '<div class="mut small" style="color:var(--teal-d);font-weight:600">今天背的 ' + pickHit + ' 个词，都在这篇里</div>' +
        '<h3 style="margin:6px 0 2px">' + esc(STORIES[pickStory].title) + '</h3>' +
        '<p class="en" style="margin-top:6px">' + enrich(STORIES[pickStory].en.split('\n')[0], STORIES[pickStory].words) + '…</p>' +
        '<button class="btn sm" style="margin-top:10px" data-act="story" data-i="' + pickStory + '">读一读 →</button></div>';
    }

    h += '<div class="sect"><h2>词书进度</h2><span class="sub">' + c.total + ' 词</span></div>' +
      '<div class="card">' + segBar(c) + '</div>';

    h += '<div class="sect"><h2>各话题进度</h2><span class="sub">学过 / 总数</span></div><div class="card"><div class="bars">';
    var ts = topicStats();
    Object.keys(ts).forEach(function (t) {
      var o = ts[t], p = pct(o.done, o.total);
      h += '<div class="barrow"><span class="t">' + esc(t) + '</span>' +
        '<span class="track"><i class="fill" style="width:' + p + '%"></i></span>' +
        '<span class="n">' + p + '%</span></div>';
    });
    h += '</div></div>';

    h += '<div class="sect"><h2>最近 7 天</h2><span class="sub">每日词次</span></div>' + chart7();
    return h;
  }

  /* ---------------- 渲染：词书 ---------------- */
  function viewBook() {
    var f = ui.bookFilter, c = counts();
    var h = '<div class="between"><h1 class="h1">词书</h1><span class="mut small">' + WORDS.length + ' 词</span></div>' +
      '<div class="card" style="margin-top:12px">' + segBar(c) + '</div>' +
      '<div class="search" style="margin-top:12px"><span class="mut">⌕</span>' +
      '<input id="q" placeholder="搜单词或中文释义" value="' + esc(f.q) + '"></div>';

    h += '<div class="chips">';
    TOPICS.forEach(function (t) {
      h += '<button class="chip' + (f.topic === t ? ' on' : '') + '" data-act="topic" data-t="' + esc(t) + '">' + esc(t) + '</button>';
    });
    h += '</div><div class="chips" style="padding-top:2px">';
    ['全部', '未学', '学习中', '已掌握', '熟词'].forEach(function (s) {
      h += '<button class="chip' + (f.status === s ? ' on' : '') + '" data-act="status" data-s="' + s + '">' + s + '</button>';
    });
    h += '</div>';

    var q = (f.q || '').trim().toLowerCase();
    var list = WORDS.filter(function (w) {
      if (f.topic !== '全部' && w.topic !== f.topic) return false;
      var st = stOf(w.w.toLowerCase());
      var name = ['未学', '学习中', '已掌握', '熟词'][st];
      if (f.status !== '全部' && name !== f.status) return false;
      if (q && w.w.toLowerCase().indexOf(q) < 0 && (w.cn || '').toLowerCase().indexOf(q) < 0) return false;
      return true;
    });

    var shown = list.slice(0, ui.bookLimit);
    h += '<div class="mut small" style="margin:10px 2px 0">' + list.length + ' 个结果' +
      (list.length > shown.length ? '（先显示前 ' + shown.length + ' 个）' : '') + '</div>';
    if (!list.length) return h + '<div class="empty">没有符合条件的词</div>';

    h += '<div class="list">';
    shown.forEach(function (w) {
      var st = stOf(w.w.toLowerCase());
      var cls = st === 3 ? 'known' : st === 2 ? 'known' : st === 1 ? 'learning' : '';
      var badge = st === 3 ? '<span class="badge known">熟词</span>' : st === 2 ? '<span class="badge known">掌握</span>'
        : st === 1 ? '<span class="badge learn">学习中</span>' : '';
      h += '<button class="wrow" data-act="detail" data-w="' + esc(w.w.toLowerCase()) + '">' +
        '<span class="dot ' + cls + '"></span><span class="spacer">' +
        '<span class="w">' + esc(w.w) + '</span> ' + badge +
        '<div class="cn">' + esc(w.core || w.cn) + '</div></span>' +
        '<span class="mut">›</span></button>';
    });
    h += '</div>';
    if (list.length > shown.length) {
      h += '<button class="btn ghost wide" style="margin-top:12px" data-act="moreBook">再加载 200 个</button>';
    }
    return h;
  }

  /* ---------------- 渲染：本子 ---------------- */
  function viewBag() {
    var c = counts();
    var due = WORDS.filter(function (o) {
      var card = S.cards[o.w.toLowerCase()];
      return card && (card.st === 1 || card.st === 2) && card.due <= Date.now();
    });
    var known = WORDS.filter(function (o) { return isKnown(o.w.toLowerCase()); });
    var wrong = S.wrong.map(function (k) { return MAP.get(k); }).filter(Boolean);

    var h = '<div class="between"><h1 class="h1">本子</h1><span class="mut small">三个抽屉</span></div>';

    h += '<div class="sect"><h2>待复习</h2><span class="sub">' + due.length + ' 个到期</span></div>';
    if (!due.length) h += '<div class="card mut small">现在没有到期的词。到期的会出现在这里。</div>';
    else {
      h += '<div style="margin-bottom:10px"><button class="btn sm" data-act="reviewDue">复习这 ' + Math.min(due.length, 5) + ' 个</button></div>';
      h += '<div class="list">';
      due.slice(0, 8).forEach(function (o) {
        h += '<button class="wrow" data-act="detail" data-w="' + esc(o.w.toLowerCase()) + '">' +
          '<span class="dot learning"></span><span class="spacer">' +
          '<span class="w">' + esc(o.w) + '</span><div class="cn">' + esc(o.core || o.cn) + '</div></span></button>';
      });
      h += '</div>';
    }

    h += '<div class="sect"><h2>错词本</h2><span class="sub">' + wrong.length + ' 个 · 手动收进来的</span></div>';
    if (!wrong.length) {
      h += '<div class="card mut small">还没有。学到某个词觉得不踏实，点一下卡片上的「收进错词本」就会出现在这里，可以单独刷。</div>';
    } else {
      h += '<div style="margin-bottom:10px"><button class="btn sm" data-act="drillWrong">刷一遍错词</button></div><div class="list">';
      wrong.forEach(function (w) {
        var k = w.w.toLowerCase();
        h += '<div class="wrow"><span class="dot" style="background:#ef6a5b"></span><span class="spacer">' +
          '<span class="w">' + esc(w.w) + '</span><div class="cn">' + esc(w.core || w.cn) + '</div></span>' +
          '<button class="act" data-act="toggleWrong" data-w="' + esc(k) + '">移出</button></div>';
      });
      h += '</div>';
    }

    h += '<div class="sect"><h2>熟词本</h2><span class="sub">' + known.length + ' 个 · 不再考你</span></div>';
    if (!known.length) {
      h += '<div class="card mut small">还没有。遇到早就会的词，在卡片上点「我熟」就会进这里，以后不再出现。</div>';
    } else {
      h += '<div class="list">';
      known.forEach(function (w) {
        var k = w.w.toLowerCase();
        h += '<div class="wrow"><span class="dot known"></span><span class="spacer">' +
          '<span class="w">' + esc(w.w) + '</span><div class="cn">' + esc(w.core || w.cn) + '</div></span>' +
          '<button class="act" data-act="unmarkKnown" data-w="' + esc(k) + '">恢复</button></div>';
      });
      h += '</div>';
    }

    var favs = (S.fav || []).map(function (k) { return MAP.get(k); }).filter(Boolean);
    h += '<div class="sect"><h2>例句收藏</h2><span class="sub">' + favs.length + ' 条</span></div>';
    if (!favs.length) {
      h += '<div class="card mut small">还没有。在单词详情页点「☆ 收藏例句」，好句子就会攒在这里。</div>';
    } else {
      h += '<div class="list">';
      favs.forEach(function (w) {
        var k = w.w.toLowerCase();
        h += '<div class="wrow"><span class="dot" style="background:var(--yellow)"></span><span class="spacer">' +
          '<span class="w">' + esc(w.w) + '</span><div class="cn">' + esc(w.ex || w.core || w.cn) + '</div></span>' +
          '<button class="act" data-act="toggleFav" data-w="' + esc(k) + '">取消</button></div>';
      });
      h += '</div>';
    }
    return h;
  }

  /* ---------------- 渲染：故事 ---------------- */
  function wordGroups(size) {
    size = size || 15;
    var out = [];
    for (var i = 0; i < WORDS.length; i += size) out.push(WORDS.slice(i, i + size));
    return out;
  }
  function openSeriesList() {
    var gs = wordGroups(15);
    var limit = ui.seriesLimit || 30;
    var h = '<div class="detail"><div class="big" style="font-size:19px">例句串读</div>' +
      '<div class="mut small" style="margin-top:6px">按词书顺序每 15 个词一组，' +
      '把这一组的 15 条例句连起来读一遍，就是一次完整的复查。</div>' +
      '<div class="block"><div class="k">选一组</div>';
    gs.slice(0, limit).forEach(function (g, i) {
      var done = g.filter(function (w) { return stOf(w.w.toLowerCase()) >= 1; }).length;
      var a = i * 15 + 1, b = a + g.length - 1;
      h += '<button class="wrow" data-act="openSeries" data-i="' + i + '" style="border-bottom:1px solid var(--line)">' +
        '<span class="spacer"><span class="w">第 ' + (i + 1) + ' 组</span> ' +
        '<span class="mut small">词书 ' + a + '–' + b + '</span>' +
        '<div class="cn">已学 ' + done + '/' + g.length + '</div></span><span class="mut">›</span></button>';
    });
    h += '</div>';
    if (gs.length > limit) {
      h += '<div class="block"><button class="btn ghost wide" data-act="moreSeries">再加载 30 组</button></div>';
    }
    h += '<div class="block"><button class="act" data-act="closeSheet">关闭</button></div></div>';
    openSheet(h);
  }
  function openSeries(gi) {
    var g = wordGroups(15)[gi];
    if (!g) return;
    var a = gi * 15 + 1, b = a + g.length - 1;
    var h = '<div class="detail"><div class="big" style="font-size:19px">第 ' + (gi + 1) + ' 组</div>' +
      '<div class="mut small" style="margin-top:4px">词书 ' + a + '–' + b + ' · ' + g.length + ' 个词</div>' +
      '<div class="block">';
    g.forEach(function (w) {
      h += '<div style="margin:0 0 16px">' +
        '<button class="chip" data-act="detail" data-w="' + esc(w.w.toLowerCase()) + '">' + esc(w.w) + '</button> ' +
        (w.ph ? '<span class="mut small">' + phonHtml(w) + '</span>' : '') +
        '<div class="quote" style="font-size:14px;margin-top:6px">' + highlight(w) +
        '<div class="excn">' + esc(w.exCn) + '</div></div>' +
        '<div class="mut small" style="margin-top:4px">' + esc(w.core || '') + '</div>' +
        '</div>';
    });
    h += '</div><div class="block"><div class="actrow">' +
      '<button class="act on" data-act="drillSeries" data-i="' + gi + '">刷这 ' + g.length + ' 个词</button>' +
      '<button class="act" data-act="openSeriesList">换一组</button>' +
      '<button class="act" data-act="closeSheet">关闭</button></div></div></div>';
    openSheet(h);
  }
  function enrich(text, words) {
    var out = esc(text);
    words.forEach(function (w) {
      var re = wordRe(w, 'gi');
      out = out.replace(re, '<span class="hl">$&</span>');
    });
    return out;
  }
  function viewStory() {
    var cover = {};
    STORIES.forEach(function (s) { s.words.forEach(function (w) { cover[w.toLowerCase()] = 1; }); });
    var covN = Object.keys(cover).length;
    var h = '<div class="between"><h1 class="h1">故事</h1><span class="mut small">' + STORIES.length + ' 篇</span></div>' +
      '<p class="mut small" style="margin:6px 0 12px">下面是 ' + STORIES.length + ' 篇精读故事（覆盖前 ' + covN + ' 词）。' +
      '其余的词用「例句串读」，同样每 15 个词一组，一路读到 2345。</p>' +
      '<div class="card" style="margin-bottom:14px;border:1.5px solid var(--teal);background:linear-gradient(180deg,#f2fbfa,#fff)">' +
      '<div class="mut small" style="color:var(--teal-d);font-weight:600">全部 ' + WORDS.length + ' 词 · 每 15 个一组</div>' +
      '<div class="h2" style="margin:6px 0 4px">例句串读</div>' +
      '<div class="mut small">把一组 15 个词的例句连起来读，读完直接刷这 15 个词。</div>' +
      '<button class="btn sm" style="margin-top:10px" data-act="openSeriesList">开始串读 →</button></div>';
    if (!STORIES.length) return h + '<div class="empty">故事还在写</div>';

    // 推荐：优先「已学得最多但还没读完」的那篇
    var best = -1, bestScore = -1;
    STORIES.forEach(function (s, i) {
      if (S.read[i]) return;
      var score = s.words.filter(function (w) { return stOf(w.toLowerCase()) >= 1; }).length;
      if (score > bestScore) { bestScore = score; best = i; }
    });
    if (best >= 0 && bestScore > 0) {
      var bs = STORIES[best];
      h += '<div class="story" style="border:1.5px solid var(--teal);background:linear-gradient(180deg,#f2fbfa,#fff)">' +
        '<div class="mut small" style="color:var(--teal-d);font-weight:600">接着读这篇 · 已学 ' + bestScore + '/15</div>' +
        '<h3 style="margin:6px 0 2px">' + esc(bs.title) + '</h3>' +
        '<p class="en" style="margin-top:6px">' + enrich(bs.en.split('\n')[0], bs.words) + '…</p>' +
        '<button class="btn sm" style="margin-top:12px" data-act="story" data-i="' + best + '">读这篇 →</button></div>';
    }

    STORIES.forEach(function (s, i) {
      var learned = s.words.filter(function (w) { return stOf(w.toLowerCase()) >= 1; }).length;
      h += '<div class="story"><div class="between" style="align-items:flex-start">' +
        '<div><h3 style="margin:0">' + esc(s.title) + '</h3>' +
        '<div class="mut small" style="margin-top:3px">#' + pad(i + 1) + ' · ' + esc(s.topic) +
        ' · ' + s.words.length + ' 个词</div></div>' +
        (S.read[i] ? '<span class="badge known">读过</span>' : '<span class="badge">' + learned + '/15</span>') +
        '</div>' +
        '<div class="seg" style="height:5px;margin-top:10px"><i class="k3" style="width:' + pct(learned, 15) + '%"></i></div>' +
        '<p class="en" style="margin-top:10px">' + enrich(s.en.split('\n')[0], s.words) + '…</p>' +
        '<button class="btn ghost sm" style="margin-top:12px" data-act="story" data-i="' + i + '">读全文 →</button></div>';
    });
    return h;
  }
  function openStory(i) {
    var s = STORIES[i];
    S.read[i] = 1;
    save();
    var body = '<div class="detail"><div class="big" style="font-size:20px">' + esc(s.title) + '</div>' +
      '<div class="mut small" style="margin-top:4px">#' + pad(i + 1) + ' · ' + esc(s.topic) + ' · ' + s.words.length + ' 个词</div>' +
      '<div class="block"><div class="k">原文</div><div class="v quote" style="font-family:Georgia,serif;line-height:1.8">' +
      s.en.split('\n').map(function (p) { return '<p style="margin:0 0 10px">' + enrich(p, s.words) + '</p>'; }).join('') +
      '</div></div>' +
      '<div class="block"><div class="k">译文</div><div class="v" style="line-height:1.8">' +
      s.cn.split('\n').map(function (p) { return '<p style="margin:0 0 8px">' + esc(p) + '</p>'; }).join('') +
      '</div></div>' +
      '<div class="block"><div class="k">目标词</div><div class="v">' +
      s.words.map(function (w) {
        return '<button class="chip" data-act="detail" data-w="' + esc(w.toLowerCase()) + '" style="margin:0 6px 6px 0">' + esc(w) + '</button>';
      }).join('') + '</div></div>' +
      '<div class="block"><div class="actrow">' +
      '<button class="act on" data-act="drillStory" data-i="' + i + '">拿这 15 个词刷一局</button>' +
      '<button class="act" data-act="closeSheet">关闭</button></div></div></div>';
    openSheet(body);
  }

  /* ---------------- 渲染：我的 ---------------- */
  function setRow(lab, desc, ctrl) {
    return '<div class="setrow"><div><div class="lab">' + lab + '</div><div class="desc">' + desc + '</div></div>' + ctrl + '</div>';
  }
  function stepper(key, val, lo, hi, step) {
    return '<div class="stepper"><button data-act="dec" data-k="' + key + '">−</button><b>' + val + '</b>' +
      '<button data-act="inc" data-k="' + key + '">+</button></div>';
  }
  function toggleSwitch(key, on) {
    return '<button class="switch' + (on ? ' on' : '') + '" data-act="tog" data-k="' + key + '" aria-label="切换"></button>';
  }

  function voiceSelect() {
    var vs = synth ? (synth.getVoices() || []) : [];
    var en = [], other = [];
    vs.forEach(function (v) { (/^en/i.test(v.lang) ? en : other).push(v); });
    en.sort(function (a, b) {
      return (a.lang || '').localeCompare(b.lang || '') || (a.name || '').localeCompare(b.name || '');
    });
    var cur = S.settings.voiceName;
    var h = '<select id="voiceSel" class="sel"><option value="">自动（优先英文女声）</option>';
    if (en.length) {
      h += '<optgroup label="英语音色">';
      en.forEach(function (v) {
        h += '<option value="' + esc(v.name + '|' + v.lang) + '"' + (cur === v.name ? ' selected' : '') + '>' +
          esc(v.name) + ' · ' + esc(v.lang) + '</option>';
      });
      h += '</optgroup>';
    }
    if (other.length) {
      h += '<optgroup label="非英语（读英文会很怪）">';
      other.slice(0, 40).forEach(function (v) {
        h += '<option value="' + esc(v.name + '|' + v.lang) + '"' + (cur === v.name ? ' selected' : '') + '>' +
          esc(v.name) + ' · ' + esc(v.lang) + '</option>';
      });
      h += '</optgroup>';
    }
    return h + '</select>';
  }
  function rateCtrl() {
    return '<div class="stepper"><button data-act="rate" data-d="-1">−</button><b>' +
      (S.settings.rate || 0.92).toFixed(2) + '</b><button data-act="rate" data-d="1">+</button></div>';
  }
  var THEMES = {
    fresh: ['#0ea5a4', '#fbbf24', '清爽'],
    warm: ['#d9822b', '#f0b429', '暖阳'],
    ink: ['#5b6ee1', '#f2b544', '夜蓝']
  };
  function themePicker() {
    var cur = S.settings.theme || 'fresh';
    var h = '<div class="themes">';
    Object.keys(THEMES).forEach(function (k) {
      var t = THEMES[k];
      h += '<button class="theme-dot' + (cur === k ? ' on' : '') + '" data-act="theme" data-k="' + k + '" title="' + t[2] + '">' +
        '<i style="background:linear-gradient(135deg,' + t[0] + ' 0 55%,' + t[1] + ' 55% 100%)"></i></button>';
    });
    h += '</div>';
    return h;
  }
  function applyTheme() {
    try { document.documentElement.setAttribute('data-theme', S.settings.theme || 'fresh'); } catch (e) { }
  }
  function viewMe() {
    var st = S.settings, c = counts();
    var de = daysToExam();
    var h = '<h1 class="h1">我的</h1>';
    h += '<div class="card" style="margin-top:14px"><div class="h2" style="margin:0 0 4px">配色</div>' +
      '<div class="mut small" style="margin-bottom:10px">三种都试试，选顺眼的</div>' +
      themePicker() + '</div>';
    h += '<div class="card" style="margin-top:14px"><div class="h2" style="margin:0 0 4px">学习设置</div>' +
      setRow('每天新词', st.autoQuota && de != null ? '按考试倒计时自动算，现在是 ' + newPerDay() + ' 个' : '不贪多，能坚持才是真的',
        stepper('newPerDay', st.newPerDay, 5, 50, 5)) +
      setRow('考试日期', de == null ? '设了之后自动算每天要背多少' :
        '还有 ' + de + ' 天 · 每天需 ' + newPerDay() + ' 个新词',
        '<input type="date" class="sel" id="examDate" value="' + esc(st.examDate || '') + '">') +
      setRow('按倒计时自动配额', '关掉就只用上面的「每天新词」', toggleSwitch('autoQuota', st.autoQuota)) +
      setRow('每局词数', '一局的时间长度', stepper('perRound', st.perRound, 3, 10, 1)) +
      setRow('每日目标（词次）', '进度环按这个算', stepper('dailyGoal', st.dailyGoal, 10, 100, 5)) +
      setRow('错几次自动进错词本', '0 = 只手动收', stepper('autoWrong', st.autoWrong, 0, 5, 1)) +
      setRow('自动备份', '每次打卡存一份到手机「下载」文件夹', toggleSwitch('autoBackup', st.autoBackup)) +
      setRow('自动朗读', '翻开卡片时自动读一遍', toggleSwitch('autoSpeak', st.autoSpeak)) +
      setRow('朗读音色', '中文嗓音读英文会很怪，这里可以换', voiceSelect()) +
      setRow('朗读语速', '调慢一点更容易听清重音', rateCtrl()) +
      setRow('例句译文默认隐藏', '先自己猜，再点开对答案', toggleSwitch('hideCn', st.hideCn)) +
      setRow('发音自检', '点朗读没声音时，先在这里测一下', '<button class="btn ghost sm" data-act="testSpeak">测试</button>') +
      '</div>';

    h += '<div class="card" style="margin-top:12px"><div class="h2" style="margin:0 0 8px">我的词表</div>' +
      '<div class="mut small" style="line-height:1.8">内置 ' + WORDS.length + ' 词之外，你可以把自己的词贴进来（每行 <b>word</b> + 空格/Tab + 中文释义）。' +
      '自定义词 ' + (S.custom || []).length + ' 个。</div>' +
      '<div class="row" style="margin-top:12px;gap:10px;flex-wrap:wrap">' +
      '<button class="btn sm" data-act="openCustom">导入自定义词表</button>' +
      ((S.custom || []).length ? '<button class="btn ghost sm" data-act="clearCustom" style="color:#ef6a5b">清空自定义</button>' : '') +
      '</div></div>';

    var hs = storageHealth();
    if (SYNC.on) {
      h += '<div class="card" style="margin-top:12px"><div class="h2" style="margin:0 0 8px">云同步</div>' +
        '<div class="mut small" style="line-height:1.8">仓库：' + esc(SYNC.owner + '/' + SYNC.repo) + '<br>' +
        '状态：<b>' + esc(syncText()) + '</b></div>' +
        '<div class="k" style="margin-top:12px">当前地址</div>' +
        '<div class="urlbox">' + esc(location.href) + '</div>' +
        '<div class="mut small" style="margin-top:6px">这个地址里带着令牌，别发给别人，也别发到群里。</div>' +
        '<div class="actrow">' +
        '<button class="act on" data-act="syncNow">立即同步</button>' +
        '<button class="act" data-act="copyLink">复制链接</button></div></div>';
    }
    h += '<div class="card" style="margin-top:12px"><div class="h2" style="margin:0 0 8px">存储</div>' +
      '<div class="mut small" style="line-height:1.9">' +
      '浏览器存储：' + (hs.ls ? '正常 ✅' : '不可用 ⚠️') +
      '　本地备份：' + (hs.idb ? '已开启 ✅' : '不可用 ⚠️') +
      '<br>已保存 <b>' + hs.cards + '</b> 个词的记录' +
      (hs.at ? '<br>上次保存：' + new Date(hs.at).toLocaleString() : '') +
      '</div>' +
      '<div class="mut small" style="margin-top:8px;line-height:1.6">' +
      '如果这里的数字在重启浏览器后变成 0，说明浏览器在清本站数据。最常见的原因：' +
      '<b>无痕 / 隐私模式</b>，或设置里开了「退出时清除浏览数据」。' +
      '关掉这两项，或者干脆用「自动备份」把进度存进手机文件里。' +
      '</div>' +
      '<div class="actrow"><button class="act" data-act="storageTest">测试存储</button>' +
      '<button class="act on" data-act="quickBackup">立即备份</button></div></div>';

    h += '<div class="card" style="margin-top:12px"><div class="h2" style="margin:0 0 8px">数据</div>' +
      '<div class="mut small" style="line-height:2">共 ' + c.total + ' 词 · 已掌握 ' + c.mastered + ' · 学习中 ' + c.learn +
      ' · 熟词 ' + c.known + ' · 未学 ' + c.fresh +
      '<br>日志 ' + Object.keys(S.days).length + ' 天 · 错词本 ' + S.wrong.length +
      ' · 收藏 ' + S.fav.length + ' · 练习 ' + S.sessions.length + ' 次' +
      ' · 打卡 ' + Object.keys(S.checkins).length + ' 天</div>' +
      '<div class="row" style="margin-top:14px;gap:10px;flex-wrap:wrap">' +
      '<button class="btn ghost sm" data-act="export">导出文件</button>' +
      '<button class="btn ghost sm" data-act="import">导入文件</button>' +
      '<button class="btn ghost sm" data-act="copyBackup">复制备份</button>' +
      '<button class="btn ghost sm" data-act="pasteBackup">粘贴恢复</button>' +
      '<button class="btn ghost sm" data-act="reset" style="color:#ef6a5b">清空</button>' +
      '</div>' +
      '<div class="mut small" style="margin-top:10px;line-height:1.7">清浏览器缓存 / 换手机 / 卸载重装都会丢数据，' +
      '靠这个备份找回。<b>建议每周点一次「导出文件」。</b></div></div>';

    h += '<div class="card" style="margin-top:12px"><div class="h2" style="margin:0 0 8px">版本</div>' +
      '<div class="mut small" style="line-height:1.8">当前 v' + APP_VERSION +
      ' · 离线缓存 ' + (navigator.serviceWorker && navigator.serviceWorker.controller ? '已启用' : '未启用') + '</div>' +
      '<div class="row" style="margin-top:12px;gap:10px">' +
      '<button class="btn sm" data-act="checkUpdate">检查更新</button>' +
      '</div>' +
      '<div class="mut small" style="margin-top:10px;line-height:1.7">发现新版打不开或样式错乱时点它：注销离线缓存并重新加载。</div></div>';

    h += '<div class="foot">拆词 · 六级词库 · v' + APP_VERSION + '<br>数据只存在这台设备的浏览器里<br>换手机前记得导出一次</div>';
    return h;
  }

  /* ---------------- 单词详情 ---------------- */
  function openDetail(key) {
    var w = MAP.get(key);
    if (!w) return;
    var st = stOf(key);
    var stName = ['未学', '学习中', '已掌握', '熟词'][st];
    var inWrong = S.wrong.indexOf(key) >= 0;
    var isFav = (S.fav || []).indexOf(key) >= 0;
    var body = '<div class="detail">' +
      '<div class="between"><div><div class="big">' + esc(w.w) + '</div>' +
      (w.ph ? '<div class="pron">' + phonHtml(w) + '</div>' : '') + '</div>' +
      '<button class="btn ghost sm" data-act="speak" data-text="' + esc(w.w) + '">🔊 朗读</button></div>' +
      '<div style="margin-top:10px"><span class="pill">' + esc(w.pos || '词') + '</span> ' +
      '<span class="pill gray">' + esc(w.topic) + '</span> <span class="pill gray">' + stName + '</span>' +
      (inWrong ? ' <span class="pill gray" style="background:#fdecea;color:#a2402f">错词本</span>' : '') + '</div>' +
      '<div class="block"><div class="k">释义</div><div class="v">' + senseHtml(w) + '</div></div>' +
      (w.ex
        ? '<div class="block"><div class="k">例句</div><div class="quote">' + highlight(w) +
        excnBlock(w) + '<div style="margin-top:6px">' + trToggle() + '</div>' +
        '<button class="btn ghost sm" style="margin-left:8px" data-act="speak" data-text="' + esc(w.ex) + '">🔊 读整句</button></div></div>'
        : '<div class="block"><div class="k">例句</div><div class="mut small">这个词的例句还在补，先用释义和发音记。</div></div>');

    if (w.hook) body += '<div class="block"><div class="k">拆解</div><div class="hook">' + esc(w.hook) + '</div></div>';
    if (w.conf) body += '<div class="block"><div class="k">易混词</div><div class="conf">' + esc(w.conf) + '</div></div>';

    body += '<div class="block"><div class="actrow">' +
      '<button class="act' + (isFav ? ' on' : '') + '" data-act="toggleFav" data-w="' + esc(key) + '">' +
      (isFav ? '★ 已收藏' : '☆ 收藏例句') + '</button>' +
      '<button class="act' + (inWrong ? ' warn' : '') + '" data-act="toggleWrong" data-w="' + esc(key) + '">' +
      (inWrong ? '移出错词本' : '＋ 收进错词本') + '</button>' +
      (st === 3
        ? '<button class="act warn" data-act="unmarkKnown" data-w="' + esc(key) + '">恢复复习</button>'
        : '<button class="act" data-act="markKnown" data-w="' + esc(key) + '">我熟，不再考</button>') +
      '<button class="act on" data-act="studyOne" data-w="' + esc(key) + '">马上复习这个词</button>' +
      '</div>' +
      '<div class="actrow"><button class="act" data-act="closeSheet">关闭</button></div></div></div>';
    openSheet(body);
  }

  function openSheet(html) {
    $('#sheetBody').innerHTML = html;
    $('#sheet').hidden = false;
  }
  function closeSheet() {
    $('#sheet').hidden = true;
    $('#sheetBody').innerHTML = '';
  }

  /* ---------------- 学习屏 ---------------- */
  function renderSession() {
    var box = $('#session'), s = ui.session;
    if (!s) { box.hidden = true; return; }
    box.hidden = false;

    if (s.phase === 'summary') {
      var retries = s.results.reduce(function (a, r) { return a + (r.tries - 1); }, 0);
      var sec = Math.round((Date.now() - s.t0) / 1000);
      var html = '<div class="session-inner"><div class="sbody"><div class="summary">' +
        '<div class="big">' + s.passed + ' / ' + s.target + '</div>' +
        '<div class="cap">这一局记住了 ' + s.passed + ' 个词 · 用时 ' + sec + ' 秒' +
        (retries > 0 ? ' · 重复考了 ' + retries + ' 次' : '') + '</div>' +
        '<div class="chips2">';
      s.results.forEach(function (r) {
        html += '<span class="pill" style="' + (r.tries > 1 ? 'background:#fef3d7;color:#8a6113' : '') + '">' +
          esc(r.w) + '</span>';
      });
      html += '</div><div class="mut small" style="margin-top:12px">' +
        (retries > 0 ? '重复过的词下次会更早出现。' : '这些词明天会再考你一次。') + '</div>' +
        '<div class="btns"><button class="btn" data-act="again">再来一局</button>' +
        '<button class="btn ghost" data-act="exitSession">回首页</button></div></div></div></div>';
      box.innerHTML = html;
      return;
    }

    var w = sWord();
    var barW = Math.min(100, Math.round(s.passed / s.target * 100));
    var att = s.attempts[w.w.toLowerCase()] || 0;
    var body = '', foot = '';

    if (s.phase === 'recall') {
      body += '<div class="flash">' +
        (att > 0 ? '<div class="attempt">第 ' + (att + 1) + ' 次遇到</div>' : '') +
        '<div class="word">' + esc(w.w) + '</div>' +
        (w.ph ? '<div class="phonetic">' + phonHtml(w) + '</div>' : '') +
        '<div style="margin-top:14px"><button class="act" data-act="speakWord">🔊 听发音</button></div></div>';

      if (!s.revealed) {
        foot = '<button class="btn wide" data-act="reveal">想好了，看答案</button>';
      } else {
        body += '<div class="reveal">' +
          '<div class="block" style="border:0;padding-top:6px"><div class="k">释义</div><div class="v">' +
          senseHtml(w, true) + '</div></div>' +
          (w.ex ? '<div class="block"><div class="k">例句</div><div class="quote" style="font-size:14px">' + highlight(w) +
            (S.settings.hideCn ? excnBlock(w) : '<div class="excn">' + esc(w.exCn) + '</div>') +
            (S.settings.hideCn ? '<div style="margin-top:6px">' + trToggle() + '</div>' : '') + '</div></div>' : '') +
          (w.hook ? '<div class="block"><div class="k">拆解</div><div class="hook">' + esc(w.hook) + '</div></div>' : '') +
          (w.conf ? '<div class="block"><div class="k">易混</div><div class="conf">' + esc(w.conf) + '</div></div>' : '') +
          '</div>';
        var inWrong = S.wrong.indexOf(w.w.toLowerCase()) >= 0;
        foot = '<div class="grades">' +
          '<button class="grade g0" data-act="grade" data-g="0">忘了<small>等下再考一次</small></button>' +
          '<button class="grade g1" data-act="grade" data-g="1">模糊<small>有点印象，再巩固</small></button>' +
          '<button class="grade g2" data-act="grade" data-g="2">记得<small>出题验证一下</small></button>' +
          '<button class="grade g3" data-act="grade" data-g="3">我熟<small>进熟词本，不再考</small></button>' +
          '</div>' +
          '<div class="mini">' +
          '<button class="' + (inWrong ? 'on' : '') + '" data-act="toggleWrong" data-w="' + esc(w.w.toLowerCase()) + '">' +
          (inWrong ? '✓ 已在错词本' : '＋ 收进错词本') + '</button>' +
          '<button data-act="speakEx">🔊 读例句</button></div>';
      }
    } else if (s.phase === 'quiz') {
      var q = s.q;
      if (q.type === 'choice' || q.type === 'listen') {
        body += '<div class="q"><div class="ask">' + (q.type === 'listen' ? '听发音，选出意思' : '选出最贴切的意思') + '</div>';
        if (q.type === 'listen') body += '<button class="btn ghost" data-act="play" style="margin:4px 0 10px">🔊 再听一遍</button>';
        else body += '<div class="stem">' + esc(w.w) + '</div>' + (w.ph ? '<div class="phonetic mut">' + phonHtml(w) + '</div>' : '');
        body += '<div class="opts">' + q.opts.map(function (o, i) {
          return '<button class="opt" data-act="answer" data-i="' + i + '">' + esc(o.t) + '</button>';
        }).join('') + '</div></div>';
      } else if (q.type === 'fill') {
        body += '<div class="q qinput"><div class="ask">把例句里的空补上（首字母 ' + esc(q.base[0].toUpperCase()) + '）</div>' +
          '<div class="stem sentence">' + esc(q.pre) + '<span class="blank"></span>' + esc(q.post) + '</div>' +
          '<div class="excn">' + esc(w.exCn) + '</div>' +
          '<div class="answerbox"><input id="ans" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="输入单词"></div></div>';
        foot = '<button class="btn wide" data-act="submit">确认</button>';
      } else {
        body += '<div class="q qinput"><div class="ask">根据释义写出单词（' + esc(w.w.length) + ' 个字母，首字母 ' + esc(w.w[0].toUpperCase()) + '）</div>' +
          '<div class="stem" style="font-size:20px">' + esc(w.core || w.cn) + '</div>' +
          '<div class="answerbox"><input id="ans" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="输入英文"></div></div>';
        foot = '<button class="btn wide" data-act="submit">确认</button>';
      }
    } else if (s.phase === 'feedback') {
      var okk = s.lastOk;
      body += '<div class="q">' +
        '<div class="feedback ' + (okk ? 'ok' : 'no') + '">' +
        '<b>' + (okk ? '答对了' : '答案是 ' + esc(w.w)) + '</b>' +
        (okk ? '' : (s.lastMode === 'choice' ? '你选的是 “' : '你写的是 “') + esc(s.lastGiven || '') + '”<br>') +
        esc(w.core || w.cn) + '</div>' +
        (w.ex ? '<div class="block" style="margin-top:14px"><div class="k">例句</div><div class="quote" style="font-size:14px">' +
          highlight(w) + '<div class="excn">' + esc(w.exCn) + '</div></div></div>' : '') +
        (w.hook ? '<div class="block"><div class="k">拆解</div><div class="hook">' + esc(w.hook) + '</div></div>' : '') +
        (w.conf ? '<div class="block"><div class="k">易混</div><div class="conf">' + esc(w.conf) + '</div></div>' : '') +
        '<div class="mut small" style="margin-top:12px">' +
        (okk ? '这词过关了，下次按间隔再来。' : '这词过一会儿会再考你一次，直到你答对。') + '</div></div>';
      foot = '<button class="btn wide" data-act="next">' + (s.passed >= s.target ? '看结果' : '继续') + '</button>';
    }

    box.innerHTML = '<div class="session-inner">' +
      '<div class="sbar"><button class="x" data-act="exitSession">✕</button>' +
      '<div class="dots"><i class="done" style="flex:' + barW + ' 0 0"></i><i style="flex:' + (100 - barW) + ' 0 0"></i></div>' +
      '<span class="mut small">' + s.passed + '/' + s.target + '</span></div>' +
      '<div class="sbody">' + body + '</div>' +
      '<div class="sfoot">' + foot + '</div></div>';

    if (s.phase === 'quiz' && s.q && s.q.type === 'listen' && !s.played) {
      s.played = true;
      speak(w.w);
    }
    if (s.phase === 'quiz' && s.q && (s.q.type === 'fill' || s.q.type === 'spell')) {
      var inp = $('#ans');
      if (inp) {
        inp.focus();
        inp.addEventListener('keydown', function (e) {
          if (e.key === 'Enter') { e.preventDefault(); doSubmit(); }
        });
      }
    }
  }

  function doSubmit() {
    var s = ui.session;
    if (!s || s.phase !== 'quiz') return;
    var w = sWord(), inp = $('#ans'), given = inp ? inp.value : '';
    if (!given.trim()) return;
    var ok = norm(given) === norm(w.w);
    if (!ok) inp.classList.add('err');
    s.lastOk = ok; s.lastGiven = given.trim(); s.lastMode = 'typed';
    if (ok) passWord(w.w.toLowerCase(), s.g); else requeue(w.w.toLowerCase());
    s.phase = 'feedback';
    renderSession();
  }

  function chooseOption(i) {
    var s = ui.session, q = s.q;
    if (!q || !q.opts || s.phase !== 'quiz') return;
    var opt = q.opts[i];
    document.querySelectorAll('.opt').forEach(function (b, k) {
      b.disabled = true;
      if (q.opts[k].ok) b.classList.add('ok');
      else if (k === i) b.classList.add('no');
    });
    setTimeout(function () {
      s.lastMode = 'choice';
      s.lastGiven = q.opts[i].t;
      s.lastOk = !!opt.ok;
      var key = sWord().w.toLowerCase();
      if (opt.ok) passWord(key, s.g); else requeue(key);
      s.phase = 'feedback';
      renderSession();
    }, opt.ok ? 260 : 620);
  }

  /* ---------------- 主渲染 ---------------- */
  function render() {
    var view = $('#view');
    if (ui.tab === 'home') view.innerHTML = viewHome();
    else if (ui.tab === 'book') view.innerHTML = viewBook();
    else if (ui.tab === 'story') view.innerHTML = viewStory();
    else if (ui.tab === 'bag') view.innerHTML = viewBag();
    else view.innerHTML = viewMe();

    document.querySelectorAll('#tabs .tab').forEach(function (b) {
      b.classList.toggle('on', b.dataset.tab === ui.tab);
    });
    if (ui.tab === 'book') {
      var q = $('#q');
      if (q) {
        q.addEventListener('input', function () {
          ui.bookFilter.q = q.value;
          ui.bookLimit = 200;
          var pos = q.selectionStart;
          render();
          var nq = $('#q');
          if (nq) { nq.focus(); nq.setSelectionRange(pos, pos); }
        });
      }
    }
    window.scrollTo(0, 0);
  }

  /* ---------------- 事件 ---------------- */
  document.addEventListener('click', function (e) {
    var tabBtn = e.target.closest('#tabs .tab');
    if (tabBtn) { ui.tab = tabBtn.dataset.tab; render(); return; }

    var el = e.target.closest('[data-act]');
    if (!el) return;
    var act = el.dataset.act;

    switch (act) {
      case 'start': startSession('mix'); return;
      case 'checkin': {
        if (S.checkins[today()]) return;
        S.checkins[today()] = 1;
        touchStreak();
        save();
        checkinSound();
        confetti();
        autoBackup(true);
        render();
        setTimeout(function () { toast('打卡成功 · 连续 ' + S.streak.cur + ' 天'); }, 200);
        return;
      }
      case 'quickBackup': {
        if (!autoBackup(false)) {
          alert('自动备份已关闭。可以在「我的」里打开，或直接用「导出文件」。');
        }
        return;
      }
      case 'syncNow': {
        if (!SYNC.on) return;
        SYNC.state = 'sync'; SYNC.msg = '';
        render();
        pullCloud().then(function (cloud) {
          if (cloud && cloud.data && (cloud.savedAt || 0) > (S._at || 0)) {
            S = normalizeState(cloud.data);
            S._at = cloud.savedAt;
            rebuildWords();
            try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { }
            idbPut({ at: S._at, data: S });
            SYNC.state = 'ok'; SYNC.lastOk = Date.now();
            render();
            toast('已用云端版本覆盖本地');
          } else {
            pushCloud().then(function () { render(); });
          }
        }).catch(function (e) {
          SYNC.state = 'err';
          SYNC.msg = friendlyErr(e);
          render();
        });
        return;
      }
      case 'copyLink': {
        var u = location.href;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(u).then(function () { toast('链接已复制'); }, function () { alert(u); });
        } else {
          alert(u);
        }
        return;
      }
      case 'restoreFromFile': openRestoreSheet(); return;
      case 'detail': openDetail(el.dataset.w); return;
      case 'closeSheet': closeSheet(); return;
      case 'tab': ui.tab = el.dataset.t; render(); return;
      case 'speak': speak(el.dataset.text || el.dataset.w); return;
      case 'topic': ui.bookFilter.topic = el.dataset.t; ui.bookLimit = 200; render(); return;
      case 'status': ui.bookFilter.status = el.dataset.s; ui.bookLimit = 200; render(); return;
      case 'moreBook': ui.bookLimit += 200; render(); return;
      case 'story': openStory(Number(el.dataset.i)); return;
      case 'openSeriesList': ui.seriesLimit = ui.seriesLimit || 30; openSeriesList(); return;
      case 'moreSeries': ui.seriesLimit = (ui.seriesLimit || 30) + 30; openSeriesList(); return;
      case 'openSeries': openSeries(Number(el.dataset.i)); return;
      case 'drillSeries': {
        var sgi = Number(el.dataset.i);
        var sg = wordGroups(15)[sgi] || [];
        closeSheet();
        startSession('list', sg.map(function (x) { return x.w.toLowerCase(); }));
        return;
      }
      case 'drillStory': {
        var si = Number(el.dataset.i);
        var sw = (STORIES[si] || { words: [] }).words.map(function (x) { return x.toLowerCase(); });
        closeSheet();
        startSession('list', sw);
        return;
      }
      case 'togCn': {
        var box = el.closest('.quote');
        var t = box && box.querySelector('.excn');
        if (t) { t.hidden = !t.hidden; el.textContent = t.hidden ? '显示译文' : '隐藏译文'; }
        return;
      }
      case 'toggleWrong': {
        var k = el.dataset.w;
        toggleWrong(k);
        if (el.closest('#sheet')) openDetail(k);
        else if (ui.session) renderSession();
        else render();
        return;
      }
      case 'toggleFav': {
        var fk = el.dataset.w;
        var fi = S.fav.indexOf(fk);
        if (fi >= 0) S.fav.splice(fi, 1); else S.fav.unshift(fk);
        save();
        if (el.closest('#sheet')) openDetail(fk);
        else render();
        return;
      }
      case 'markKnown': { markKnown(el.dataset.w); openDetail(el.dataset.w); return; }
      case 'unmarkKnown': { unmarkKnown(el.dataset.w); render(); return; }
      case 'studyOne': {
        var kw = el.dataset.w;
        if (!MAP.get(kw)) return;
        closeSheet();
        startSession('one', [kw]);
        return;
      }
      case 'reviewDue': startSession('due'); return;
      case 'drillWrong': startSession('wrong'); return;
      case 'reveal': {
        var s0 = ui.session;
        s0.revealed = true;
        var sw = s0Word();
        if (S.settings.autoSpeak && sw) speak(sw.w);
        renderSession();
        return;
      }
      case 'speakWord': speak(ui.session ? sWord().w : ''); return;
      case 'speakEx': speak(ui.session ? sWord().ex : ''); return;
      case 'grade': {
        var s1 = ui.session, key = sWord().w.toLowerCase(), g = Number(el.dataset.g);
        logOnce(key, !S.cards[key] || S.cards[key].st === 0);
        if (g === 3) {
          markKnown(key);
          ui.session.results.push({ w: key, ok: true, tries: 1, known: true });
          s1.passed++;
          save();
          advance();
          return;
        }
        if (g <= 1) { requeue(key); advance(); return; }
        s1.g = g; s1.q = questionFor(sWord(), g); s1.phase = 'quiz'; s1.played = false;
        renderSession();
        return;
      }
      case 'answer': chooseOption(Number(el.dataset.i)); return;
      case 'play': speak(sWord().w); return;
      case 'submit': doSubmit(); return;
      case 'next': advance(); return;
      case 'again': ui.session = null; startSession('mix'); return;
      case 'exitSession': ui.session = null; $('#session').hidden = true; render(); return;
      case 'inc': case 'dec': {
        var kk = el.dataset.k;
        var step = (kk === 'perRound' || kk === 'autoWrong') ? 1 : 5;
        var lo = kk === 'perRound' ? 3 : (kk === 'autoWrong' ? 0 : 5);
        var hi = kk === 'perRound' ? 10 : (kk === 'autoWrong' ? 5 : (kk === 'dailyGoal' ? 100 : 50));
        S.settings[kk] = clamp(S.settings[kk] + (act === 'inc' ? step : -step), lo, hi);
        save(); render(); return;
      }
      case 'tog': S.settings[el.dataset.k] = !S.settings[el.dataset.k]; save(); render(); return;
      case 'theme': {
        S.settings.theme = el.dataset.k;
        save();
        applyTheme();
        render();
        return;
      }
      case 'storageTest': {
        var hs = storageHealth();
        try {
          localStorage.setItem('__probe', String(Date.now()));
          var probe = localStorage.getItem('__probe');
          localStorage.removeItem('__probe');
          hs.probe = !!probe;
        } catch (e) { hs.probe = false; }
        alert('浏览器存储：' + (hs.probe ? '可写可读 ✅' : '不可写 ❌') +
          '\nIndexedDB 备份：' + (hs.idb ? '可用 ✅' : '不可用 ❌') +
          '\n已保存记录：' + hs.cards + ' 个词' +
          '\n上次保存：' + (hs.at ? new Date(hs.at).toLocaleString() : '—'));
        return;
      }
      case 'rate': {
        var d = Number(el.dataset.d);
        var r = Math.round(((S.settings.rate || 0.92) + d * 0.05) * 100) / 100;
        S.settings.rate = clamp(r, 0.6, 1.15);
        save(); render();
        speak('Stress falls on the first syllable.');
        return;
      }
      case 'testSpeak': {
        speak('Hello. This is a test of the voice. If you can hear this, reading works.');
        setTimeout(function () {
          var v = voice;
          toast('设备上共 ' + voiceCount() + ' 个语音' +
            (v ? '，当前用 ' + v.name + '（' + v.lang + '）' : '，但没找到英文语音'));
        }, 500);
        return;
      }
      case 'export': exportData(); return;
      case 'import': importData(); return;
      case 'copyBackup': copyBackup(); return;
      case 'pasteBackup': openRestoreSheet(); return;
      case 'doRestore': doRestore(); return;
      case 'openCustom': openCustomSheet(); return;
      case 'doCustom': doCustomImport(); return;
      case 'clearCustom':
        if (confirm('清空所有自定义词？（已学记录不影响内置词）')) {
          S.custom = []; save(); rebuildWords(); render();
        }
        return;
      case 'checkUpdate': {
        if (confirm('会注销离线缓存并重新加载页面。学习记录在本地存储里，不会丢。继续？')) checkUpdate();
        return;
      }
      case 'reset':
        if (confirm('清空所有学习记录？建议先导出备份。')) { S = defaults(); save(); render(); }
        return;
    }
  });

  function s0Word() { var s = ui.session; return s ? MAP.get(s.queue[s.i]) : null; }

  document.addEventListener('change', function (e) {
    if (!e.target) return;
    if (e.target.id === 'voiceSel') {
      var val = e.target.value;
      if (!val) {
        S.settings.voiceName = ''; S.settings.voiceLang = '';
      } else {
        var p = val.split('|');
        S.settings.voiceName = p[0];
        S.settings.voiceLang = p[1] || '';
      }
      save();
      speak('This is the voice you selected.');
      return;
    }
    if (e.target.id === 'examDate') {
      S.settings.examDate = e.target.value || '';
      save();
      render();
      if (S.settings.examDate) {
        var d = daysToExam();
        toast(d > 0 ? '距考试还有 ' + d + ' 天，每天需学 ' + newPerDay() + ' 个新词' : '这个日期已经过了');
      }
    }
  });

  /* ---------------- 导入导出 ---------------- */
  /* 存一份到手机的「下载」目录：浏览器清数据也删不掉它 */
  function autoBackup(silent) {
    if (!S.settings.autoBackup) return false;
    try {
      var payload = { app: 'chaici-cet6', v: 3, at: new Date().toISOString(), data: S };
      var blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = '拆词备份-' + today() + '.json';
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 1200);
      if (!silent) toast('已存一份备份到手机的「下载」文件夹');
      return true;
    } catch (e) {
      return false;
    }
  }

  function exportData() {
    var payload = { app: 'chaici-cet6', v: 3, exportedAt: new Date().toISOString(), data: S };
    var blob = new Blob([JSON.stringify(payload, null, 1)], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = '拆词备份-' + today() + '.json';
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 500);
  }
  function importData() {
    var inp = document.createElement('input');
    inp.type = 'file'; inp.accept = 'application/json,.json';
    inp.addEventListener('change', function () {
      var f = inp.files && inp.files[0];
      if (!f) return;
      var r = new FileReader();
      r.onload = function () {
        try {
          var obj = JSON.parse(r.result), d = obj.data || obj;
          if (!d || !d.cards) throw new Error('格式不对');
          if (!confirm('导入会覆盖当前记录，确定吗？')) return;
          applyImported(d);
          alert('已导入 ' + Object.keys(S.cards).length + ' 条记录');
        } catch (err) { alert('这个文件读不出来：' + err.message); }
      };
      r.readAsText(f, 'utf-8');
    });
    inp.click();
  }

  function applyImported(d) {
    S = Object.assign(defaults(), d);
    S.settings = Object.assign(defaults().settings, d.settings || {});
    S.wrong = S.wrong || []; S.fav = S.fav || []; S.read = S.read || {};
    S.custom = S.custom || []; S.sessions = S.sessions || [];
    S.v = 3;
    save();
    rebuildWords();
    render();
  }

  /* ---------------- 文本备份 ---------------- */
  var BACKUP_TAG = 'CHAICI-BACKUP-1:';
  function b64enc(str) {
    var bytes = new TextEncoder().encode(str), bin = '';
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }
  function b64dec(s) {
    var bin = atob(s), bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }
  function backupText() {
    return BACKUP_TAG + b64enc(JSON.stringify({ app: 'chaici-cet6', v: 3, at: new Date().toISOString(), data: S }));
  }
  function parseBackup(text) {
    var t = String(text || '').trim();
    if (!t) throw new Error('内容是空的');
    var json = t;
    if (t.indexOf(BACKUP_TAG) === 0) json = b64dec(t.slice(BACKUP_TAG.length));
    var obj = JSON.parse(json);
    var d = obj.data || obj;
    if (!d || !d.cards) throw new Error('不是有效的备份内容');
    return d;
  }
  function copyBackup() {
    var txt = backupText();
    var done = function () {
      toast('备份已复制（' + Math.max(1, Math.round(txt.length / 1024)) + ' KB）。发到微信「文件传输助手」存一份。');
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(done).catch(function () { openCopySheet(txt); });
    } else {
      openCopySheet(txt);
    }
  }
  function openCopySheet(txt) {
    openSheet('<div class="detail"><div class="big" style="font-size:19px">复制备份</div>' +
      '<div class="block"><div class="k">长按全选 → 复制</div>' +
      '<textarea class="ta" rows="8" readonly>' + esc(txt) + '</textarea></div>' +
      '<div class="block"><div class="actrow"><button class="act" data-act="closeSheet">关闭</button></div></div></div>');
  }
  function openRestoreSheet() {
    openSheet('<div class="detail"><div class="big" style="font-size:19px">粘贴恢复</div>' +
      '<div class="block"><div class="k">把之前复制的备份文本整段粘进来</div>' +
      '<textarea class="ta" id="restoreBox" rows="8" placeholder="' + esc(BACKUP_TAG) + '..."></textarea></div>' +
      '<div class="block"><div class="actrow">' +
      '<button class="act on" data-act="doRestore">恢复</button>' +
      '<button class="act" data-act="closeSheet">取消</button></div>' +
      '<div class="mut small" style="margin-top:8px">恢复会覆盖当前记录。</div></div></div>');
  }
  function doRestore() {
    var box = $('#restoreBox');
    try {
      var d = parseBackup(box ? box.value : '');
      if (!confirm('恢复会覆盖当前记录，已确认备份无误？')) return;
      applyImported(d);
      closeSheet();
      toast('已恢复：' + Object.keys(S.cards).length + ' 个词的记录');
    } catch (e) {
      alert('恢复失败：' + e.message);
    }
  }

  /* ---------------- 自定义词表 ---------------- */
  function openCustomSheet() {
    openSheet('<div class="detail"><div class="big" style="font-size:19px">导入自定义词表</div>' +
      '<div class="block"><div class="k">每行一个：单词 + 空格/Tab + 中文释义</div>' +
      '<textarea class="ta" id="customBox" rows="9" placeholder="ubiquitous 无处不在的' + '\n' + 'resilient\t有韧性的"></textarea></div>' +
      '<div class="block"><div class="actrow">' +
      '<button class="act on" data-act="doCustom">导入</button>' +
      '<button class="act" data-act="closeSheet">取消</button></div>' +
      '<div class="mut small" style="margin-top:8px">只有单词和释义也可以背，只是没有例句和词根。</div></div></div>');
  }
  function doCustomImport() {
    var box = $('#customBox');
    var lines = String(box ? box.value : '').split(/\r?\n/);
    var added = 0, skipped = 0;
    var have = {};
    WORDS.forEach(function (w) { have[w.w.toLowerCase()] = 1; });
    lines.forEach(function (line) {
      var t = line.trim();
      if (!t) return;
      var m = t.match(/^([A-Za-z][A-Za-z'\- ]{0,40}?)\s*[\t,，|:：]\s*(.+)$/) ||
        t.match(/^([A-Za-z][A-Za-z'\- ]{0,40}?)\s{2,}(.+)$/) ||
        t.match(/^([A-Za-z][A-Za-z'\- ]{0,40})\s+([\u4e00-\u9fa5].*)$/);
      if (!m) { skipped++; return; }
      var w = m[1].trim().toLowerCase();
      var cn = m[2].trim();
      if (!w || !cn) { skipped++; return; }
      if (have[w]) { skipped++; return; }
      have[w] = 1;
      S.custom.push({ w: w, cn: cn });
      added++;
    });
    save();
    rebuildWords();
    closeSheet();
    render();
    toast('导入 ' + added + ' 个词' + (skipped ? '，跳过 ' + skipped + ' 行（重复或格式不对）' : ''));
  }

  /* ---------------- 检查更新 ---------------- */
  function checkUpdate() {
    var done = function () { location.reload(); };
    var tasks = [];
    if ('serviceWorker' in navigator && navigator.serviceWorker.getRegistrations) {
      tasks.push(navigator.serviceWorker.getRegistrations().then(function (rs) {
        return Promise.all(rs.map(function (r) { return r.unregister(); }));
      }).catch(function () { }));
    }
    if (window.caches && caches.keys) {
      tasks.push(caches.keys().then(function (ks) {
        return Promise.all(ks.map(function (k) { return caches.delete(k); }));
      }).catch(function () { }));
    }
    Promise.all(tasks).then(done).catch(done);
  }

  /* ---------------- 启动 ---------------- */
  applyTheme();
  render();

  /* 云同步：配置来自 URL 的 ?s=<base64> */
  (function initSync() {
    var cfg = readSyncParam();
    if (!cfg || !cfg.token || !cfg.repo) return;
    SYNC.on = true;
    SYNC.owner = cfg.owner || 'PANGBAI12';
    SYNC.repo = cfg.repo;
    SYNC.path = cfg.path || 'chaici-state.json';
    SYNC.token = cfg.token;
    SYNC.state = 'sync';
    render();
    pullCloud().then(function (cloud) {
      var localAt = S._at || 0;
      if (cloud && cloud.data && (cloud.savedAt || 0) > localAt) {
        S = normalizeState(cloud.data);
        S._at = cloud.savedAt;
        rebuildWords();
        try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { }
        idbPut({ at: S._at, data: S });
        SYNC.state = 'ok'; SYNC.lastOk = Date.now();
        render();
        toast('已从云端恢复最新进度');
        return;
      }
      return pushCloud();
    }).catch(function (e) {
      SYNC.state = 'err';
      SYNC.msg = friendlyErr(e);
      renderSyncBar();
    });
  })();

  /* 不再弹欢迎页 */

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    var hadController = !!navigator.serviceWorker.controller;
    var reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (!hadController || reloading) return;   /* 首次安装不刷新，只有换版才刷 */
      reloading = true;
      location.reload();
    });
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').then(function (reg) {
        reg.addEventListener('updatefound', function () {
          var nw = reg.installing;
          if (!nw) return;
          nw.addEventListener('statechange', function () {
            if (nw.state === 'installed' && navigator.serviceWorker.controller) {
              nw.postMessage('SKIP_WAITING');
            }
          });
        });
      }).catch(function () { });
    });
  }
})();
