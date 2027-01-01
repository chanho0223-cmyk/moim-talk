/* ==========================================================================
   모임 소통방 (moim-talk) — 동창·모임·단체용 순수 소통방
   카톡형 단체 채팅 · 인용 답장 · 사진 1장(동영상 엄격 차단) · 투표 · 공감 반응
   설정: window.MOIM_TALK_CONFIG (HTML에서 app.js 보다 먼저 지정)
   ========================================================================== */
(function () {
  'use strict';

  var CFG = Object.assign({
    roomName: '모임 소통방',
    storageKey: 'moim_talk_v1',
    testMode: false,
    assetBase: 'assets/',
    roles: ['회원', '총무', '회장', '부회장'],
    defaultRole: '회원',
    maxPhotoSide: 960,
    jpegQuality: 0.75
  }, window.MOIM_TALK_CONFIG || {});

  var VIDEO_EXT = /\.(mp4|m4v|mov|avi|mkv|webm|wmv|3gp|flv|mpg|mpeg|ogv|ts|mts|m2ts)$/i;
  var EMOJIS = ['👍', '❤️', '😂', '👏'];
  var REPORT_REASONS = ['욕설·비하', '광고·스팸', '음란·불편한 내용', '거짓 정보·사기', '기타'];
  var AV_COLORS = ['#2f80c3', '#d9642a', '#2e9e7a', '#8e5cd1', '#c94a7c', '#3b8f4a', '#b5812a', '#4a6fd0'];
  var DAY = 86400000;
  var REPORT_BLIND_AT = 3; // 같은 메시지에 신고가 이만큼 누적되면 자동으로 숨김(블라인드)
  var MOD = window.MoimModeration || {
    BLOCK_MESSAGE: '부적절한 표현(욕설·비방·유해 내용)이 포함되어 있어 등록할 수 없어요. 표현을 고친 뒤 다시 보내 주세요.',
    check: function () { return { ok: true, categories: [], word: '' }; },
    reasonText: function () { return ''; },
    normalize: function (s) { return String(s == null ? '' : s).toLowerCase(); },
    compact: function (s) { return String(s).replace(/[^a-z0-9\uAC00-\uD7A3\u3131-\u318E]/g, ''); },
    maskRRN: function (s) { return String(s || ''); }
  };
  var TERMS_HTML =
    '<h4>제1조 (목적)</h4>' +
    '<p>이 소통방은 모임·동창·단체의 회원끼리 서로 존중하며 이야기를 나누기 위한 공간입니다.</p>' +
    '<h4>제2조 (서로의 약속)</h4>' +
    '<ul>' +
    '<li>욕설·비하·혐오 표현을 하지 않습니다.</li>' +
    '<li>광고·스팸·불법 홍보 글을 올리지 않습니다.</li>' +
    '<li>다른 사람의 개인정보나 사진을 허락 없이 올리지 않습니다.</li>' +
    '<li>음란하거나 불쾌감을 주는 내용을 올리지 않습니다.</li>' +
    '</ul>' +
    '<h4>제3조 (사진과 동영상)</h4>' +
    '<p>사진은 한 번에 1장만 올릴 수 있습니다. 동영상은 올릴 수 없습니다.</p>' +
    '<h4>제4조 (신고와 차단)</h4>' +
    '<p>불편한 메시지는 신고하거나 작성자를 차단할 수 있습니다. 신고한 메시지는 내 화면에서 바로 숨겨지고, 차단한 사람의 메시지는 보이지 않습니다. 차단은 설정의 ‘차단 관리’에서 언제든 해제할 수 있습니다.</p>' +
    '<h4>제5조 (보관)</h4>' +
    '<p>이 소통방의 대화는 내 기기의 브라우저 저장소에만 보관됩니다. 브라우저 데이터를 지우면 대화도 함께 사라집니다.</p>' +
    '<h4>제6조 (자동 금칙어 필터)</h4>' +
    '<p>욕설·비속어, 비방·인신공격, 유해·스팸 내용, 주민등록번호 같은 개인정보가 포함된 글은 등록 전에 자동으로 차단됩니다. 메시지 전송·투표 만들기·닉네임 변경 모두에 적용되며, 차단된 내역은 설정의 ‘차단 기록’에 남습니다. 자동 금칙어 필터로 등록 전 즉시 차단하며, 문맥상 교묘한 비방은 서버 연결 후 AI 심사·관리자 확인으로 보완할 수 있습니다. 같은 메시지에 신고가 3건 이상 누적되면 자동으로 숨김(블라인드) 처리됩니다.</p>';

  /* ---------- 상태 ---------- */
  var S = null;
  var replyTargetId = null;
  var pendingPhoto = null;   // {dataUrl, w, h}
  var searchQuery = '';
  var sheetType = null;
  var sheetMsgId = null;
  var reportReason = null;
  var pollDraft = null;
  var toastTimer = null;
  var ROOM = CFG.roomName || '모임 소통방';

  /* ---------- 작은 도우미 ---------- */
  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function uid(p) { return (p || 'm') + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

  var WD = ['일', '월', '화', '수', '목', '금', '토'];
  function dateKey(ts) { var d = new Date(ts); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); }
  function fmtDateDivider(ts) {
    var d = new Date(ts);
    return d.getFullYear() + '년 ' + (d.getMonth() + 1) + '월 ' + d.getDate() + '일 ' + WD[d.getDay()] + '요일';
  }
  function fmtTime(ts) {
    var d = new Date(ts), h = d.getHours(), m = d.getMinutes();
    var ap = h < 12 ? '오전' : '오후';
    var hh = h % 12; if (hh === 0) hh = 12;
    return ap + ' ' + hh + ':' + (m < 10 ? '0' : '') + m;
  }
  function shortDate(ts) { var d = new Date(ts); return (d.getMonth() + 1) + '월 ' + d.getDate() + '일'; }

  function avColor(name) {
    var h = 0, s = String(name || '');
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return AV_COLORS[h % AV_COLORS.length];
  }
  function initials(name) { var s = String(name || '').trim(); return s ? s.charAt(0) : '?'; }

  function toast(msg) {
    var t = $('mtToast');
    if (!t) return;
    t.textContent = msg;
    var roomVisible = $('mtRoom') && !$('mtRoom').hidden;
    if (roomVisible) {
      var c = $('compose');
      t.style.bottom = (c.offsetHeight + 12) + 'px';
    } else {
      t.style.bottom = '24px';
    }
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 3200);
  }

  /* ---------- 저장 ---------- */
  function defaultState() {
    return { v: 1, me: null, agreed: false, messages: [], noticeId: null, noticeCollapsed: false, blocked: [], customWords: [], blockedLog: [] };
  }
  function loadState() {
    try {
      var raw = localStorage.getItem(CFG.storageKey);
      if (raw) {
        var o = JSON.parse(raw);
        if (o && typeof o === 'object' && Array.isArray(o.messages)) {
          if (!Array.isArray(o.blocked)) o.blocked = [];
          if (!Array.isArray(o.customWords)) o.customWords = [];
          if (!Array.isArray(o.blockedLog)) o.blockedLog = [];
          if (typeof o.noticeCollapsed !== 'boolean') o.noticeCollapsed = false;
          return o;
        }
      }
    } catch (e) {}
    return null;
  }
  function save() {
    try { localStorage.setItem(CFG.storageKey, JSON.stringify(S)); }
    catch (e) { toast('저장 공간이 부족해 사진을 저장하지 못했어요.'); }
  }
  function findMsg(id) {
    for (var i = 0; i < S.messages.length; i++) if (S.messages[i].id === id) return S.messages[i];
    return null;
  }
  function memberById(id) {
    if (S.me && id === S.me.id) return { id: id, name: S.me.name, role: S.me.role };
    for (var i = S.messages.length - 1; i >= 0; i--) {
      var m = S.messages[i];
      if (m.authorId === id) return { id: id, name: m.authorName, role: m.authorRole || '' };
    }
    return { id: id, name: '알 수 없음', role: '' };
  }
  function memberCount() {
    var seen = {}; if (S.me) seen[S.me.id] = 1;
    S.messages.forEach(function (m) { if (m.authorId) seen[m.authorId] = 1; });
    return Object.keys(seen).length;
  }

  /* ---------- 테스트 샘플 데이터 ---------- */
  function sampleSeed(st) {
    var now = new Date();
    var d0 = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    var y1 = d0 - 2.5 * 3600000;            // 어제 21:30
    var t0 = d0 + 9 * 3600000 + 32 * 60000; // 오늘 09:32
    var MIN = 60000;
    var P = { id: 'u_park', name: '박정수', role: '회장' };
    var Y = { id: 'u_young', name: '이영희', role: '총무' };
    var M = { id: 'u_min', name: '최민수', role: '회원' };
    var H = { id: 'u_han', name: '한지윤', role: '회원' };
    function msg(id, who, ts, extra) {
      return Object.assign({
        id: id, authorId: who.id, authorName: who.name, authorRole: who.role, ts: ts,
        text: '', image: null, poll: null, replyTo: null, reactions: {}
      }, extra || {});
    }
    st.messages = [
      msg('seed_m1', P, y1, { text: '다음 모임은 새해 첫날 11시 30분, 2층 한정식집이야. 주차는 건물 뒤편에 하면 돼.' }),
      msg('seed_m2', Y, y1 + 6 * MIN, { text: '회비는 3만 원이고, 남은 잔액은 다음 달에 정산해서 올려드릴게요.' }),
      msg('seed_m3', M, t0, {
        text: '다들 새해 복 많이 받으세요! 오늘 몇 시까지 모이나요?',
        reactions: { '👍': [P.id, Y.id], '❤️': [H.id] }
      }),
      msg('seed_m4', P, t0 + 3 * MIN, { text: '11시 30분까지 와 주면 돼. 늦는 분은 여기 남겨 줘.' }),
      msg('seed_m5', Y, t0 + 8 * MIN, { text: '작년 송년회 단체사진 올려 둘게요.', image: CFG.assetBase + 'sample-photo.jpg', imageW: 960, imageH: 640 }),
      msg('seed_m6', P, t0 + 16 * MIN, {
        poll: {
          q: '오늘 모임 뒤 2차 장소는 어디로 할까요?',
          opts: ['노래방', '카페에서 커피', '공원 산책', '집에 일찍 가기'],
          multi: false, createdAt: t0 + 16 * MIN, closesAt: null,
          votes: { 'u_min': [0], 'u_han': [0], 'u_young': [1], 'u_park': [0] }
        }
      }),
      msg('seed_m7', H, t0 + 20 * MIN, {
        text: '노래방 좋아요! 카페는 2차로 가시죠 😊',
        replyTo: { id: 'seed_m6', authorId: P.id, authorName: P.name, authorRole: P.role, kind: 'poll', summary: '📊 투표 · 오늘 모임 뒤 2차 장소는 어디로 할까요?' }
      }),
      msg('seed_m8', H, t0 + 21 * MIN, {
        text: '저는 11시 20분쯤 도착할 수 있어요!',
        replyTo: { id: 'seed_m3', authorId: M.id, authorName: M.name, authorRole: M.role, kind: 'text', summary: '다들 새해 복 많이 받으세요! 오늘 몇 시까지 모이나요?' }
      })
    ];
    st.noticeId = 'seed_m1';
  }

  function initState() {
    S = loadState();
    if (!S) {
      S = defaultState();
      if (CFG.testMode) sampleSeed(S);
      save();
    }
  }

  /* ---------- 자동 금칙어 필터(모더레이션) ---------- */
  function runFilter(text, where) {
    var res = MOD.check(text, { customWords: S.customWords || [] });
    if (!res.ok) logBlocked(where, text, res);
    return res;
  }
  function logBlocked(where, text, res) {
    var safe = MOD.maskRRN(String(text == null ? '' : text)).replace(/\s+/g, ' ').trim().slice(0, 80);
    S.blockedLog = S.blockedLog || [];
    S.blockedLog.unshift({ ts: Date.now(), where: where, text: safe, categories: (res.categories || []).slice(), word: res.word || '' });
    if (S.blockedLog.length > 50) S.blockedLog.length = 50;
    save();
  }
  function showModBan(res) {
    var bar = $('modBan');
    if (!bar) return;
    $('modBanWhy').textContent = MOD.reasonText(res);
    $('modBanTxt').textContent = MOD.BLOCK_MESSAGE;
    bar.hidden = false;
    toast(MOD.BLOCK_MESSAGE);
    try { $('input').focus(); } catch (e) {}
  }
  function hideModBan() { var bar = $('modBan'); if (bar && !bar.hidden) bar.hidden = true; }
  function showPollBan(res) {
    var bar = $('pollModBan');
    if (!bar) return;
    $('pollModBanWhy').textContent = MOD.reasonText(res);
    $('pollModBanTxt').textContent = MOD.BLOCK_MESSAGE;
    bar.hidden = false;
    toast(MOD.BLOCK_MESSAGE);
    var sh = $('mtSheet'); if (sh) sh.scrollTop = 0;
  }
  function showSheetBan(banId, whyId, txtId, res) {
    var bar = $(banId);
    if (!bar) return;
    $(whyId).textContent = MOD.reasonText(res);
    if (txtId && $(txtId)) $(txtId).textContent = MOD.BLOCK_MESSAGE;
    bar.hidden = false;
    toast(MOD.BLOCK_MESSAGE);
  }

  /* ---------- 방 이름 ---------- */
  function resolveRoom() {
    var urlName = '';
    try { urlName = (new URLSearchParams(location.search).get('name') || '').trim(); } catch (e) {}
    urlName = urlName.replace(/\s+/g, ' ').slice(0, 40);
    ROOM = urlName || CFG.roomName || '모임 소통방';
    document.title = ROOM + ' · 모임 소통방';
  }

  /* ======================================================================
     시작(입장) 화면
     ====================================================================== */
  function renderGate() {
    $('gateTitle').textContent = ROOM;
    $('gateRole').innerHTML = CFG.roles.map(function (r) {
      return '<option value="' + esc(r) + '"' + (r === CFG.defaultRole ? ' selected' : '') + '>' + esc(r) + '</option>';
    }).join('');
    if (S.me) {
      $('gateName').value = S.me.name || '';
      if (S.me.role) $('gateRole').value = S.me.role;
    }
    if (S.agreed) $('gateAgree').checked = true;
  }

  function onGateSubmit(e) {
    if (e) e.preventDefault();
    var name = String($('gateName').value || '').trim().replace(/\s+/g, ' ');
    if (!name) { toast('내 이름(닉네임)을 입력해 주세요.'); $('gateName').focus(); return; }
    if (name.length > 12) { toast('이름은 12자 이내로 입력해 주세요.'); $('gateName').focus(); return; }
    if (!$('gateAgree').checked) { toast('커뮤니티 이용약관에 동의해 주세요.'); return; }
    var nres = runFilter(name, '닉네임 변경');
    if (!nres.ok) {
      $('gateModBanWhy').textContent = MOD.reasonText(nres);
      $('gateModBanTxt').textContent = MOD.BLOCK_MESSAGE;
      $('gateModBan').hidden = false;
      toast(MOD.BLOCK_MESSAGE);
      $('gateName').focus();
      return;
    }
    $('gateModBan').hidden = true;
    var role = $('gateRole').value || CFG.defaultRole;
    if (!S.me) S.me = { id: uid('u') };
    S.me.name = name; S.me.role = role; S.agreed = true;
    S.messages.forEach(function (m) { if (m.authorId === S.me.id) { m.authorName = name; m.authorRole = role; } });
    save();
    enterRoom();
  }

  function enterRoom() {
    $('mtGate').hidden = true;
    $('mtRoom').hidden = false;
    renderRoom({ toBottom: true });
  }

  /* ======================================================================
     채팅방 헤더 · 공지 · 입력줄
     ====================================================================== */
  function renderRoom(opts) {
    opts = opts || {};
    $('roomName').textContent = ROOM;
    var bare = ROOM.replace(/^\[[^\]]*\]\s*/, '').trim() || ROOM;
    $('roomBadge').textContent = bare.charAt(0) || '모';
    $('btnMembers').textContent = '👥 멤버 ' + memberCount() + '명';
    renderNotice();
    renderReplyBar();
    renderAttach();
    renderMessages(opts);
  }

  function noticeSummary(m) {
    var who = (m.authorRole ? m.authorRole + ' ' : '') + m.authorName;
    var body = m.poll ? ('📊 투표 · ' + m.poll.q) : (m.image ? (m.text || '📷 사진') : (m.text || ''));
    return who + ' · ' + body;
  }

  function renderNotice() {
    var bar = $('noticeBar');
    var m = S.noticeId ? findMsg(S.noticeId) : null;
    if (m && (m.deleted || (m.reportedBy && m.reportedBy.indexOf(S.me.id) >= 0))) {
      S.noticeId = null; m = null; save();
    }
    if (!m) { bar.hidden = true; return; }
    bar.hidden = false;
    bar.classList.toggle('collapsed', !!S.noticeCollapsed);
    $('noticeText').textContent = noticeSummary(m);
    $('noticeToggle').setAttribute('aria-expanded', S.noticeCollapsed ? 'false' : 'true');
  }

  function onNoticeBtn() {
    var m = S.noticeId ? findMsg(S.noticeId) : null;
    if (!m || m.deleted) { toast('고정된 공지가 없어요. 메시지의 ⋯ 메뉴에서 “공지로 고정”을 눌러 보세요.'); return; }
    S.noticeCollapsed = !S.noticeCollapsed; save(); renderNotice();
  }

  function replySnapshot(m) {
    if (!m || m.deleted) return null;
    var kind, summary;
    if (m.poll) { kind = 'poll'; summary = '📊 투표 · ' + m.poll.q; }
    else if (m.image) {
      kind = 'photo';
      summary = m.text ? ('📷 사진 · ' + m.text.replace(/\s+/g, ' ')) : '📷 사진';
      if (summary.length > 56) summary = summary.slice(0, 55) + '…';
    } else {
      kind = 'text';
      summary = String(m.text || '').replace(/\s+/g, ' ');
      if (summary.length > 56) summary = summary.slice(0, 55) + '…';
    }
    return { id: m.id, authorId: m.authorId, authorName: m.authorName, authorRole: m.authorRole || '', kind: kind, summary: summary };
  }

  function setReply(id) {
    var m = findMsg(id);
    if (!m || m.deleted) return;
    replyTargetId = id;
    renderReplyBar();
    try { $('input').focus(); } catch (e) {}
  }

  function renderReplyBar() {
    var bar = $('replyBar');
    var m = replyTargetId ? findMsg(replyTargetId) : null;
    if (!m || m.deleted) { replyTargetId = null; bar.hidden = true; return; }
    bar.hidden = false;
    $('replyTo').textContent = (m.authorId === S.me.id ? S.me.name : m.authorName) + '님에게 답장';
    $('replyPreview').textContent = replySnapshot(m).summary;
  }

  function renderAttach() {
    var bar = $('attachBar');
    if (!pendingPhoto) { bar.hidden = true; return; }
    bar.hidden = false;
    $('attachThumb').src = pendingPhoto.dataUrl;
    $('attachInfo').textContent = pendingPhoto.w + '×' + pendingPhoto.h + ' · JPEG 압축 저장';
  }

  function autoGrow() {
    hideModBan();
    var el = $('input');
    el.style.height = 'auto';
    var h = Math.min(el.scrollHeight || 40, 120);
    el.style.height = Math.max(h, 40) + 'px';
  }

  /* ======================================================================
     메시지 렌더링
     ====================================================================== */
  function matchesQuery(m, q) {
    if (m.deleted) return false;
    var hay = [m.text || '', m.authorName || '', m.authorRole || ''];
    if (m.poll) { hay.push(m.poll.q); hay.push((m.poll.opts || []).join(' ')); }
    if (m.image && !m.text) hay.push('사진');
    return hay.join(' ').toLowerCase().indexOf(q) >= 0;
  }

  function avatarHTML(name, sm) {
    return '<div class="mt-avatar' + (sm ? ' sm' : '') + '" style="background:' + avColor(name) + '" aria-hidden="true">' + esc(initials(name)) + '</div>';
  }
  function whoHTML(m) {
    return '<div class="mt-msg-who">' +
      (m.authorRole ? '<span class="mt-role">' + esc(m.authorRole) + '</span>' : '') +
      '<span class="mt-name">' + esc(m.authorName) + '</span></div>';
  }
  function quoteHTML(r) {
    var label = (r.authorRole ? r.authorRole + ' ' : '') + r.authorName;
    return '<button type="button" class="mt-quote" data-quote="' + esc(r.id) + '" aria-label="원문 메시지로 이동">' +
      '<span class="mt-quote-who">↩ ' + esc(label) + '</span>' +
      '<span class="mt-quote-txt">' + esc(r.summary) + '</span></button>';
  }
  function photoHTML(m) {
    var ar = (m.imageW && m.imageH) ? (' style="aspect-ratio:' + m.imageW + ' / ' + m.imageH + '"') : '';
    return '<button type="button" class="mt-photo-btn" data-photo="' + esc(m.id) + '" aria-label="사진 크게 보기">' +
      '<img class="mt-photo" src="' + esc(m.image) + '" alt="첨부 사진"' + ar + ' loading="lazy"></button>';
  }
  function reactionsHTML(m) {
    var rs = m.reactions || {};
    var keys = Object.keys(rs).filter(function (k) { return rs[k] && rs[k].length; });
    if (!keys.length) return '';
    keys.sort(function (a, b) { var ia = EMOJIS.indexOf(a), ib = EMOJIS.indexOf(b); if (ia < 0) ia = 99; if (ib < 0) ib = 99; return ia - ib; });
    return '<div class="mt-reacts">' + keys.map(function (e) {
      var arr = rs[e], mine = arr.indexOf(S.me.id) >= 0;
      return '<button type="button" class="mt-chip' + (mine ? ' on' : '') + '" data-mid="' + esc(m.id) + '" data-react="' + esc(e) + '" aria-pressed="' + (mine ? 'true' : 'false') + '">' + esc(e) + ' <b>' + arr.length + '</b></button>';
    }).join('') + '</div>';
  }

  function pollHTML(m) {
    var p = m.poll;
    var closed = !!(p.closesAt && p.closesAt <= Date.now());
    var votes = p.votes || {};
    var myVotes = votes[S.me.id] || [];
    var voted = myVotes.length > 0;
    var showRes = closed || voted;
    var voters = 0;
    var counts = p.opts.map(function () { return 0; });
    Object.keys(votes).forEach(function (uidk) {
      var a = votes[uidk] || [];
      if (a.length) voters++;
      a.forEach(function (i) { if (counts[i] != null) counts[i]++; });
    });
    var statusHTML = closed
      ? '<span class="mt-poll-status closed">⏱ 마감됨</span>'
      : (p.closesAt ? '<span class="mt-poll-status">⏱ ' + esc(shortDate(p.closesAt)) + ' 마감</span>' : '<span class="mt-poll-status">상시 투표</span>');
    var h = '<div class="mt-poll" data-pollid="' + esc(m.id) + '">' +
      '<div class="mt-poll-top"><span class="mt-poll-badge">📊 투표</span>' + statusHTML + '</div>' +
      '<div class="mt-poll-q">' + esc(p.q) + '</div>' +
      '<div class="mt-poll-meta">' + (p.multi ? '복수 선택' : '단일 선택') + ' · <b>' + voters + '명</b> 참여</div>' +
      '<div class="mt-poll-opts">';
    p.opts.forEach(function (label, i) {
      if (!showRes) {
        h += '<button type="button" class="mt-opt" data-vote="' + i + '"><span class="mt-opt-n">' + (i + 1) + '</span><span class="mt-opt-lb">' + esc(label) + '</span></button>';
      } else {
        var mine = myVotes.indexOf(i) >= 0;
        var pct = voters ? Math.round(counts[i] / voters * 100) : 0;
        h += '<button type="button" class="mt-optres' + (mine ? ' mine' : '') + '" data-vote="' + i + '"' + (closed ? ' disabled' : '') + ' aria-pressed="' + (mine ? 'true' : 'false') + '">' +
          '<span class="mt-opt-line"><span class="mt-opt-lb">' + esc(label) + '</span><span class="mt-opt-pc">' + pct + '%</span></span>' +
          '<span class="mt-opt-bar"><i style="width:' + pct + '%"></i></span>' +
          '<span class="mt-opt-foot"><span>' + counts[i] + '표</span>' + (mine ? '<span class="mt-opt-mine">✓ 내 선택</span>' : '') + '</span>' +
          '</button>';
      }
    });
    h += '</div><div class="mt-poll-foot">';
    if (closed) h += '<div class="mt-poll-note closed">⏱ 마감된 투표예요 · 결과만 볼 수 있어요</div>';
    else if (voted) h += '<button type="button" class="mt-poll-btn" data-unvote="' + esc(m.id) + '">↩ 투표 취소/변경</button>';
    else h += '<div class="mt-poll-note">선택지를 누르면 바로 투표돼요' + (p.multi ? ' · 여러 개 선택 가능' : '') + '</div>';
    h += '</div></div>';
    return h;
  }

  function msgHTML(m) {
    var mine = m.authorId === S.me.id;
    var attrs = 'class="mt-msg ' + (mine ? 'me' : 'other') + '" data-mid="' + esc(m.id) + '" id="msg-' + esc(m.id) + '"';
    if (m.deleted) {
      return '<article ' + attrs + '>' +
        (mine ? '' : avatarHTML(m.authorName)) +
        '<div class="mt-msg-col">' +
        (mine ? '' : whoHTML(m)) +
        '<div class="mt-bubble-wrap"><div class="mt-bubble mt-deleted">삭제된 메시지입니다.</div>' +
        '<span class="mt-time">' + fmtTime(m.ts) + '</span></div></div></article>';
    }
    var inner = '';
    if (m.replyTo) inner += quoteHTML(m.replyTo);
    if (m.poll) inner += pollHTML(m);
    if (m.image) inner += photoHTML(m);
    if (m.text) inner += '<div class="mt-text">' + esc(m.text) + '</div>';
    var bubbleCls = 'mt-bubble' + (m.poll ? ' mt-bubble-poll' : '') + (m.image && !m.poll ? ' mt-bubble-photo' : '');
    return '<article ' + attrs + '>' +
      (mine ? '' : avatarHTML(m.authorName)) +
      '<div class="mt-msg-col">' +
      (mine ? '' : whoHTML(m)) +
      '<div class="mt-bubble-wrap"><div class="' + bubbleCls + '">' + inner + '</div>' +
      '<span class="mt-time">' + fmtTime(m.ts) + '</span>' +
      '<button type="button" class="mt-more" data-more="' + esc(m.id) + '" aria-label="메시지 메뉴 열기">⋯</button>' +
      '</div>' +
      reactionsHTML(m) +
      '</div></article>';
  }

  function renderMessages(opts) {
    opts = opts || {};
    var box = $('msgs');
    var prevTop = box.scrollTop;
    var q = searchQuery;
    var items = [];
    S.messages.forEach(function (m) {
      var mine = m.authorId === S.me.id;
      if (!mine && S.blocked.indexOf(m.authorId) >= 0) return;
      var rep = m.reportedBy || [];
      var reportedByMe = !m.deleted && rep.indexOf(S.me.id) >= 0;
      var autoBlind = !m.deleted && !reportedByMe && rep.length >= REPORT_BLIND_AT;
      if (reportedByMe || autoBlind) {
        if (!q) items.push({ m: m, hidden: true, auto: autoBlind });
        return;
      }
      if (q && !matchesQuery(m, q)) return;
      items.push({ m: m, hidden: false });
    });
    var shown = 0;
    items.forEach(function (it) { if (!it.hidden) shown++; });
    $('searchCount').textContent = q ? (shown + '개') : '';

    var html = '';
    if (S.blocked.length) {
      html += '<div class="mt-sysrow"><button type="button" data-open="blocked">🚫 차단한 사용자 ' + S.blocked.length + '명의 메시지는 숨겨져 있어요 · 관리</button></div>';
    }
    var lastDate = null;
    items.forEach(function (it) {
      var m = it.m;
      var dk = dateKey(m.ts);
      if (dk !== lastDate) {
        html += '<div class="mt-date"><span class="mt-date-lb">' + fmtDateDivider(m.ts) + '</span></div>';
        lastDate = dk;
      }
      if (it.hidden) {
        html += '<div class="mt-sysrow"><span>' + (it.auto ? '🚨 신고가 누적되어 자동으로 숨김 처리된 메시지예요 (관리자 확인 대기)' : '🚨 신고한 메시지가 숨겨졌어요') + '</span></div>';
        return;
      }
      html += msgHTML(m);
    });
    if (!items.length) {
      html += q
        ? '<div class="mt-empty"><div class="mt-empty-ico">🔎</div><strong>검색 결과가 없어요</strong><p>다른 단어로 검색해 보세요.</p></div>'
        : '<div class="mt-empty"><div class="mt-empty-ico">💬</div><strong>아직 대화가 없어요</strong><p>첫 인사를 건네 보세요. 아래 ＋ 버튼으로 사진 1장이나 투표도 올릴 수 있어요.</p></div>';
    }
    box.innerHTML = html;
    if (opts.toBottom) box.scrollTop = box.scrollHeight;
    else if (opts.top) box.scrollTop = 0;
    else box.scrollTop = prevTop;
  }

  function scrollToBottom() { var box = $('msgs'); box.scrollTop = box.scrollHeight; }

  /* ======================================================================
     메시지 보내기 · 사진 첨부 · 동영상 차단
     ====================================================================== */
  function onSend() {
    var el = $('input');
    var text = String(el.value || '').trim();
    if (!text && !pendingPhoto) { toast('메시지를 입력해 주세요.'); return; }
    if (text.length > 1000) text = text.slice(0, 1000);
    if (text) {
      var fres = runFilter(text, '메시지 전송');
      if (!fres.ok) { showModBan(fres); return; }
    }
    hideModBan();
    var m = {
      id: uid('m'), authorId: S.me.id, authorName: S.me.name, authorRole: S.me.role,
      ts: Date.now(), text: text, image: null, poll: null, replyTo: null, reactions: {}
    };
    if (pendingPhoto) { m.image = pendingPhoto.dataUrl; m.imageW = pendingPhoto.w; m.imageH = pendingPhoto.h; }
    if (replyTargetId) {
      var rt = findMsg(replyTargetId);
      if (rt && !rt.deleted) m.replyTo = replySnapshot(rt);
    }
    S.messages.push(m);
    el.value = ''; autoGrow();
    pendingPhoto = null; replyTargetId = null;
    if (searchQuery) {
      searchQuery = ''; $('searchInput').value = ''; $('searchBar').hidden = true; $('searchCount').textContent = '';
    }
    save();
    renderRoom({ toBottom: true });
  }

  function onInputKey(e) {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      var coarse = false;
      try { coarse = window.matchMedia('(pointer: coarse)').matches; } catch (err) {}
      if (!coarse) { e.preventDefault(); onSend(); }
    }
  }

  function compressPhoto(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        try {
          var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
          if (!w || !h) { URL.revokeObjectURL(url); reject(new Error('no-size')); return; }
          var max = CFG.maxPhotoSide || 960;
          var sc = Math.min(1, max / Math.max(w, h));
          var cw = Math.max(1, Math.round(w * sc)), ch = Math.max(1, Math.round(h * sc));
          var c = document.createElement('canvas');
          c.width = cw; c.height = ch;
          var ctx = c.getContext('2d');
          ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, cw, ch);
          ctx.drawImage(img, 0, 0, cw, ch);
          var data = c.toDataURL('image/jpeg', CFG.jpegQuality || 0.75);
          URL.revokeObjectURL(url);
          resolve({ dataUrl: data, w: cw, h: ch });
        } catch (err) { URL.revokeObjectURL(url); reject(err); }
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('decode')); };
      img.src = url;
    });
  }

  function onFileChange(e) {
    var files = e.target.files;
    if (!files || !files.length) return;
    var list = Array.prototype.slice.call(files);
    var f = list[0];
    var name = String(f.name || '').toLowerCase();
    var type = String(f.type || '').toLowerCase();
    var isVideo = type.indexOf('video/') === 0 || VIDEO_EXT.test(name);
    if (isVideo) {
      toast('동영상은 올릴 수 없어요. 사진 1장만 첨부할 수 있어요.');
      e.target.value = '';
      return;
    }
    if (type && type.indexOf('image/') !== 0) {
      toast('사진 파일만 첨부할 수 있어요. 동영상은 올릴 수 없어요.');
      e.target.value = '';
      return;
    }
    if (list.length > 1) {
      toast('사진은 1장만 첨부할 수 있어요. 첫 번째 사진만 사용할게요.');
    }
    var input = e.target;
    compressPhoto(f).then(function (res) {
      pendingPhoto = res;
      renderAttach();
      toast('사진 1장을 첨부했어요. (' + res.w + '×' + res.h + ' JPEG)');
    }).catch(function () {
      toast('사진을 불러오지 못했어요. 다른 사진으로 다시 시도해 주세요.');
    });
    e.target.value = '';
  }

  /* ======================================================================
     공감 반응 · 투표 · 공지 · 삭제 · 신고 · 차단
     ====================================================================== */
  function toggleReaction(id, emoji, fromSheet) {
    var m = findMsg(id);
    if (!m || m.deleted) return;
    m.reactions = m.reactions || {};
    var arr = (m.reactions[emoji] || []).slice();
    var i = arr.indexOf(S.me.id);
    if (i >= 0) arr.splice(i, 1); else arr.push(S.me.id);
    if (arr.length) m.reactions[emoji] = arr; else delete m.reactions[emoji];
    save();
    renderMessages({});
    if (fromSheet && sheetType === 'msg' && sheetMsgId === id) openMsgSheet(id);
  }

  function castVote(pollMsgId, idx) {
    var m = findMsg(pollMsgId);
    if (!m || !m.poll) return;
    var p = m.poll;
    if (p.closesAt && p.closesAt <= Date.now()) { toast('마감된 투표예요. 결과만 볼 수 있어요.'); return; }
    if (idx < 0 || idx >= p.opts.length) return;
    p.votes = p.votes || {};
    var mine = (p.votes[S.me.id] || []).slice();
    var pos = mine.indexOf(idx);
    if (p.multi) {
      if (pos >= 0) mine.splice(pos, 1); else mine.push(idx);
      mine.sort(function (a, b) { return a - b; });
    } else {
      if (pos >= 0) return; // 이미 내가 고른 선택지
      mine = [idx];
    }
    if (mine.length) p.votes[S.me.id] = mine; else delete p.votes[S.me.id];
    save();
    renderMessages({});
  }

  function unvote(pollMsgId) {
    var m = findMsg(pollMsgId);
    if (!m || !m.poll) return;
    if (m.poll.votes) delete m.poll.votes[S.me.id];
    save();
    renderMessages({});
    toast('투표를 취소했어요. 다시 선택할 수 있어요.');
  }

  function togglePin(id) {
    if (S.noticeId === id) {
      S.noticeId = null;
      toast('공지 고정을 해제했어요.');
    } else {
      S.noticeId = id; S.noticeCollapsed = false;
      toast('공지로 고정했어요. 방 위쪽에 표시돼요.');
    }
    save(); closeSheet(); renderRoom({});
  }

  function deleteMsg(id) {
    var m = findMsg(id);
    if (!m || m.authorId !== S.me.id) return;
    m.deleted = true; m.text = ''; m.image = null; delete m.imageW; delete m.imageH;
    m.poll = null; m.replyTo = null; m.reactions = {};
    if (S.noticeId === id) S.noticeId = null;
    if (replyTargetId === id) replyTargetId = null;
    save(); closeSheet(); renderRoom({});
    toast('메시지를 삭제했어요.');
  }

  function doReport() {
    var m = sheetMsgId ? findMsg(sheetMsgId) : null;
    if (!m) return;
    if (!reportReason) { toast('신고 사유를 선택해 주세요.'); return; }
    m.reportedBy = m.reportedBy || [];
    if (m.reportedBy.indexOf(S.me.id) < 0) m.reportedBy.push(S.me.id);
    save(); closeSheet(); renderRoom({});
    toast('신고 접수되어 숨김 처리했어요.');
  }

  function blockAuthor(msgId) {
    var m = findMsg(msgId);
    if (!m) return;
    var who = memberById(m.authorId);
    if (S.blocked.indexOf(m.authorId) < 0) S.blocked.push(m.authorId);
    save(); closeSheet(); renderRoom({});
    toast(who.name + '님을 차단했어요. 설정 > 차단 관리에서 해제할 수 있어요.');
  }

  function unblockAuthor(authorId) {
    S.blocked = S.blocked.filter(function (x) { return x !== authorId; });
    save(); renderRoom({});
  }

  function jumpToQuote(id) {
    var el = document.getElementById('msg-' + id);
    if (!el || !$('msgs').contains(el)) { toast('원문 메시지를 찾을 수 없어요. 검색 중이거나 삭제된 메시지예요.'); return; }
    try { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) { el.scrollIntoView(); }
    el.classList.remove('mt-flash');
    void el.offsetWidth;
    el.classList.add('mt-flash');
    setTimeout(function () { el.classList.remove('mt-flash'); }, 1900);
  }

  /* ======================================================================
     시트(모달) 공통
     ====================================================================== */
  function openSheet(html) {
    var sh = $('mtSheet');
    sh.innerHTML = html;
    $('mtOverlay').hidden = false;
    sh.scrollTop = 0;
  }
  function closeSheet() {
    $('mtOverlay').hidden = true;
    $('mtSheet').innerHTML = '';
    sheetType = null; sheetMsgId = null; reportReason = null;
  }
  function sheetHead(title, withClose) {
    return '<div class="mt-sheet-head"><strong class="mt-sheet-title" id="mtSheetTitle">' + title + '</strong>' +
      (withClose === false ? '' : '<button type="button" class="mt-x" data-sheet-close aria-label="닫기">✕</button>') + '</div>';
  }
  var GRIP = '<div class="mt-sheet-grip" aria-hidden="true"></div>';

  function openMsgSheet(id) {
    var m = findMsg(id);
    if (!m || m.deleted) return;
    sheetType = 'msg'; sheetMsgId = id;
    var mine = m.authorId === S.me.id;
    var rs = m.reactions || {};
    var rbtns = EMOJIS.map(function (e) {
      var arr = rs[e] || [], on = arr.indexOf(S.me.id) >= 0;
      return '<button type="button" class="mt-rbtn' + (on ? ' on' : '') + '" data-sheet-react="' + e + '" aria-pressed="' + (on ? 'true' : 'false') + '">' +
        '<span class="mt-rbtn-e">' + e + '</span>' + (arr.length ? '<span class="mt-rbtn-c">' + arr.length + '</span>' : '') + '</button>';
    }).join('');
    var acts = '';
    acts += '<button type="button" class="mt-act" data-sheet-act="reply"><span>↩</span> 답장하기</button>';
    acts += '<button type="button" class="mt-act" data-sheet-act="pin"><span>📌</span> ' + (S.noticeId === id ? '공지 고정 해제' : '공지로 고정') + '</button>';
    if (mine) {
      acts += '<button type="button" class="mt-act danger" data-sheet-act="delete"><span>🗑</span> 메시지 삭제</button>';
    } else {
      var blocked = S.blocked.indexOf(m.authorId) >= 0;
      acts += '<button type="button" class="mt-act danger" data-sheet-act="report"><span>🚨</span> 신고하기</button>';
      acts += '<button type="button" class="mt-act danger" data-sheet-act="' + (blocked ? 'unblock' : 'block') + '"><span>🚫</span> ' + (blocked ? '차단 해제' : '작성자 차단') + '</button>';
    }
    var who = (m.authorRole ? m.authorRole + ' ' : '') + m.authorName;
    var html = GRIP +
      '<div class="mt-sheet-head">' + avatarHTML(m.authorName, true) +
      '<div class="mt-sheet-who"><strong id="mtSheetTitle">' + esc(who) + '</strong><span>' + fmtTime(m.ts) + '</span></div>' +
      '<button type="button" class="mt-x" data-sheet-close aria-label="닫기">✕</button></div>' +
      '<div class="mt-sheet-lb">공감 이모지</div><div class="mt-rbtns">' + rbtns + '</div>' +
      '<div class="mt-acts">' + acts + '</div>';
    openSheet(html);
  }

  function openReportSheet(id) {
    var m = findMsg(id);
    if (!m) return;
    sheetType = 'report'; sheetMsgId = id; reportReason = null;
    var opts = REPORT_REASONS.map(function (r) {
      return '<label class="mt-radio"><input type="radio" name="mtReportReason" value="' + esc(r) + '" data-report-reason><span>' + esc(r) + '</span></label>';
    }).join('');
    var html = GRIP + sheetHead('🚨 신고하기') +
      '<p class="mt-sheet-desc">신고한 메시지는 내 화면에서 바로 숨겨져요. 어떤 점이 문제인지 알려 주세요.</p>' +
      '<div class="mt-radios">' + opts + '</div>' +
      '<div class="mt-sheet-btns"><button type="button" class="mt-btn ghost" data-sheet-close>취소</button>' +
      '<button type="button" class="mt-btn danger" id="btnReportSend" disabled>신고하고 숨기기</button></div>';
    openSheet(html);
  }

  function openPlusSheet() {
    sheetType = 'plus';
    var html = GRIP + sheetHead('무엇을 올릴까요?') +
      '<div class="mt-acts">' +
      '<button type="button" class="mt-act" data-sheet-act="pick-photo"><span>📷</span><span class="mt-act-t"><b>사진 1장 올리기</b><em>사진 1장만 첨부할 수 있어요 · 동영상은 올릴 수 없어요</em></span></button>' +
      '<button type="button" class="mt-act" data-sheet-act="open-poll"><span>📊</span><span class="mt-act-t"><b>투표 올리기</b><em>질문과 선택지로 모임 의견을 모아요</em></span></button>' +
      '</div>';
    openSheet(html);
  }

  /* ---------- 투표 만들기 ---------- */
  function openPollSheet() {
    sheetType = 'poll';
    pollDraft = { opts: ['', ''], multi: false };
    var html = GRIP + sheetHead('📊 투표 만들기') +
      '<div class="mt-modban" id="pollModBan" hidden role="alert"><div class="mt-modban-ico" aria-hidden="true">🚫</div>' +
      '<div class="mt-modban-txt"><strong id="pollModBanTxt"></strong><span id="pollModBanWhy"></span></div>' +
      '<button type="button" class="mt-modban-x" data-ban-close aria-label="안내 닫기">✕</button></div>' +
      '<label class="mt-fld-lb" for="pollQ">질문 <span class="req">*</span></label>' +
      '<input id="pollQ" class="mt-fld" type="text" maxlength="120" placeholder="예) 이번 모임 뒤 2차 장소는 어디로 할까요?" autocomplete="off">' +
      '<div class="mt-fld-lb-row"><span class="mt-fld-lb">선택지 <span class="req">*</span> (2~5개)</span><span class="mt-fld-hint" id="pollOptCount">2 / 5</span></div>' +
      '<div id="pollOpts" class="mt-polls-opts"></div>' +
      '<button type="button" class="mt-addopt" id="btnAddOpt">＋ 선택지 추가</button>' +
      '<div class="mt-two">' +
      '<div><label class="mt-fld-lb" for="pollDur">마감 기간</label>' +
      '<select id="pollDur" class="mt-fld"><option value="none">제한 없음</option><option value="1">1일</option><option value="3">3일</option><option value="7">7일</option></select></div>' +
      '<div><span class="mt-fld-lb">선택 방식</span>' +
      '<div class="mt-seg" role="group" aria-label="선택 방식">' +
      '<button type="button" class="mt-seg-btn on" data-poll-multi="0" aria-pressed="true">단일 선택</button>' +
      '<button type="button" class="mt-seg-btn" data-poll-multi="1" aria-pressed="false">복수 선택</button>' +
      '</div></div></div>' +
      '<div class="mt-sheet-btns"><button type="button" class="mt-btn ghost" data-sheet-close>취소</button>' +
      '<button type="button" class="mt-btn primary" id="btnPollPost">투표 올리기</button></div>';
    openSheet(html);
    renderPollOptInputs();
  }

  function renderPollOptInputs() {
    var box = $('pollOpts');
    if (!box || !pollDraft) return;
    box.innerHTML = pollDraft.opts.map(function (v, i) {
      return '<div class="mt-optrow"><span class="mt-optrow-n">' + (i + 1) + '</span>' +
        '<input class="mt-fld" type="text" maxlength="40" data-poll-opt="' + i + '" placeholder="선택지 ' + (i + 1) + '" value="' + esc(v) + '" autocomplete="off">' +
        '<button type="button" class="mt-optrow-x" data-poll-opt-del="' + i + '" aria-label="선택지 ' + (i + 1) + ' 삭제">✕</button></div>';
    }).join('');
    $('pollOptCount').textContent = pollDraft.opts.length + ' / 5';
    var add = $('btnAddOpt');
    if (add) add.disabled = pollDraft.opts.length >= 5;
    updateSeg();
  }
  function updateSeg() {
    var btns = document.querySelectorAll('#mtSheet [data-poll-multi]');
    for (var i = 0; i < btns.length; i++) {
      var on = (btns[i].getAttribute('data-poll-multi') === '1') === !!pollDraft.multi;
      btns[i].classList.toggle('on', on);
      btns[i].setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  }
  function addPollOpt() {
    if (!pollDraft) return;
    if (pollDraft.opts.length >= 5) { toast('선택지는 최대 5개까지 만들 수 있어요.'); return; }
    pollDraft.opts.push('');
    renderPollOptInputs();
    var inputs = document.querySelectorAll('#mtSheet [data-poll-opt]');
    if (inputs.length) inputs[inputs.length - 1].focus();
  }
  function removePollOpt(i) {
    if (!pollDraft) return;
    if (pollDraft.opts.length <= 2) { toast('선택지는 2개 이상이어야 해요.'); return; }
    pollDraft.opts.splice(i, 1);
    renderPollOptInputs();
  }
  function postPoll() {
    if (!pollDraft) return;
    var q = String($('pollQ').value || '').trim();
    if (!q) { toast('투표 질문을 입력해 주세요.'); $('pollQ').focus(); return; }
    var opts = pollDraft.opts.map(function (s) { return String(s || '').trim(); }).filter(function (s) { return s.length > 0; });
    if (opts.length < 2) { toast('선택지를 2개 이상 입력해 주세요.'); return; }
    var uniq = {};
    for (var i = 0; i < opts.length; i++) {
      var k = opts[i].replace(/\s+/g, ' ').toLowerCase();
      if (uniq[k]) { toast('같은 선택지가 두 번 들어 있어요. 다르게 적어 주세요.'); return; }
      uniq[k] = 1;
    }
    var qres = runFilter(q, '투표 만들기');
    if (!qres.ok) { showPollBan(qres); return; }
    for (var oi = 0; oi < opts.length; oi++) {
      var ores = runFilter(opts[oi], '투표 만들기');
      if (!ores.ok) { showPollBan(ores); return; }
    }
    var dur = $('pollDur').value || 'none';
    var addMs = dur === '1' ? DAY : dur === '3' ? 3 * DAY : dur === '7' ? 7 * DAY : 0;
    var now = Date.now();
    var m = {
      id: uid('m'), authorId: S.me.id, authorName: S.me.name, authorRole: S.me.role,
      ts: now, text: '', image: null, replyTo: null, reactions: {},
      poll: { q: q, opts: opts, multi: !!pollDraft.multi, createdAt: now, closesAt: addMs ? now + addMs : null, votes: {} }
    };
    if (replyTargetId) {
      var rt = findMsg(replyTargetId);
      if (rt && !rt.deleted) m.replyTo = replySnapshot(rt);
    }
    S.messages.push(m);
    replyTargetId = null;
    if (searchQuery) { searchQuery = ''; $('searchInput').value = ''; $('searchBar').hidden = true; $('searchCount').textContent = ''; }
    save(); closeSheet(); renderRoom({ toBottom: true });
    toast('투표를 올렸어요.');
  }

  /* ---------- 설정 · 차단 관리 · 약관 · 멤버 ---------- */
  function openSettingsSheet() {
    sheetType = 'settings';
    var roleOpts = CFG.roles.map(function (r) {
      return '<option value="' + esc(r) + '"' + (r === S.me.role ? ' selected' : '') + '>' + esc(r) + '</option>';
    }).join('');
    var html = GRIP + sheetHead('⚙️ 설정') +
      '<div class="mt-filtercard">' +
      '<div class="mt-filterhead"><span>🛡️ 자동 차단 필터</span><em class="mt-on">ON</em></div>' +
      '<p>메시지 전송·투표 만들기·닉네임 변경을 등록 전에 즉시 검사해 욕설·비방·유해·개인정보가 들어 있으면 차단해요.</p>' +
      '<p>같은 메시지에 신고가 ' + REPORT_BLIND_AT + '건 이상 누적되면 자동으로 숨김(블라인드) 처리돼요.</p>' +
      '<p class="mt-filternote">자동 금칙어 필터로 등록 전 즉시 차단하며, 문맥상 교묘한 비방은 서버 연결 후 AI 심사·관리자 확인으로 보완할 수 있습니다.</p>' +
      '</div>' +
      '<div class="mt-modban" id="setModBan" hidden role="alert"><div class="mt-modban-ico" aria-hidden="true">🚫</div>' +
      '<div class="mt-modban-txt"><strong id="setModBanTxt"></strong><span id="setModBanWhy"></span></div>' +
      '<button type="button" class="mt-modban-x" data-ban-close aria-label="안내 닫기">✕</button></div>' +
      '<div class="mt-blockrow">' + avatarHTML(S.me.name, true) +
      '<div class="mt-blockwho"><strong>' + esc(S.me.name) + ' <span class="mt-tag me">나</span></strong><span>' + esc(S.me.role) + '</span></div></div>' +
      '<label class="mt-fld-lb" for="setName">내 이름(닉네임)</label>' +
      '<input id="setName" class="mt-fld" type="text" maxlength="12" value="' + esc(S.me.name) + '" autocomplete="off">' +
      '<label class="mt-fld-lb" for="setRole">직책</label>' +
      '<select id="setRole" class="mt-fld">' + roleOpts + '</select>' +
      '<button type="button" class="mt-btn primary" id="btnSaveMe" style="margin-top:12px">내 정보 저장</button>' +
      '<div class="mt-list">' +
      '<button type="button" class="mt-listrow" data-open="words"><span>🛡️</span><span>추가 금칙어 관리</span><em>' + (S.customWords || []).length + '개</em><span class="mt-arr">›</span></button>' +
      '<button type="button" class="mt-listrow" data-open="log"><span>📋</span><span>차단 기록</span><em>' + (S.blockedLog || []).length + '건</em><span class="mt-arr">›</span></button>' +
      '<button type="button" class="mt-listrow" data-open="blocked"><span>🚫</span><span>차단 관리</span><em>' + S.blocked.length + '명</em><span class="mt-arr">›</span></button>' +
      '<button type="button" class="mt-listrow" data-open="terms"><span>📄</span><span>커뮤니티 이용약관</span><span class="mt-arr">›</span></button>' +
      '</div>' +
      (CFG.testMode ? '<button type="button" class="mt-btn ghost" id="btnReseed" style="width:100%;margin-top:10px">↺ 샘플 대화 처음 상태로 되돌리기</button>' : '') +
      '<p class="mt-about">광고·쇼핑·포인트 없이 오직 소통만 담았습니다.<br>사진은 1장만 · 동영상은 올릴 수 없어요.<br>대화는 이 기기 브라우저에만 저장됩니다.</p>';
    openSheet(html);
  }

  function saveMe() {
    var name = String($('setName').value || '').trim().replace(/\s+/g, ' ');
    if (!name) { toast('이름을 입력해 주세요.'); return; }
    if (name.length > 12) { toast('이름은 12자 이내로 입력해 주세요.'); return; }
    var nres = runFilter(name, '닉네임 변경');
    if (!nres.ok) { showSheetBan('setModBan', 'setModBanWhy', 'setModBanTxt', nres); $('setName').focus(); return; }
    var role = $('setRole').value || CFG.defaultRole;
    S.me.name = name; S.me.role = role;
    S.messages.forEach(function (m) { if (m.authorId === S.me.id) { m.authorName = name; m.authorRole = role; } });
    save(); closeSheet(); renderRoom({});
    toast('내 정보를 저장했어요.');
  }

  function openBlockedSheet() {
    sheetType = 'blocked';
    var items = S.blocked.map(function (id) {
      var u = memberById(id);
      return '<div class="mt-blockrow">' + avatarHTML(u.name, true) +
        '<div class="mt-blockwho"><strong>' + esc(u.name) + '</strong><span>' + esc(u.role || '') + '</span></div>' +
        '<button type="button" class="mt-btn ghost small" data-unblock="' + esc(id) + '">차단 해제</button></div>';
    }).join('');
    var html = GRIP + sheetHead('🚫 차단 관리') +
      '<p class="mt-sheet-desc">차단한 사람의 메시지는 내 화면에 보이지 않아요.</p>' +
      (items || '<div class="mt-empty sm"><div class="mt-empty-ico">🙂</div><strong>차단한 사용자가 없어요</strong><p>메시지의 ⋯ 메뉴에서 작성자를 차단할 수 있어요.</p></div>') +
      '<div class="mt-sheet-btns"><button type="button" class="mt-btn ghost" data-open="settings">← 설정으로</button>' +
      '<button type="button" class="mt-btn primary" data-sheet-close>닫기</button></div>';
    openSheet(html);
  }

  function doUnblock(id) {
    unblockAuthor(id);
    toast('차단을 해제했어요.');
    openBlockedSheet();
  }

  /* ---------- 관리자 추가 금칙어 ---------- */
  function openWordsSheet() {
    sheetType = 'words';
    S.customWords = S.customWords || [];
    var words = S.customWords;
    var list = words.length
      ? words.map(function (w, i) {
          return '<div class="mt-wordrow"><span class="mt-word">' + esc(w) + '</span>' +
            '<button type="button" class="mt-worddel" data-word-del="' + i + '" aria-label="' + esc(w) + ' 삭제">✕ 삭제</button></div>';
        }).join('')
      : '<div class="mt-empty sm"><div class="mt-empty-ico">📝</div><strong>추가한 금칙어가 없어요</strong><p>모임에서 자주 보이는 비방어·광고 단어를 직접 추가해 보세요.</p></div>';
    var html = GRIP + sheetHead('🛡️ 추가 금칙어') +
      '<p class="mt-sheet-desc">모임 관리자가 직접 금칙어를 추가할 수 있어요. 추가한 단어가 들어가면 등록 전에 차단돼요.</p>' +
      '<div class="mt-wordadd"><input id="wordInput" class="mt-fld" type="text" maxlength="20" placeholder="금칙어 입력 (예: 특정 비방어·광고 단어)" autocomplete="off">' +
      '<button type="button" class="mt-btn primary small" id="btnAddWord">추가</button></div>' +
      '<div class="mt-sheet-lb" style="margin-top:12px">추가한 금칙어 ' + words.length + '개</div>' +
      '<div class="mt-wordlist">' + list + '</div>' +
      '<div class="mt-sheet-btns"><button type="button" class="mt-btn ghost" data-open="settings">← 설정으로</button>' +
      '<button type="button" class="mt-btn primary" data-sheet-close>닫기</button></div>';
    openSheet(html);
  }
  function addCustomWord() {
    var el = $('wordInput');
    if (!el) return;
    var w = String(el.value || '').trim().replace(/\s+/g, ' ');
    if (!w) { toast('추가할 금칙어를 입력해 주세요.'); el.focus(); return; }
    if (w.length > 20) w = w.slice(0, 20);
    S.customWords = S.customWords || [];
    var key = MOD.compact(MOD.normalize(w));
    if (!key) { toast('글자나 숫자가 들어간 단어로 입력해 주세요.'); el.focus(); return; }
    for (var i = 0; i < S.customWords.length; i++) {
      if (MOD.compact(MOD.normalize(S.customWords[i])) === key) { toast('이미 추가된 금칙어예요.'); return; }
    }
    S.customWords.push(w);
    save();
    openWordsSheet();
    toast('금칙어 “' + w + '”를 추가했어요.');
  }
  function removeCustomWord(i) {
    if (!S.customWords || i < 0 || i >= S.customWords.length) return;
    var w = S.customWords[i];
    S.customWords.splice(i, 1);
    save();
    openWordsSheet();
    toast('금칙어 “' + w + '”를 삭제했어요.');
  }

  /* ---------- 차단 기록 ---------- */
  function openBlockedLogSheet() {
    sheetType = 'log';
    var log = S.blockedLog || [];
    var rows = log.length ? log.map(function (e) {
      var d = new Date(e.ts);
      var when = (d.getMonth() + 1) + '월 ' + d.getDate() + '일 ' + fmtTime(e.ts);
      var why = (e.categories || []).join(', ') + (e.word ? ' · 감지: ' + e.word : '');
      return '<div class="mt-logrow"><div class="mt-logtop"><strong>' + esc(e.where) + '</strong><span>' + esc(when) + '</span></div>' +
        '<div class="mt-logtxt">“' + esc(e.text || '') + '”</div>' +
        '<div class="mt-logwhy">' + esc(why) + '</div></div>';
    }).join('') : '<div class="mt-empty sm"><div class="mt-empty-ico">🧾</div><strong>차단 기록이 없어요</strong><p>부적절한 표현으로 차단된 내역이 여기에 기록돼요.</p></div>';
    var html = GRIP + sheetHead('📋 차단 기록') +
      '<p class="mt-sheet-desc">등록 전에 자동 차단된 내역이에요. 최근 50건까지 이 기기에만 저장돼요.</p>' +
      '<div class="mt-loglist">' + rows + '</div>' +
      '<div class="mt-sheet-btns">' + (log.length ? '<button type="button" class="mt-btn ghost" id="btnClearLog">기록 비우기</button>' : '') +
      '<button type="button" class="mt-btn primary" data-sheet-close>닫기</button></div>';
    openSheet(html);
  }
  function clearBlockedLog() {
    S.blockedLog = [];
    save();
    openBlockedLogSheet();
    toast('차단 기록을 비웠어요.');
  }

  function openTermsSheet() {
    sheetType = 'terms';
    $('mtGate').hidden = $('mtGate').hidden; // no-op
    var html = GRIP + sheetHead('📄 커뮤니티 이용약관') +
      '<div class="mt-terms" id="termsBody">' + TERMS_HTML + '</div>' +
      '<div class="mt-sheet-btns"><button type="button" class="mt-btn primary" data-sheet-close>확인</button></div>';
    openSheet(html);
  }

  function openMembersSheet() {
    sheetType = 'members';
    var map = {};
    S.messages.forEach(function (m) {
      if (m.authorId === S.me.id) return;
      if (!map[m.authorId]) map[m.authorId] = { id: m.authorId, name: m.authorName, role: m.authorRole || '', count: 0 };
      map[m.authorId].count++;
    });
    var arr = Object.keys(map).map(function (k) { return map[k]; });
    arr.sort(function (a, b) { return b.count - a.count; });
    var rows = '<div class="mt-blockrow">' + avatarHTML(S.me.name) +
      '<div class="mt-blockwho"><strong>' + esc(S.me.name) + ' <span class="mt-tag me">나</span></strong><span>' + esc(S.me.role) + '</span></div></div>' +
      arr.map(function (u) {
        var blk = S.blocked.indexOf(u.id) >= 0 ? ' <span class="mt-tag blk">차단됨</span>' : '';
        return '<div class="mt-blockrow">' + avatarHTML(u.name) +
          '<div class="mt-blockwho"><strong>' + esc(u.name) + blk + '</strong><span>' + esc(u.role) + ' · 메시지 ' + u.count + '개</span></div></div>';
      }).join('');
    var html = GRIP + sheetHead('👥 함께하는 사람 ' + (arr.length + 1) + '명') +
      '<div class="mt-list" style="margin-top:2px">' + rows + '</div>' +
      '<div class="mt-sheet-btns"><button type="button" class="mt-btn primary" data-sheet-close>확인</button></div>';
    openSheet(html);
  }

  function openByName(name) {
    if (name === 'blocked') openBlockedSheet();
    else if (name === 'terms') openTermsSheet();
    else if (name === 'settings') openSettingsSheet();
    else if (name === 'members') openMembersSheet();
    else if (name === 'words') openWordsSheet();
    else if (name === 'log') openBlockedLogSheet();
  }

  function doSheetAct(act) {
    switch (act) {
      case 'reply': { var id = sheetMsgId; closeSheet(); setReply(id); break; }
      case 'pin': togglePin(sheetMsgId); break;
      case 'delete': deleteMsg(sheetMsgId); break;
      case 'report': openReportSheet(sheetMsgId); break;
      case 'block': blockAuthor(sheetMsgId); break;
      case 'unblock': { var mm = sheetMsgId ? findMsg(sheetMsgId) : null; closeSheet(); if (mm) { unblockAuthor(mm.authorId); toast('차단을 해제했어요.'); } break; }
      case 'pick-photo': closeSheet(); try { $('filePhoto').click(); } catch (e) {} break;
      case 'open-poll': openPollSheet(); break;
    }
  }

  function doReseed() {
    var me = S.me, agreed = S.agreed, customWords = S.customWords || [];
    S = defaultState(); S.me = me; S.agreed = agreed; S.customWords = customWords;
    sampleSeed(S);
    save(); closeSheet(); renderRoom({ toBottom: true });
    toast('샘플 대화를 처음 상태로 되돌렸어요.');
  }

  /* ---------- 사진 크게 보기 ---------- */
  function openViewer(id) {
    var m = findMsg(id);
    if (!m || !m.image) return;
    $('viewerImg').src = m.image;
    $('viewerImg').alt = m.authorName + '님이 올린 사진';
    var who = (m.authorRole ? m.authorRole + ' ' : '') + m.authorName;
    $('viewerCap').textContent = who + ' · ' + fmtTime(m.ts) + (m.text ? ' · ' + m.text : '');
    $('mtViewer').hidden = false;
  }
  function closeViewer() { $('mtViewer').hidden = true; $('viewerImg').removeAttribute('src'); }

  /* ---------- 검색 ---------- */
  function toggleSearch() {
    var bar = $('searchBar');
    if (bar.hidden) { bar.hidden = false; try { $('searchInput').focus(); } catch (e) {} }
    else closeSearch();
  }
  function closeSearch() {
    $('searchBar').hidden = true;
    $('searchInput').value = '';
    searchQuery = '';
    $('searchCount').textContent = '';
    renderMessages({});
  }
  function onSearchInput() {
    searchQuery = String($('searchInput').value || '').trim().toLowerCase();
    renderMessages({ top: true });
  }

  /* ======================================================================
     이벤트 연결
     ====================================================================== */
  function wire() {
    $('gateForm').addEventListener('submit', onGateSubmit);
    $('gateTerms').addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); openTermsSheet(); });
    $('gateName').addEventListener('input', function () { $('gateModBan').hidden = true; });
    $('gateModBanClose').addEventListener('click', function () { $('gateModBan').hidden = true; });
    $('modBanClose').addEventListener('click', hideModBan);

    $('btnMembers').addEventListener('click', openMembersSheet);
    $('btnSearch').addEventListener('click', toggleSearch);
    $('btnSearchClose').addEventListener('click', closeSearch);
    $('searchInput').addEventListener('input', onSearchInput);
    $('btnNotice').addEventListener('click', onNoticeBtn);
    $('noticeToggle').addEventListener('click', function () { S.noticeCollapsed = !S.noticeCollapsed; save(); renderNotice(); });
    $('btnSettings').addEventListener('click', openSettingsSheet);

    $('btnReplyCancel').addEventListener('click', function () { replyTargetId = null; renderReplyBar(); });
    $('btnAttachRemove').addEventListener('click', function () { pendingPhoto = null; renderAttach(); toast('첨부한 사진을 뺐어요.'); });
    $('btnPlus').addEventListener('click', openPlusSheet);
    $('btnSend').addEventListener('click', onSend);
    $('input').addEventListener('input', autoGrow);
    $('input').addEventListener('keydown', onInputKey);
    $('filePhoto').addEventListener('change', onFileChange);

    $('mtBackdrop').addEventListener('click', closeSheet);
    $('viewerClose').addEventListener('click', closeViewer);
    $('mtViewer').addEventListener('click', function (e) { if (e.target === $('mtViewer')) closeViewer(); });

    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      if (!$('mtViewer').hidden) { closeViewer(); return; }
      if (!$('mtOverlay').hidden) closeSheet();
    });

    /* 메시지 영역 클릭 위임 */
    $('msgs').addEventListener('click', function (e) {
      var t = e.target;
      var op = t.closest('[data-open]');
      if (op) { openByName(op.getAttribute('data-open')); return; }
      var q = t.closest('[data-quote]');
      if (q) { jumpToQuote(q.getAttribute('data-quote')); return; }
      var ph = t.closest('[data-photo]');
      if (ph) { openViewer(ph.getAttribute('data-photo')); return; }
      var rc = t.closest('[data-react]');
      if (rc) { toggleReaction(rc.getAttribute('data-mid'), rc.getAttribute('data-react'), false); return; }
      var uv = t.closest('[data-unvote]');
      if (uv) { unvote(uv.getAttribute('data-unvote')); return; }
      var vt = t.closest('[data-vote]');
      if (vt) {
        var card = vt.closest('[data-pollid]');
        if (card) castVote(card.getAttribute('data-pollid'), parseInt(vt.getAttribute('data-vote'), 10));
        return;
      }
      if (t.closest('.mt-poll')) return;
      var more = t.closest('[data-more]');
      if (more) { openMsgSheet(more.getAttribute('data-more')); return; }
      var row = t.closest('.mt-msg');
      if (row) {
        var id = row.getAttribute('data-mid');
        var msg = findMsg(id);
        if (msg && !msg.deleted) openMsgSheet(id);
      }
    });

    /* 시트 내부 클릭 위임 */
    $('mtSheet').addEventListener('click', function (e) {
      var t = e.target;
      if (t.closest('[data-sheet-close]')) { closeSheet(); return; }
      var bx = t.closest('[data-ban-close]');
      if (bx) { var bb = bx.closest('.mt-modban'); if (bb) bb.hidden = true; return; }
      var rb = t.closest('[data-sheet-react]');
      if (rb) { toggleReaction(sheetMsgId, rb.getAttribute('data-sheet-react'), true); return; }
      var act = t.closest('[data-sheet-act]');
      if (act) { doSheetAct(act.getAttribute('data-sheet-act')); return; }
      if (t.closest('#btnAddOpt')) { addPollOpt(); return; }
      if (t.closest('#btnAddWord')) { addCustomWord(); return; }
      var wd = t.closest('[data-word-del]');
      if (wd) { removeCustomWord(parseInt(wd.getAttribute('data-word-del'), 10)); return; }
      if (t.closest('#btnClearLog')) { clearBlockedLog(); return; }
      var del = t.closest('[data-poll-opt-del]');
      if (del) { removePollOpt(parseInt(del.getAttribute('data-poll-opt-del'), 10)); return; }
      var seg = t.closest('[data-poll-multi]');
      if (seg) { pollDraft.multi = seg.getAttribute('data-poll-multi') === '1'; updateSeg(); return; }
      if (t.closest('#btnPollPost')) { postPoll(); return; }
      if (t.closest('#btnSaveMe')) { saveMe(); return; }
      var ub = t.closest('[data-unblock]');
      if (ub) { doUnblock(ub.getAttribute('data-unblock')); return; }
      if (t.closest('#btnReseed')) { doReseed(); return; }
      if (t.closest('#btnReportSend')) { doReport(); return; }
      var op = t.closest('[data-open]');
      if (op) { openByName(op.getAttribute('data-open')); return; }
    });
    $('mtSheet').addEventListener('input', function (e) {
      var t = e.target;
      if (t && t.hasAttribute && t.hasAttribute('data-poll-opt') && pollDraft) {
        pollDraft.opts[parseInt(t.getAttribute('data-poll-opt'), 10)] = t.value;
      }
      if (t && t.id === 'pollQ') { var pb = $('pollModBan'); if (pb) pb.hidden = true; }
      if (t && t.id === 'setName') { var sb = $('setModBan'); if (sb) sb.hidden = true; }
    });
    $('mtSheet').addEventListener('change', function (e) {
      var t = e.target;
      if (t && t.hasAttribute && t.hasAttribute('data-report-reason')) {
        reportReason = t.value;
        var b = $('btnReportSend');
        if (b) b.disabled = !reportReason;
      }
    });
    $('mtSheet').addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' || !e.target) return;
      if (e.target.id === 'pollQ') { e.preventDefault(); return; }
      if (e.target.id === 'wordInput' || e.target.id === 'setName') { e.preventDefault(); if (e.target.id === 'wordInput') addCustomWord(); else saveMe(); }
    });
  }

  function prependTestbar() {
    var el = document.createElement('div');
    el.className = 'mt-testbar';
    el.innerHTML = '[테스트] 샘플 미리보기 방 · <a href="../">본판(빈 방) →</a>';
    var app = $('mtApp');
    app.insertBefore(el, app.firstChild);
  }

  /* ---------- 시작 ---------- */
  function init() {
    initState();
    resolveRoom();
    if (CFG.testMode) prependTestbar();
    renderGate();
    wire();
    autoGrow();
    if (S.me && S.agreed) {
      $('mtGate').hidden = true;
      $('mtRoom').hidden = false;
      renderRoom({ toBottom: true });
    } else {
      $('mtGate').hidden = false;
      $('mtRoom').hidden = true;
    }
  }

  window.MoimTalk = {
    config: CFG,
    setRoomName: function (n) {
      var v = String(n || '').trim().slice(0, 40);
      ROOM = v || CFG.roomName || '모임 소통방';
      document.title = ROOM + ' · 모임 소통방';
      if (!$('mtGate').hidden) $('gateTitle').textContent = ROOM;
      if (!$('mtRoom').hidden) renderRoom({});
    },
    reset: function () { try { localStorage.removeItem(CFG.storageKey); } catch (e) {} location.reload(); }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
