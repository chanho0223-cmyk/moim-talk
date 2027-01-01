/* ==========================================================================
   모임 소통방 — 자동 금칙어 필터 (moderation.js)
   등록 전(메시지 전송 · 투표 만들기 · 닉네임 변경)에 즉시 검사해
   욕설·비방·유해/스팸·개인정보 노출을 차단한다.

   window.MoimModeration.check(text, { customWords: [...] })
     -> { ok:true, categories:[], word:'' }
     -> { ok:false, categories:['욕설·비속어'], word:'씨발' }
   ========================================================================== */
(function (global) {
  'use strict';

  var CAT = {
    PROF: '욕설·비속어',
    INSULT: '비방·인신공격',
    HARM: '유해·스팸 내용',
    PRIV: '개인정보 노출 위험',
    CUSTOM: '관리자 금칙어'
  };

  var BLOCK_MESSAGE = '부적절한 표현(욕설·비방·유해 내용)이 포함되어 있어 등록할 수 없어요. 표현을 고친 뒤 다시 보내 주세요.';

  /* ---------- 기본 금칙어 목록 ---------- */
  var PROF_WORDS = [
    // 대표 욕설
    '시발', '씨발', '시팔', '씨팔', '시펄', '씨펄', '시벌', '씨벌', '시빨', '씨빨',
    'ㅅㅂ', 'ㅆㅂ', 'ㅅ발', 'ㅆ발',
    '병신', '벙신', '빙신', '병싄', 'ㅂㅅ', 'ㅄ',
    '지랄', '지럴', 'ㅈㄹ', '지랄맞',
    '개새끼', '개색기', '개새키', '개쌔끼', '개쉐이', 'ㄱㅅㄲ',
    '미친놈', '미친년', '미친넘', '미친새끼', 'ㅁㅊ놈', 'ㅁㅊㄴ',
    '좆', '좃', '좆같', '좃같', '좆나', '좆밥', '좆빠',
    '꺼져', 'ㄲㅈ',
    '죽어',
    '느금', '느금마', '엠창', '엄창',
    '씹새', '씹년', '씹놈', '씹창', '씹할', '씹팔',
    '개년', '개놈', '개같', '개지랄',
    '닥쳐', '아가리',
    '호로새끼', '호로자식', '후레자식', '호레자식', '잡놈', '상놈', '쌍놈', '쌍년', '개잡놈',
    '엿먹', '니미럴', '니미', '뒤져라', '뒤져버'
  ];

  var INSULT_WORDS = [
    '사기꾼', '도둑놈', '도둑년', '거지', '쓰레기', '폐급', '또라이', '돌아이',
    '멍청이', '멍청한놈', '멍청한인간', '대가리', '한심한놈', '한심한인간',
    'x신', '등신', '븅신', '빡대가리', '돌대가리', '양아치', '먹튀', '인간말종',
    '인간쓰레기', '찌질이', '찌질한', '개돼지', '얼간이', '모지리', '거지새끼', '거지년', '거지놈', '거지같'
  ];

  var HARM_WORDS = [
    '토토', '토토사이트', '사설토토', '불법토토', '바카라', '카지노', '온라인카지노',
    '도박사이트', '도박장', '불법도박', '야동', '성인사이트', '성인동영상', '성인방송',
    '포르노', '조건만남', '출장마사지', '출장안마', '고수익', '단기알바', '불법대출',
    '일수대출', '대출사이트', '먹튀사이트', '몰카', '야한영상', '야한사진'
  ];

  // 일상 단어와 겹쳐 오탐이 날 수 있는 단어의 예외 처리
  // after : 그 글자가 바로 뒤에 오면 정상 단어로 본다  (예: 시발점 · 쓰레기통 · 토토로 · 등신대)
  // before: 그 글자가 바로 앞에 오면 정상 표현으로 본다 (예: 그렇겠거지)
  // noDigit: 바로 앞이 숫자면 제외                       (예: 5개년 계획)
  var EXCEPT = {
    '시발': { after: '점역지' },
    '쓰레기': { after: '통봉분장차수' },
    '토토': { after: '로' },
    '등신': { after: '대' },
    '개년': { noDigit: true },
    '거지': { before: '겠었았였했' }
  };

  var URL_SPAM_KEYS = /toto|casino|baccara|bakar|porn|xnxx|adult|sex|avsee|loan|토토|카지노|바카라|먹튀|대출/;

  /* ---------- 정규화 도우미 ---------- */
  function normalize(raw) {
    var s = String(raw == null ? '' : raw);
    try { s = s.normalize('NFKC'); } catch (e) {}
    s = s.replace(/[\u200B-\u200D\uFEFF\u2060]/g, ''); // 보이지 않는 문자 제거
    return s.toLowerCase();
  }

  // 한글(음절·호환 자모) + 라틴 글자 + 숫자만 남긴다 → 점·공백·특수문자로 쪼갠 우회 표기를 붙여 준다
  function compact(s) {
    return String(s).replace(/[^\uAC00-\uD7A3\u3131-\u318E\u1100-\u11FFa-z0-9]/g, '');
  }

  /* 규칙 테이블 만들기 */
  var RULES = [];
  function addRules(list, cat) {
    for (var i = 0; i < list.length; i++) {
      var w = list[i];
      var cw = compact(normalize(w)) || w;
      var ex = EXCEPT[w] || {};
      RULES.push({ w: cw, c: cat, after: ex.after || '', before: ex.before || '', noDigit: !!ex.noDigit });
    }
  }
  addRules(PROF_WORDS, CAT.PROF);
  addRules(INSULT_WORDS, CAT.INSULT);
  addRules(HARM_WORDS, CAT.HARM);

  /* ---------- 주민등록번호 패턴 ---------- */
  var RRN_RE = /\d{6}\s?[-–—.]?\s?[1-4]\d{6}/g;
  function findRRN(text) {
    RRN_RE.lastIndex = 0;
    var m;
    while ((m = RRN_RE.exec(text))) {
      var s = m.index, e = s + m[0].length;
      var before = s > 0 ? text.charAt(s - 1) : '';
      var after = e < text.length ? text.charAt(e) : '';
      if (/\d/.test(before) || /\d/.test(after)) continue;
      return m[0];
    }
    return null;
  }
  function maskRRN(text) {
    return String(text || '').replace(/\d{6}\s?[-–—.]?\s?[1-4]\d{6}/g, '******-*******');
  }

  /* ---------- 한 토큰 검사 ---------- */
  function validAt(tok, idx, r) {
    if (r.noDigit && idx > 0 && /\d/.test(tok.charAt(idx - 1))) return false;
    var afterCh = tok.charAt(idx + r.w.length);
    if (r.after && afterCh && r.after.indexOf(afterCh) >= 0) return false;
    if (r.before && idx > 0 && r.before.indexOf(tok.charAt(idx - 1)) >= 0) return false;
    return true;
  }

  function scanToken(tok, boundaryOnly, hit) {
    if (!tok) return;
    for (var i = 0; i < RULES.length; i++) {
      var r = RULES[i];
      if (tok.length < r.w.length) continue;
      var from = 0;
      while (from <= tok.length - r.w.length) {
        var idx = tok.indexOf(r.w, from);
        if (idx < 0) break;
        if (boundaryOnly && idx !== 0) break;
        if (validAt(tok, idx, r)) { hit(r.c, r.w); return; }
        from = idx + 1;
      }
    }
  }

  /* ---------- 링크(스팸·불법 유도) 검사 ---------- */
  var URL_RE = /(?:https?:\/\/|www\.)[^\s]+|[a-z0-9-]+\.(?:com|net|org|xyz|top|vip|club|cc|io|me|shop|site|online|live|link|kr)(?:\/[^\s]*)?/g;
  function scanUrls(low, hit) {
    URL_RE.lastIndex = 0;
    var m;
    while ((m = URL_RE.exec(low))) {
      var u = m[0];
      if (URL_SPAM_KEYS.test(u)) hit(CAT.HARM, u.slice(0, 48));
    }
  }

  /* ---------- 메인 검사 ---------- */
  function check(raw, opts) {
    opts = opts || {};
    var text = String(raw == null ? '' : raw);
    var res = { ok: true, categories: [], word: '' };
    if (!text.trim()) return res;

    function hit(cat, word) {
      res.ok = false;
      if (res.categories.indexOf(cat) < 0) res.categories.push(cat);
      if (!res.word) res.word = word || '';
    }

    // 1) 주민등록번호 형태
    var rrn = findRRN(text);
    if (rrn) hit(CAT.PRIV, '주민등록번호 형태');

    // 2) 정규화 후 토큰(띄어쓰기 단위) + 인접 두 토큰 합치기(단, 합친 맨 앞에서 시작할 때만)
    var low = normalize(text);
    var tokens = low.split(/\s+/).filter(Boolean);
    var comp = tokens.map(compact);
    for (var i = 0; i < comp.length; i++) {
      scanToken(comp[i], false, hit);
      if (i + 1 < comp.length) scanToken(comp[i] + comp[i + 1], true, hit);
    }

    // 3) 스팸·불법 링크
    scanUrls(low, hit);

    // 4) 관리자 추가 금칙어 (띄어쓰기·특수문자를 지운 전체 문장에서 검사)
    var custom = opts.customWords || [];
    if (custom.length) {
      var whole = compact(low);
      for (var c = 0; c < custom.length; c++) {
        var cw = compact(normalize(custom[c]));
        if (cw && whole.indexOf(cw) >= 0) hit(CAT.CUSTOM, String(custom[c]).trim());
      }
    }
    return res;
  }

  function reasonText(res) {
    if (!res || res.ok) return '';
    var s = '사유: ' + res.categories.join(', ');
    if (res.word) s += ' · 감지된 표현: “' + res.word + '”';
    return s;
  }

  global.MoimModeration = {
    CATEGORIES: CAT,
    BLOCK_MESSAGE: BLOCK_MESSAGE,
    check: check,
    reasonText: reasonText,
    maskRRN: maskRRN,
    normalize: normalize,
    compact: compact,
    ruleCount: RULES.length
  };
})(window);
