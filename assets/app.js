'use strict';
/* =========================================================================
   FirstK v2.2 — assets/app.js
   Front-end bundle split out of the v2.1 single-file index.html (363 KB).
   Zero external CDN dependencies · zero alert/confirm/prompt · no build step.

   Modules
     01  Analytics & error monitor (FKAN) — opt-in free stack, anonymous local log
     02  i18n loader — assets/i18n.json (STR/LBL/SHT, 7 languages, ar = RTL)
     03  Core constants, helpers, state, time math
     04  Embedded fallback data (posts, presets, checklist, official datasets)
     05  Render: chrome, feed, detail sheet, share card, queue, alerts, checklist
     06  Live RSS feed — 7-language translations, original toggle, share, feed.xml
     07  Interviews · Live — LIVE/UPCOMING/TBD/PAST, D-Day badges, hide-past
     08  Official schedule map — real public-venue pins + status badges
     09  My Bias — local interest groups (localStorage fk_bias_v1)
     10  Events, boot, live data layer, service worker registration
   ========================================================================= */
'use strict';
/* =====================================================================
   FirstK — single-file interactive MVP prototype (demo data)
   Site name lives in ONE constant so it can be swapped in one line.
   ===================================================================== */
var SITE_NAME = 'FirstK';
var LANGS = ['en','es','zh','ja','ar','ru','ko'];
var LANG_CODE = { en:'EN', es:'ES', zh:'ZH', ja:'JA', ar:'AR', ru:'RU', ko:'KO' };
var LANG_FLAG = { en:'🇺🇸', es:'🇪🇸', zh:'🇨🇳', ja:'🇯🇵', ar:'🇸🇦', ru:'🇷🇺', ko:'🇰🇷' };
var LANG_NAME = { en:'English', es:'Español', zh:'中文', ja:'日本語', ar:'العربية', ru:'Русский', ko:'한국어' };
var LANG_ATTR = { en:'en', es:'es', zh:'zh-CN', ja:'ja', ar:'ar', ru:'ru', ko:'ko' };
var LS = {
  lang:'sw_lang', tz:'sw_tz', tab:'sw_tab', more:'sw_more',
  alertLang:'sw_alert_lang', group:'sw_alert_group', catP:'sw_alert_cat_', chP:'sw_alert_ch_',
  tmpP:'sw_temp_', chkP:'sw_chk_', repP:'sw_report_',
  hidePast:'fk_hide_past', bias:'fk_bias_v1', events:'fk_events_v1'
};

/* ---------- tiny helpers ---------- */
function $(s, r){ return (r||document).querySelector(s); }
function $$(s, r){ return Array.prototype.slice.call((r||document).querySelectorAll(s)); }
function esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }
function pad2(n){ return String(n).padStart(2,'0'); }
function saveLS(k, v){ try{ localStorage.setItem(k, v); }catch(e){} }
function readBool(key, def){ try{ var v = localStorage.getItem(key); return v === null ? def : v === '1'; }catch(e){ return def; } }

/* =========================================================================
   v2.2 module 01 — Analytics & error monitor (free stack, opt-in)
   - Configure window.FIRSTK_ANALYTICS_CONFIG before this script runs (or edit
     the defaults below). While both values are empty strings, NO external
     script is loaded (zero network requests, zero console errors).
   - Keeps an anonymous local event log in localStorage (max 200 events):
       page_view, lang_switch, tab_switch, bias_filter, share_click, js_error
   - Captures window.onerror + unhandledrejection safely (never throws).
   ========================================================================= */
window.FIRSTK_ANALYTICS_CONFIG = window.FIRSTK_ANALYTICS_CONFIG || { goatcounterUrl: '', cfBeaconToken: '' };
var FKAN = (function(){
  var CFG = window.FIRSTK_ANALYTICS_CONFIG || {};
  var MAX = 200, KEY = 'fk_events_v1', remoteLoaded = false;
  function readAll(){
    try{
      var a = JSON.parse(localStorage.getItem(KEY) || '[]');
      return Object.prototype.toString.call(a) === '[object Array]' ? a : [];
    }catch(e){ return []; }
  }
  function writeAll(a){ try{ localStorage.setItem(KEY, JSON.stringify(a.slice(-MAX))); }catch(e){} }
  function log(event, data){
    try{
      var a = readAll(), rec = { t: Date.now(), e: String(event == null ? '' : event).slice(0, 40) };
      if(data && typeof data === 'object'){
        for(var k in data){
          if(!Object.prototype.hasOwnProperty.call(data, k)) continue;
          var v = data[k];
          if(typeof v === 'string') rec[k] = v.slice(0, 100);
          else if(typeof v === 'number' || typeof v === 'boolean') rec[k] = v;
        }
      }
      a.push(rec);
      if(a.length > MAX) a = a.slice(a.length - MAX);
      writeAll(a);
      try{
        if(CFG.goatcounterUrl && window.goatcounter && typeof window.goatcounter.count === 'function'){
          window.goatcounter.count({ path: 'fk-' + rec.e, title: rec.e, event: true });
        }
      }catch(e2){}
    }catch(e){}
  }
  function addScript(src, attrs){
    try{
      var s = document.createElement('script');
      s.async = true; s.defer = true; s.src = src;
      if(attrs){ for(var k in attrs){ if(Object.prototype.hasOwnProperty.call(attrs, k)) s.setAttribute(k, attrs[k]); } }
      s.onerror = function(){};
      (document.head || document.documentElement).appendChild(s);
    }catch(e){}
  }
  function initRemote(){
    if(remoteLoaded) return; remoteLoaded = true;
    try{
      if(CFG.goatcounterUrl){
        window.goatcounter = window.goatcounter || {};
        window.goatcounter.no_onload = true;
        addScript('https://gc.zgo.at/count.js', { 'data-goatcounter': String(CFG.goatcounterUrl) });
      }
      if(CFG.cfBeaconToken){
        addScript('https://static.cloudflareinsights.com/beacon.min.js', { 'data-cf-beacon': JSON.stringify({ token: String(CFG.cfBeaconToken) }) });
      }
    }catch(e){}
  }
  function captureError(message, source, lineno, colno, error){
    try{
      var msg = (error && error.message) ? error.message : (message || 'error');
      log('js_error', {
        message: String(msg).slice(0, 100),
        source: String(source || (error && error.filename) || '').slice(0, 100),
        line: Number(lineno || (error && error.lineno) || 0) || 0
      });
    }catch(e){}
  }
  function hook(){
    try{
      window.onerror = function(message, source, lineno, colno, error){
        captureError(message, source, lineno, colno, error);
        return false;
      };
      window.addEventListener('unhandledrejection', function(ev){
        var r = ev && ev.reason;
        captureError((r && r.message) ? r.message : ('unhandledrejection: ' + String(r)), '', 0, 0, (r && r.message) ? r : null);
      });
    }catch(e){}
  }
  return { log: log, initRemote: initRemote, hook: hook, read: readAll, clear: function(){ writeAll([]); }, MAX: MAX, KEY: KEY, config: CFG };
})();

/* =========================================================================
   v2.2 module 02 — i18n dictionary loader (assets/i18n.json, 7 languages)
   ========================================================================= */
function applyI18nData(d){
  if(!d || typeof d !== 'object') return false;
  if(d.STR && typeof d.STR === 'object') STR = d.STR;
  if(d.LBL && typeof d.LBL === 'object') LBL = d.LBL;
  if(d.SHT && typeof d.SHT === 'object') SHT = d.SHT;
  window.FIRSTK_I18N = {
    version: d.version || '', langs: d.langs || LANGS, rtl: d.rtl || ['ar'],
    keys: { STR: Object.keys(STR).length, LBL: Object.keys(LBL).length, SHT: Object.keys(SHT).length }
  };
  return true;
}
function loadI18n(cb){
  if(typeof fetch !== 'function'){ cb(false); return; }
  fetch('./assets/i18n.json', { cache: 'no-store' })
    .then(function(r){ if(!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
    .then(function(d){ cb(applyI18nData(d)); })
    .catch(function(){ cb(false); });
}

/* ---------- UI strings: STR[key][lang] ---------- */
var STR = {}, LBL = {}, SHT = {};

/* ---------- categories, zones, posts ---------- */
var CATS = [
  { id:'comeback', key:'c_comeback', color:'var(--blue)' },
  { id:'iglive', key:'c_iglive', color:'var(--red)' },
  { id:'krfirst', key:'c_krfirst', color:'var(--green)' },
  { id:'xig', key:'c_xig', color:'var(--violet)' }
];
var ZONES = [
  { id:'KST', off:540, name:{ en:'Seoul', es:'Seúl', zh:'首尔', ja:'ソウル', ar:'سيول', ru:'Сеул', ko:'서울' } },
  { id:'UTC', off:0, name:{ en:'UTC', es:'UTC', zh:'UTC', ja:'UTC', ar:'UTC', ru:'UTC', ko:'UTC' } },
  { id:'EST', off:-300, name:{ en:'New York', es:'Nueva York', zh:'纽约', ja:'ニューヨーク', ar:'نيويورك', ru:'Нью-Йорк', ko:'뉴욕' } },
  { id:'PST', off:-480, name:{ en:'Los Angeles', es:'Los Ángeles', zh:'洛杉矶', ja:'ロサンゼルス', ar:'لوس أنجلوس', ru:'Лос-Анджелес', ko:'로스앤젤레스' } },
  { id:'JST', off:540, name:{ en:'Tokyo', es:'Tokio', zh:'东京', ja:'東京', ar:'طوكيو', ru:'Токио', ko:'도쿄' } },
  { id:'WIB', off:420, name:{ en:'Jakarta', es:'Yakarta', zh:'雅加达', ja:'ジャカルタ', ar:'جاكرتا', ru:'Джакарта', ko:'자카르타' } }
];
function zoneById(id){ for(var i=0;i<ZONES.length;i++){ if(ZONES[i].id===id) return ZONES[i]; } return ZONES[0]; }

var POSTS = [
  {
    id:'a1', serial:'001', cat:'iglive', verified:true, groupType:'girl', mono:'LU', tint:'blue', latency:18,
    publishedAt:'2026-12-30T21:05:00+09:00',
    source:{ name:{ en:'Instagram Story', es:'Historia de Instagram', zh:'Instagram 快拍', ja:'Instagram ストーリー', ar:'ستوري إنستغرام', ru:'Сторис в Instagram', ko:'인스타그램 스토리' }, handle:'@lumen8_official', url:'https://www.instagram.com/lumen8_official/', domain:'instagram.com' },
    original:"새해 첫날 밤 10시, 하린이 인스타그램 라이브로 찾아옵니다!\n2027년 계획도 살짝 공개하고, 컴백 준비 중인 곡도 같이 들어봐요.\n1월 1일(금) 오후 10시(KST) 본계정에서 만나요.",
    title:{
      en:"LUMEN8's HARIN goes live on Instagram — Jan 1, 10 PM KST",
      es:"HARIN de LUMEN8 hará un live en Instagram el 1 de enero a las 22:00 KST",
      zh:"LUMEN8 HARIN 将于 1 月 1 日晚 10 点（KST）在 Instagram 直播",
      ja:"LUMEN8 ハリン、1月1日22時(KST)にインスタライブ開催",
      ar:"هارين من LUMEN8 يبث مباشرة على إنستغرام — 1 يناير الساعة 10 مساءً بتوقيت KST",
      ru:"Харин из LUMEN8 выйдет в прямой эфир в Instagram — 1 января в 22:00 KST",
      ko:"LUMEN8 하린, 1월 1일 밤 10시(KST) 인스타그램 라이브"
    },
    summary:{
      en:"She'll share a glimpse of the 2027 plans and preview songs from the upcoming comeback. Join on the main account at 10 PM KST on Jan 1.",
      es:"Adelantará sus planes para 2027 y dejará escuchar canciones del próximo comeback. Cita: 1 de enero, 22:00 KST, en la cuenta principal.",
      zh:"将提前透露 2027 年计划，并试听回归准备中的歌曲。1 月 1 日晚 10 点（KST）在主账号见。",
      ja:"2027年の計画とカムバック準備中の曲を少し公開予定。1月1日22時(KST)、本アカウントで配信されます。",
      ar:"ستشارك لمحة عن خطط 2027 وتستمع معكم إلى أغانٍ من الكومباك القادم. الموعد: 1 يناير الساعة 10 مساءً بتوقيت KST على الحساب الرئيسي.",
      ru:"Она приоткроет планы на 2027 год и даст послушать песни с готовящегося камбэка. Подключайтесь 1 января в 22:00 KST на основном аккаунте.",
      ko:"2027년 계획을 살짝 공개하고 컴백 준비 중인 곡을 함께 들어요. 1월 1일 밤 10시(KST) 본계정에서 만나요."
    },
    times:[ { at:'2027-01-01T22:00:00+09:00', k:'live' } ], primary:0,
    entity:{ group:{ s:'pass', v:'LUMEN8 (루멘8)' }, member:{ s:'pass', v:'HARIN (하린)' }, time:{ s:'pass' }, place:{ s:'pass', v:'instagram.com' } },
    checkedAt:'2026-12-30T21:12:00+09:00'
  },
  {
    id:'a2', serial:'002', cat:'comeback', verified:true, groupType:'girl', mono:'LU', tint:'blue', latency:42,
    publishedAt:'2026-12-30T20:10:00+09:00',
    source:{ name:{ en:'Weverse Notice', es:'Aviso de Weverse', zh:'Weverse 公告', ja:'Weverse お知らせ', ar:'إشعار Weverse', ru:'Объявление Weverse', ko:'위버스 공지' }, handle:'@LUMEN8', url:'https://weverse.io/lumen8/notice/1201', domain:'weverse.io' },
    original:"안녕하세요, 루멘8입니다.\n루멘8 2nd 미니앨범 [GLASSHOUSE] 발매 안내드립니다.\n타이틀곡 'Prism Heart'는 2027년 1월 19일(화) 오후 6시(KST) 각종 음원사이트를 통해 공개되며, 컴백 티저 영상은 1월 5일(화) 0시에 공개됩니다.\n많은 기대 부탁드립니다.",
    title:{
      en:"LUMEN8 confirm 2nd mini album 'GLASSHOUSE' — 'Prism Heart' out Jan 19, 6 PM KST",
      es:"LUMEN8 confirma su 2.º mini álbum 'GLASSHOUSE': 'Prism Heart' sale el 19 de enero a las 18:00 KST",
      zh:"LUMEN8 确定第 2 张迷你专辑《GLASSHOUSE》— 主打曲《Prism Heart》1 月 19 日下午 6 点（KST）公开",
      ja:"LUMEN8、2ndミニアルバム『GLASSHOUSE』発表 — タイトル曲「Prism Heart」1月19日18時(KST)公開",
      ar:"LUMEN8 يؤكدون ألبومهم المصغّر الثاني 'GLASSHOUSE' — أغنية 'Prism Heart' في 19 يناير الساعة 6 مساءً بتوقيت KST",
      ru:"LUMEN8 подтвердили второй мини-альбом 'GLASSHOUSE' — 'Prism Heart' выйдет 19 января в 18:00 KST",
      ko:"LUMEN8, 2nd 미니앨범 'GLASSHOUSE' 확정 — 'Prism Heart' 1월 19일 오후 6시(KST) 공개"
    },
    summary:{
      en:"The comeback teaser drops at midnight on Jan 5 KST; the full album and 'Prism Heart' MV follow on Jan 19 at 6 PM KST.",
      es:"El teaser se publica el 5 de enero a medianoche (KST) y el álbum completo con el MV de 'Prism Heart' llega el 19 de enero a las 18:00 KST.",
      zh:"回归预告将于 1 月 5 日 0 点（KST）公开，完整专辑与《Prism Heart》MV 于 1 月 19 日下午 6 点（KST）上线。",
      ja:"カムバックティーザーは1月5日0時(KST)公開、アルバム全曲と「Prism Heart」MVは1月19日18時(KST)に公開されます。",
      ar:"يُطرح التشويق في 5 يناير عند منتصف الليل بتوقيت KST، ثم الألبوم الكامل وفيديو 'Prism Heart' في 19 يناير الساعة 6 مساءً بتوقيت KST.",
      ru:"Тизер выйдет 5 января в 00:00 KST, а полный альбом и клип 'Prism Heart' — 19 января в 18:00 KST.",
      ko:"컴백 티저 영상은 1월 5일 0시(KST), 정규 앨범과 'Prism Heart' 뮤직비디오는 1월 19일 오후 6시(KST)에 공개됩니다."
    },
    times:[ { at:'2027-01-05T00:00:00+09:00', k:'teaser' }, { at:'2027-01-19T18:00:00+09:00', k:'album' } ], primary:1,
    entity:{ group:{ s:'pass', v:'LUMEN8 (루멘8)' }, member:{ s:'na' }, time:{ s:'pass' }, place:{ s:'pass', v:'weverse.io' } },
    checkedAt:'2026-12-30T20:31:00+09:00'
  },
  {
    id:'a3', serial:'003', cat:'krfirst', verified:true, groupType:'boy', mono:'OZ', tint:'violet', latency:27,
    publishedAt:'2026-12-30T19:00:00+09:00',
    source:{ name:{ en:'Instagram Post', es:'Publicación de Instagram', zh:'Instagram 帖子', ja:'Instagram 投稿', ar:'منشور إنستغرام', ru:'Пост в Instagram', ko:'인스타그램 게시물' }, handle:'@orbitz_official', url:'https://www.instagram.com/orbitz_official/', domain:'instagram.com' },
    original:"[팝업스토어 안내]\n오비트지 'Tidal' 팝업스토어가 서울 성동구 성수동 에스팩토리 D동에서 열립니다.\n기간: 2027년 1월 9일(토)~1월 14일(목) 11시~21시(KST)\n입장 예약은 1월 3일(일) 오후 8시(KST)에 열리며, 예약 링크는 추후 공지됩니다.",
    title:{
      en:"ORBIT:Z 'Tidal' pop-up store opens in Seongsu, Seoul — Jan 9–14, 11 AM–9 PM KST",
      es:"ORBIT:Z abre una tienda pop-up de 'Tidal' en Seongsu, Seúl, del 9 al 14 de enero",
      zh:"ORBIT:Z《Tidal》快闪店将在首尔圣水开幕 — 1 月 9 日–14 日 11:00–21:00（KST）",
      ja:"ORBIT:Z「Tidal」ポップアップストア、ソウル・聖水で1月9日〜14日開催",
      ar:"ORBIT:Z يفتتح متجرًا مؤقتًا لأغنية 'Tidal' في سيونغسو، سيول — 9 إلى 14 يناير، 11 صباحًا–9 مساءً بتوقيت KST",
      ru:"ORBIT:Z открывают поп-ап 'Tidal' в Сонсу, Сеул — 9–14 января, 11:00–21:00 KST",
      ko:"ORBIT:Z 'Tidal' 팝업스토어, 서울 성수에서 1월 9~14일 11~21시(KST) 개최"
    },
    summary:{
      en:"ESFACTORY Building D, Seongsu-dong. Entry booking opens Jan 3 at 8 PM KST; the booking link will be announced later.",
      es:"En ESFACTORY, edificio D (Seongsu-dong). Las reservas abren el 3 de enero a las 20:00 KST; el enlace se anunciará después.",
      zh:"地点：圣水洞 ESFACTORY D 栋。入场预约 1 月 3 日晚 8 点（KST）开放，预约链接另行公告。",
      ja:"場所は聖水洞エスファクトリーD棟。入場予約は1月3日20時(KST)開始、予約リンクは後日告知。",
      ar:"في مبنى D من ESFACTORY، سيونغسو-دونغ. يُفتح حجز الدخول في 3 يناير الساعة 8 مساءً بتوقيت KST، ويُعلن الرابط لاحقًا.",
      ru:"Корпус D, ESFACTORY, Сонсу-дон. Запись на вход откроется 3 января в 20:00 KST; ссылку объявят позже.",
      ko:"장소는 성수동 에스팩토리 D동. 입장 예약은 1월 3일 오후 8시(KST)에 열리고 예약 링크는 추후 공지됩니다."
    },
    times:[ { at:'2027-01-03T20:00:00+09:00', k:'booking' }, { at:'2027-01-09T11:00:00+09:00', k:'popopen' }, { at:'2027-01-14T21:00:00+09:00', k:'popclose' } ], primary:1,
    entity:{ group:{ s:'pass', v:'ORBIT:Z (오비트지)' }, member:{ s:'na' }, time:{ s:'pass' }, place:{ s:'pass', v:'ESFACTORY Bldg D, Seongsu' } },
    checkedAt:'2026-12-30T19:22:00+09:00'
  },
  {
    id:'a4', serial:'004', cat:'krfirst', verified:true, groupType:'boy', mono:'OZ', tint:'violet', latency:15,
    publishedAt:'2026-12-30T18:30:00+09:00',
    source:{ name:{ en:'X (Twitter) Post', es:'Publicación en X (Twitter)', zh:'X（Twitter）帖子', ja:'X（Twitter）投稿', ar:'منشور على X (تويتر)', ru:'Пост в X (Twitter)', ko:'X(트위터) 게시물' }, handle:'@orbitz_official', url:'https://x.com/orbitz_official/status/2001234567890123456', domain:'x.com' },
    original:"[선공개 안내] 오비트지(ORBIT:Z) 신곡 'Tidal' 한국 선공개 무대가 2027년 1월 8일(금) 오후 6시(KST) Mnet <M COUNTDOWN>에서 최초 공개됩니다. 음원 선공개는 1월 9일(토) 0시(KST)입니다. 많은 관심 부탁드립니다.",
    title:{
      en:"ORBIT:Z to premiere 'Tidal' on M COUNTDOWN first in Korea — Jan 8, 6 PM KST",
      es:"ORBIT:Z estrena 'Tidal' primero en Corea en M COUNTDOWN el 8 de enero a las 18:00 KST",
      zh:"ORBIT:Z 新曲《Tidal》将在韩国 M COUNTDOWN 抢先首播 — 1 月 8 日下午 6 点（KST）",
      ja:"ORBIT:Z、新曲「Tidal」を韓国で先行初公開 — 1月8日18時(KST)『M COUNTDOWN』",
      ar:"ORBIT:Z يعرضون 'Tidal' أولًا في كوريا عبر M COUNTDOWN — 8 يناير الساعة 6 مساءً بتوقيت KST",
      ru:"ORBIT:Z впервые покажут 'Tidal' в Корее на M COUNTDOWN — 8 января в 18:00 KST",
      ko:"ORBIT:Z, 'Tidal' M COUNTDOWN 한국 선공개 무대 — 1월 8일 오후 6시(KST)"
    },
    summary:{
      en:"The Korean TV stage airs Jan 8 at 6 PM KST; the digital single follows at midnight on Jan 9 KST. International fans get the official clip after broadcast.",
      es:"La actuación en TV coreana se emite el 8 de enero a las 18:00 KST y el sencillo digital sale a medianoche del 9 de enero KST.",
      zh:"韩国电视舞台 1 月 8 日下午 6 点（KST）播出，数字单曲于 1 月 9 日 0 点（KST）先行公开。海外粉丝可在播出后查看官方视频。",
      ja:"韓国でのステージは1月8日18時(KST)、音源は1月9日0時(KST)に先行公開。海外ファンは放送後の公式映像をチェック。",
      ar:"يُعرض العرض التلفزيوني في كوريا في 8 يناير الساعة 6 مساءً بتوقيت KST، وتصدر الأغنية الرقمية عند منتصف ليل 9 يناير بتوقيت KST. الجمهور العالمي يتابع المقطع الرسمي بعد البث.",
      ru:"Телевизионный эфир в Корее — 8 января в 18:00 KST, цифровой сингл — 9 января в 00:00 KST. Зарубежные фанаты увидят официальный ролик после эфира.",
      ko:"한국 TV 무대는 1월 8일 오후 6시(KST) 방송, 음원 선공개는 1월 9일 0시(KST)입니다. 해외 팬은 방송 후 공식 영상을 확인하세요."
    },
    times:[ { at:'2027-01-08T18:00:00+09:00', k:'stage' }, { at:'2027-01-09T00:00:00+09:00', k:'song' } ], primary:0,
    entity:{ group:{ s:'pass', v:'ORBIT:Z (오비트지)' }, member:{ s:'na' }, time:{ s:'pass' }, place:{ s:'pass', v:'x.com' } },
    checkedAt:'2026-12-30T18:44:00+09:00'
  },
  {
    id:'a5', serial:'005', cat:'xig', verified:true, groupType:'girl', mono:'A9', tint:'green', latency:31,
    publishedAt:'2026-12-30T12:00:00+09:00',
    source:{ name:{ en:'X (Twitter) Post', es:'Publicación en X (Twitter)', zh:'X（Twitter）帖子', ja:'X（Twitter）投稿', ar:'منشور على X (تويتر)', ru:'Пост в X (Twitter)', ko:'X(트위터) 게시물' }, handle:'@astrid9_official', url:'https://x.com/astrid9_official/status/2001987654321098765', domain:'x.com' },
    original:"[공지] 아스트리드9 첫 번째 월드투어 <ORBITAL> 개최 안내\n서울 공연: 2027년 2월 20일(토) 오후 6시(KST), KSPO DOME(올림픽체조경기장)\n서울 공연 티켓 오픈: 2027년 1월 7일(목) 오후 8시(KST), YES24 티켓\n* 해외 팬을 위한 글로벌 예매 일정은 추후 별도 공지됩니다.",
    title:{
      en:"ASTRID9 announce first world tour 'ORBITAL' — Seoul tickets open Jan 7, 8 PM KST",
      es:"ASTRID9 anuncia su primera gira mundial 'ORBITAL': entradas para Seúl el 7 de enero, 20:00 KST",
      zh:"ASTRID9 公布首次世界巡演《ORBITAL》— 首尔场门票 1 月 7 日晚 8 点（KST）开售",
      ja:"ASTRID9、初ワールドツアー『ORBITAL』発表 — ソウル公演チケットは1月7日20時(KST)発売",
      ar:"ASTRID9 يعلنون جولتهم العالمية الأولى 'ORBITAL' — تذاكر سيول تُطرح في 7 يناير الساعة 8 مساءً بتوقيت KST",
      ru:"ASTRID9 объявили первый мировой тур 'ORBITAL' — билеты на Сеул с 7 января в 20:00 KST",
      ko:"ASTRID9 첫 월드투어 'ORBITAL' — 서울 티켓 1월 7일 오후 8시(KST) 오픈"
    },
    summary:{
      en:"Seoul show at KSPO DOME on Feb 20, 6 PM KST. YES24 tickets open Jan 7 at 8 PM KST; the global booking schedule will be announced separately.",
      es:"Concierto en KSPO DOME el 20 de febrero a las 18:00 KST. Entradas en YES24 desde el 7 de enero a las 20:00 KST; el calendario global se anunciará aparte.",
      zh:"首尔场将于 2 月 20 日下午 6 点（KST）在 KSPO DOME 举行。YES24 门票 1 月 7 日晚 8 点（KST）开售，海外粉丝全球购票日程另行公告。",
      ja:"ソウル公演は2月20日18時(KST)、KSPO DOME。YES24チケットは1月7日20時(KST)オープン、海外ファン向け予約日程は後日発表。",
      ar:"حفل سيول في KSPO DOME يوم 20 فبراير الساعة 6 مساءً بتوقيت KST. تذاكر YES24 تُفتح في 7 يناير الساعة 8 مساءً بتوقيت KST، وجدول الحجز العالمي يُعلن لاحقًا.",
      ru:"Концерт в Сеуле — 20 февраля в 18:00 KST, KSPO DOME. Билеты на YES24 с 7 января 20:00 KST; график глобальной продажи объявят отдельно.",
      ko:"서울 공연은 2월 20일 오후 6시(KST) KSPO DOME. YES24 티켓은 1월 7일 오후 8시(KST) 오픈, 해외 팬 글로벌 예매 일정은 별도 공지됩니다."
    },
    times:[ { at:'2027-01-07T20:00:00+09:00', k:'tickets' }, { at:'2027-02-20T18:00:00+09:00', k:'concert' } ], primary:0,
    entity:{ group:{ s:'pass', v:'ASTRID9 (아스트리드9)' }, member:{ s:'na' }, time:{ s:'pass' }, place:{ s:'pass', v:'x.com' } },
    checkedAt:'2026-12-30T12:25:00+09:00'
  },
  {
    id:'a6', serial:'006', cat:'xig', verified:false, groupType:'boy', mono:'VA', tint:'orange', latency:null,
    publishedAt:'2026-12-30T21:20:00+09:00',
    source:{ name:{ en:'X · anonymous account', es:'X · cuenta anónima', zh:'X · 匿名账号', ja:'X・匿名アカウント', ar:'X · حساب مجهول', ru:'X · анонимный аккаунт', ko:'X · 익명 계정' }, handle:'@k_rumor_daily', url:'https://x.com/k_rumor_daily/status/2001111222233334444', domain:'x.com' },
    original:"반타가 아스트리드9 월드투어 게스트로 선다는 얘기가 트위터에서 도는데요… 공식 계정 공지 전혀 없고, 출처는 익명 계정 한 곳뿐입니다. 확인되면 다시 정리해 드릴게요.",
    title:{
      en:"[Unconfirmed] VANTA as a guest on ASTRID9's 'ORBITAL' tour? No official notice yet",
      es:"[Sin confirmar] ¿VANTA como invitado en la gira 'ORBITAL' de ASTRID9? Aún sin aviso oficial",
      zh:"【未确认】VANTA 将作为 ASTRID9《ORBITAL》巡演嘉宾？尚无官方公告",
      ja:"【未確認】VANTAがASTRID9『ORBITAL』ツアーのゲスト出演？公式発表なし",
      ar:"[غير مؤكد] هل يشارك VANTA كضيف في جولة 'ORBITAL' لـ ASTRID9؟ لا إشعار رسمي بعد",
      ru:"[Не подтверждено] VANTA как гость тура 'ORBITAL' от ASTRID9? Официальных объявлений нет",
      ko:"[미확인] VANTA가 ASTRID9 'ORBITAL' 투어 게스트? 아직 공식 공지 없음"
    },
    summary:{
      en:"It comes from a single anonymous post on X; no official Korean notice exists. Held in quarantine — do not treat as fact until a source is confirmed.",
      es:"Proviene de una sola publicación anónima en X y no hay aviso oficial en coreano. Queda en cuarentena: no lo tomes como un hecho hasta que se confirme.",
      zh:"来源仅为 X 上一个匿名账号的帖子，没有官方韩文公告。处于隔离状态——来源确认前请勿当作事实。",
      ja:"出典はXの匿名投稿1件のみで、公式の韓国語告知はありません。確認まで隔離扱い — 事実として扱わないでください。",
      ar:"المصدر منشور مجهول واحد على X ولا يوجد إشعار رسمي بالكورية. يبقى في الحجر — لا تتعامل معه كحقيقة حتى تأكيد المصدر.",
      ru:"Источник — единственный анонимный пост в X, официального корейского объявления нет. Находится в карантине: не считайте фактом до подтверждения источника.",
      ko:"X의 익명 게시물 한 건뿐이며 공식 한국어 공지는 없습니다. 출처가 확인될 때까지 격리 상태 — 사실로 다루지 마세요."
    },
    times:[], primary:0,
    entity:{ group:{ s:'fail' }, member:{ s:'fail' }, time:{ s:'fail' }, place:{ s:'fail' } },
    checkedAt:'2026-12-30T21:24:00+09:00'
  }
];

/* ---------- fast queue presets (Korean raw text + sample translations) ---------- */
var PRESETS = [
  {
    id:'p1', labelKey:'preset1', cat:'comeback', groupType:'boy', mono:'VR', tint:'violet', primaryKind:'release', kinds:['teaser','release'],
    text:"안녕하세요, 바이올렛 로드입니다.\n새 싱글 'Midnight Bus' 발매 안내드립니다.\n싱글 'Midnight Bus'는 2027년 1월 22일(금) 오후 6시(KST) 각종 음원사이트에서 공개되며, 티저 이미지는 1월 10일(일) 0시에 공개됩니다.\n많은 기대 부탁드립니다.",
    title:{
      en:"VIOLET ROAD drop new single 'Midnight Bus' on Jan 22, 6 PM KST",
      es:"VIOLET ROAD lanzan el nuevo sencillo 'Midnight Bus' el 22 de enero a las 18:00 KST",
      zh:"VIOLET ROAD 新单曲《Midnight Bus》1 月 22 日下午 6 点（KST）发行",
      ja:"VIOLET ROAD、新シングル「Midnight Bus」を1月22日18時(KST)にリリース",
      ar:"VIOLET ROAD يطلقون أغنية 'Midnight Bus' في 22 يناير الساعة 6 مساءً بتوقيت KST",
      ru:"VIOLET ROAD выпускают новый сингл 'Midnight Bus' 22 января в 18:00 KST",
      ko:"VIOLET ROAD, 새 싱글 'Midnight Bus' 1월 22일 오후 6시(KST) 발매"
    },
    summary:{
      en:"The single arrives on all streaming platforms on Jan 22 at 6 PM KST; teaser images are revealed at midnight Jan 10 KST.",
      es:"El teaser se revela el 10 de enero a medianoche (KST) y el sencillo llega a las plataformas el 22 de enero a las 18:00 KST.",
      zh:"预告图将于 1 月 10 日 0 点（KST）公开，单曲 1 月 22 日下午 6 点（KST）在各音乐平台上线。",
      ja:"ティーザー画像は1月10日0時(KST)公開、シングルは1月22日18時(KST)に各配信サイトで配信開始。",
      ar:"تُكشف صور التشويق في 10 يناير عند منتصف الليل بتوقيت KST، وتصدر الأغنية على منصات البث في 22 يناير الساعة 6 مساءً بتوقيت KST.",
      ru:"Тизер-изображения появятся 10 января в 00:00 KST, а сингл выйдет на всех стримингах 22 января в 18:00 KST.",
      ko:"티저 이미지는 1월 10일 0시(KST) 공개, 싱글은 1월 22일 오후 6시(KST) 각 음원사이트에서 공개됩니다."
    }
  },
  {
    id:'p2', labelKey:'preset2', cat:'iglive', groupType:'girl', mono:'LA', tint:'orange', primaryKind:'live', kinds:['live'],
    text:"긴급 공지! 내일 밤 9시 30분에 루나아크 서아가 인스타그램 라이브를 켭니다 🎧\n신보 수록곡 미리 듣기랑 커버곡 한 곡 준비했어요. 놓치지 마세요!",
    title:{
      en:"LUNAR ARC's SEOA goes live on Instagram tomorrow at 9:30 PM KST",
      es:"SEOA de LUNAR ARC hará un live en Instagram mañana a las 21:30 KST",
      zh:"LUNAR ARC SEOA 明天晚 9 点 30 分（KST）在 Instagram 直播",
      ja:"LUNAR ARC ソア、明日21時30分(KST)にインスタライブ配信",
      ar:"SEOA من LUNAR ARC تبث مباشرة على إنستغرام غدًا الساعة 9:30 مساءً بتوقيت KST",
      ru:"SEOA из LUNAR ARC выйдет в прямой эфир в Instagram завтра в 21:30 KST",
      ko:"LUNAR ARC 서아, 내일 밤 9시 30분(KST) 인스타그램 라이브"
    },
    summary:{
      en:"Seoa will preview a b-side from the new release and cover one song; tune in on Instagram tomorrow at 9:30 PM KST.",
      es:"Adelantará una cara B del nuevo disco y una versión; síguela mañana a las 21:30 KST en Instagram.",
      zh:"将提前试听新专辑收录曲并翻唱一首歌，明天晚 9 点 30 分（KST）在 Instagram 见。",
      ja:"新譜の収録曲の試聴とカバー曲1曲を披露予定。明日21時30分(KST)にインスタグラムで配信。",
      ar:"ستقدّم مقطعًا من ألبومها الجديد وأغنية كوفر واحدة؛ تابعوها غدًا الساعة 9:30 مساءً بتوقيت KST على إنستغرام.",
      ru:"Она даст послушать би-сайд нового релиза и один кавер; подключайтесь завтра в 21:30 KST в Instagram.",
      ko:"신보 수록곡을 미리 들려주고 커버곡 한 곡을 선보입니다. 내일 밤 9시 30분(KST) 인스타그램에서 만나요."
    }
  },
  {
    id:'p3', labelKey:'preset3', cat:'krfirst', groupType:'boy', mono:'P9', tint:'blue', primaryKind:'show', kinds:['booking','show','show'],
    text:"그룹 프리즘 나인(PRISM9) 첫 단독 콘서트 <HELIOS> 안내\n- 공연: 2027년 2월 6일(토) 오후 7시, 2월 7일(일) 오후 5시 (KST)\n- 장소: 서울 올림픽공원 올림픽홀\n- 예매 오픈: 1월 5일(화) 오후 8시(KST) 인터파크 티켓\n많은 관심 부탁드립니다.",
    title:{
      en:"PRISM9 announce first solo concert 'HELIOS' in Seoul — Feb 6–7; tickets Jan 5, 8 PM KST",
      es:"PRISM9 anuncian su primer concierto en solitario 'HELIOS' en Seúl (6–7 de febrero); entradas el 5 de enero a las 20:00 KST",
      zh:"PRISM9 首次单独演唱会《HELIOS》首尔开唱 — 2 月 6–7 日，门票 1 月 5 日晚 8 点（KST）开售",
      ja:"PRISM9、初単独コンサート『HELIOS』ソウル開催 — 2月6日・7日、チケットは1月5日20時(KST)",
      ar:"PRISM9 يعلنون أول حفل منفرد 'HELIOS' في سيول — 6–7 فبراير؛ التذاكر في 5 يناير الساعة 8 مساءً بتوقيت KST",
      ru:"PRISM9 объявили первый сольный концерт 'HELIOS' в Сеуле — 6–7 февраля; билеты с 5 января в 20:00 KST",
      ko:"PRISM9 첫 단독 콘서트 'HELIOS' 서울 개최 — 2월 6~7일, 티켓 1월 5일 오후 8시(KST)"
    },
    summary:{
      en:"Two nights at Olympic Hall, Olympic Park: Feb 6 at 7 PM and Feb 7 at 5 PM KST. Interpark Ticket sales open Jan 5 at 8 PM KST.",
      es:"Dos noches en Olympic Hall, Olympic Park: 6 de febrero 19:00 y 7 de febrero 17:00 KST. Entradas en Interpark desde el 5 de enero a las 20:00 KST.",
      zh:"奥林匹克公园奥林匹克大厅连开两场：2 月 6 日晚 7 点、2 月 7 日下午 5 点（KST）。Interpark Ticket 1 月 5 日晚 8 点（KST）开售。",
      ja:"会場はオリンピック公園オリンピックホール、2月6日19時・7日17時(KST)の2公演。インターパークチケットで1月5日20時(KST)発売開始。",
      ar:"ليلتان في Olympic Hall بحديقة Olympic: 6 فبراير الساعة 7 مساءً و7 فبراير الساعة 5 مساءً بتوقيت KST. تُفتح مبيعات Interpark Ticket في 5 يناير الساعة 8 مساءً بتوقيت KST.",
      ru:"Два вечера в Olympic Hall, Olympic Park: 6 февраля в 19:00 и 7 февраля в 17:00 KST. Продажи на Interpark Ticket стартуют 5 января в 20:00 KST.",
      ko:"올림픽공원 올림픽홀에서 2월 6일 오후 7시, 2월 7일 오후 5시(KST) 두 차례 공연. 인터파크 티켓은 1월 5일 오후 8시(KST) 오픈."
    }
  }
];
var SRC_MANUAL = { en:'Pasted notice', es:'Aviso pegado', zh:'粘贴的公告', ja:'貼り付けた告知', ar:'إشعار ملصق', ru:'Вставленное объявление', ko:'붙여 넣은 공지' };

/* ---------- public correction log: 2 demo entries (user reports are read live from sw_report_*) ---------- */
var CORRECTIONS = [
  { id:'c1', at:'2026-12-29T14:20:00+09:00', before:'“Moon Dust”', after:'“Moondust”',
    title:{ en:"LUMEN8 'GLASSHOUSE' tracklist — track 5 spelling fixed", es:"Tracklist de 'GLASSHOUSE' de LUMEN8: ortografía de la pista 5 corregida", zh:"LUMEN8《GLASSHOUSE》曲目表——第 5 首拼写更正", ja:"LUMEN8『GLASSHOUSE』トラックリスト — 5曲目の表記を訂正", ar:"قائمة أغاني 'GLASSHOUSE' لـ LUMEN8 — تصحيح تهجئة المقطع 5", ru:"Трек-лист 'GLASSHOUSE' от LUMEN8 — исправлено написание трека 5", ko:"LUMEN8 'GLASSHOUSE' 트랙리스트 — 5번 트랙 표기 정정" },
    reason:{ en:"Checked against the official tracklist image", es:"Cotejado con la imagen oficial del tracklist", zh:"对照官方曲目表图片核实", ja:"公式トラックリスト画像と照合", ar:"بالرجوع إلى صورة قائمة الأغاني الرسمية", ru:"Сверено с официальным изображением трек-листа", ko:"공식 트랙리스트 이미지와 대조해 확인" } },
  { id:'c2', at:'2026-12-30T09:05:00+09:00', before:'11:00 KST', after:'11:30 KST',
    title:{ en:"ORBIT:Z 'Tidal' pop-up opening time corrected", es:"Hora de apertura del pop-up 'Tidal' de ORBIT:Z corregida", zh:"ORBIT:Z《Tidal》快闪店开幕时间更正", ja:"ORBIT:Z「Tidal」ポップアップ開始時刻を訂正", ar:"تصحيح وقت افتتاح متجر ORBIT:Z المؤقت 'Tidal'", ru:"Исправлено время открытия поп-апа 'Tidal' от ORBIT:Z", ko:"ORBIT:Z 'Tidal' 팝업스토어 오픈 시각 정정" },
    reason:{ en:"The official Instagram post was edited; re-checked the revised notice", es:"La publicación oficial de Instagram fue editada; se revisó el aviso corregido", zh:"官方 Instagram 帖子已修改，重新核对了修订后的公告", ja:"公式Instagram投稿が編集されたため修正版を再確認", ar:"عُدّل منشور إنستغرام الرسمي؛ أُعيد التحقق من الإشعار المنقّح", ru:"Официальный пост в Instagram отредактирован; сверились с исправленным объявлением", ko:"공식 인스타그램 게시물이 수정되어 개정판 공지를 다시 확인" } }
];

/* ---------- implementation checklist (19 items, each saved at sw_chk_{id}) ---------- */
var CHK_ITEMS = [
  { id:'x-realtime', badge:'later',
    t:{ en:'X (Twitter) official & key posts in real time', es:'Posts oficiales y clave de X (Twitter) en tiempo real', zh:'X（Twitter）官方及重要帖子实时同步', ja:'X（旧Twitter）公式・主要投稿をリアルタイム反映', ar:'منشورات X الرسمية والمهمة في الوقت الفعلي', ru:'Официальные и ключевые посты X (Twitter) в реальном времени', ko:"X(트위터) 공식·주요 게시물 실시간 반영" },
    n:{ en:'Official X notices already appear as Verified rows; live API ingestion is the next integration.', es:'Los avisos oficiales de X ya aparecen como filas verificadas; la ingesta en vivo queda pendiente.', zh:'官方 X 公告已以 Verified 行展示；实时 API 接入待后续。', ja:'公式X告知は検証済み行で表示。ライブ取得APIは次の連携段階。', ar:'إشعارات X الرسمية تظهر كصفوف موثّقة؛ الربط المباشر بالـAPI هو الخطوة التالية.', ru:'Официальные посты X уже в Verified-строках; живая загрузка через API — следующий этап.', ko:"공식 X 공지는 이미 Verified 행으로 표시됩니다. 실시간 API 수집은 다음 연동 단계입니다." } },
  { id:'ig-realtime', badge:'later',
    t:{ en:'Instagram posts in real time', es:'Publicaciones de Instagram en tiempo real', zh:'Instagram 帖子实时同步', ja:'Instagram投稿をリアルタイム反映', ar:'منشورات إنستغرام في الوقت الفعلي', ru:'Посты Instagram в реальном времени', ko:"Instagram 게시물 실시간 반영" },
    n:{ en:'IG notices and stories show as Verified rows; live ingestion is pending.', es:'Los avisos e historias de IG aparecen como filas verificadas; la ingesta en vivo queda pendiente.', zh:'IG 公告与快拍已以 Verified 行展示；实时获取待后续。', ja:'IG告知・ストーリーは検証済み行で表示。ライブ取得は次の段階。', ar:'إشعارات وستوريات IG تظهر كصفوف موثّقة؛ الجلب المباشر لاحقًا.', ru:'Объявления и сторис IG отображаются как Verified-строки; живая загрузка — позже.', ko:"IG 공지와 스토리는 Verified 행으로 표시됩니다. 실시간 수집은 대기 중입니다." } },
  { id:'ig-live', badge:'mvp',
    t:{ en:'Instagram Live (IG Live) start & notice alerts, organized', es:'Avisos de inicio y anuncio de Instagram Live (IG Live), organizados', zh:'Instagram Live（IG 直播）开播·预告提醒与整理', ja:'インスタライブ（IG Live）の開始・予告通知と整理', ar:'تنبيهات بدء وإعلان البث المباشر على إنستغرام (IG Live) مرتبة', ru:'Анонсы и старт Instagram Live (IG Live): уведомления и подборка', ko:"인스타그램 라이브(IG Live) 시작·예고 알림 정리" },
    n:{ en:'IG Live row, category filter, countdown and alert preview work; auto-detection comes later.', es:'La fila IG Live, el filtro, la cuenta atrás y la vista previa funcionan; la detección automática llega después.', zh:'IG 直播行、分类筛选、倒计时、提醒预览均已运作；自动检测待后续。', ja:'IG Live行・カテゴリ絞り込み・カウントダウン・通知プレビューが動作。自動検知は後日。', ar:'صف IG Live والتصفية والعد التنازلي ومعاينة التنبيه تعمل؛ الكشف التلقائي لاحقًا.', ru:'Строка IG Live, фильтр, обратный отсчёт и превью алерта работают; автодетект — позже.', ko:"IG 라이브 행, 카테고리 필터, 카운트다운, 알림 미리보기가 작동합니다. 자동 감지는 추후입니다." } },
  { id:'kr-first', badge:'mvp',
    t:{ en:'Korea-first releases collected and ranked first', es:'Noticias que salen primero en Corea, recopiladas y priorizadas', zh:'韩国先行发布的消息优先收集与整理', ja:'韓国先行の情報を優先収集・整理', ar:'الأخبار التي تصدر أولًا في كوريا تُجمع وتُرتّب أولًا', ru:'Новости, выходящие сначала в Корее, собираются и ставятся первыми', ko:"한국 선공개 소식 우선 수집·정리" },
    n:{ en:'KR-First category holds 2 of the 6 sample cards and has its own filter.', es:'La categoría KR-First reúne 2 de las 6 tarjetas de ejemplo y tiene su propio filtro.', zh:'KR-First 分类含 6 条示例中的 2 条，并可单独筛选。', ja:'KR-Firstカテゴリにサンプル6件中2件を配置し、専用フィルターで絞り込み可能。', ar:'تصنيف KR-First يضم بطاقتين من أصل 6 نماذج وله تصفية خاصة.', ru:'В категории KR-First 2 из 6 примеров и отдельный фильтр.', ko:"KR-First 카테고리에 샘플 6건 중 2건이 들어 있고 전용 필터가 있습니다." } },
  { id:'comeback', badge:'mvp',
    t:{ en:'Comeback news, teasers and schedule timeline', es:'Noticias de comeback, teasers y línea de tiempo de fechas', zh:'回归消息·预告·日程时间线整理', ja:'カムバック情報・ティーザー・日程タイムラインを整理', ar:'أخبار الكومباك والتشويق وخط زمني للجدول', ru:'Новости камбэка, тизеры и таймлайн дат', ko:"컴백 소식·티저·일정 타임라인 정리" },
    n:{ en:'Comeback cards list every milestone (teaser → release) and convert each time to your zone.', es:'Las tarjetas de comeback listan cada hito (teaser → lanzamiento) y convierten cada hora a tu zona.', zh:'回归卡片列出每个节点（预告→发行），并把各时间换算为你的时区。', ja:'ティーザー→リリースまで各日程をカード内に整理し、現地時刻へ変換。', ar:'بطاقات الكومباك تسرد كل محطة (تشويق → إصدار) وتحوّل كل وقت إلى منطقتك.', ru:'Карточки камбэка перечисляют все этапы (тизер → релиз) и переводят время в ваш пояс.', ko:"컴백 카드는 모든 마일스톤(티저 → 발매)을 나열하고 각 시간을 선택한 시간대로 변환합니다." } },
  { id:'en-trans', badge:'mvp',
    t:{ en:'Accurate English (EN) translations published', es:'Traducciones precisas al inglés (EN) publicadas', zh:'英语（EN）准确翻译与发布', ja:'英語（EN）の正確な翻訳・掲載', ar:'ترجمات إنجليزية (EN) دقيقة ومنشورة', ru:'Точные переводы на английский (EN)', ko:"영어(EN) 정확 번역 게시" },
    n:{ en:'Every row, category and sheet is authored in EN and switches live; the Korean original sits beside it in the detail sheet.', es:'Cada fila, categoría y hoja está escrita en EN y cambia al instante; el coreano original se muestra al lado en el detalle.', zh:'所有行、分类和详情都以 EN 撰写并即时切换；韩文原文在详情中并列展示。', ja:'全行・カテゴリ・詳細をENで用意し即時切替。原文韓国語は詳細シートに併記。', ar:'كل الصفوف والتصنيفات والورقة مكتوبة بالإنجليزية وتتبدل فورًا؛ النص الكوري الأصلي يظهر بجانبها في التفاصيل.', ru:'Все строки, категории и лист написаны на EN и переключаются сразу; корейский оригинал — рядом в деталях.', ko:"모든 행·카테고리·시트를 EN으로 작성해 즉시 전환됩니다. 한국어 원문은 상세 시트에 나란히 표시됩니다." } },
  { id:'multi-lang', badge:'mvp',
    t:{ en:"7-language instant translation (EN · ES · ZH · JA · AR[RTL] · RU · KO)", es:"Traducción instantánea en 7 idiomas (EN · ES · ZH · JA · AR[RTL] · RU · KO)", zh:"7 种语言即时翻译（EN · ES · ZH · JA · AR[从右到左] · RU · KO）", ja:"7言語即時翻訳（EN · ES · ZH · JA · AR[RTL] · RU · KO）", ar:"ترجمة فورية بـ 7 لغات (EN · ES · ZH · JA · AR[RTL] · RU · KO)", ru:"Мгновенный перевод на 7 языков (EN · ES · ZH · JA · AR[RTL] · RU · KO)", ko:"7개 언어 즉시 전환 (EN · ES · ZH · JA · AR[RTL] · RU · KO)" },
    n:{ en:"Every title, summary, label, interview, map card and checklist item switches instantly — including Korean (KO). Arabic flips the layout to RTL (dir=\"rtl\").", es:"Cada título, resumen, etiqueta, entrevista, ficha del mapa y elemento de la lista cambia al instante, incluido el coreano (KO). El árabe invierte el diseño a RTL (dir=\"rtl\").", zh:"标题、摘要、标签、采访、地图卡片和清单全部即时切换，含韩语（KO）；阿拉伯语自动切换为从右到左（dir=\"rtl\"）。", ja:"タイトル・要約・ラベル・インタビュー・マップカード・チェック項目が韓国語（KO）を含めて瞬時に切替。アラビア語はRTL（dir=\"rtl\"）へ反転。", ar:"كل عنوان وملخص وتسمية ومقابلة وبطاقة خريطة وعنصر قائمة يتبدل فورًا بما في ذلك الكورية (KO)؛ العربية تقلب التخطيط إلى RTL ‏(dir=\"rtl\").", ru:"Все заголовки, сводки, подписи, интервью, карточки карты и пункты чек-листа переключаются мгновенно, включая корейский (KO); арабский разворачивает вёрстку в RTL ‏(dir=\"rtl\").", ko:"모든 제목·요약·라벨·체크리스트가 즉시 전환됩니다. 아랍어는 레이아웃이 RTL(dir=\"rtl\")로 반전되고, 한국어(KO)는 전 키 완성입니다." } },
  { id:'zero-error', badge:'mvp',
    t:{ en:'Zero-error check (source link, KST time, names & numbers matched)', es:'Revisión sin errores (enlace, hora KST, nombres y cifras cotejados)', zh:'零误差核对（原文链接·KST 时间·专有名词/数字对照）', ja:'ミス・誤差ゼロの検品（原文リンク・KST時刻・固有名詞／数字の照合）', ar:'فحص بلا أخطاء (الرابط، وقت KST، الأسماء والأرقام مطابقة)', ru:'Проверка без ошибок (ссылка, время KST, имена и цифры сверены)', ko:"오차 제로 검품 (원문 링크·KST 시간·고유명사/숫자 대조)" },
    n:{ en:'Tapping a row opens the Entity Lock sheet: verbatim KR original, source link, raw KST time and a 4-point match list.', es:'Al tocar una fila se abre la hoja Entity Lock: original KR literal, enlace de origen, hora KST bruta y lista de 4 cotejos.', zh:'点按行即可打开 Entity Lock 详情：韩文原文、原文链接、KST 原始时间与 4 项对照清单。', ja:'行をタップするとEntity Lockシートが開き、原文・出典リンク・KST元時刻・4項目照合を表示。', ar:'النقر على الصف يفتح ورقة Entity Lock: النص الكوري كما هو، رابط المصدر، وقت KST الأصلي، وقائمة مطابقة من 4 بنود.', ru:'Нажатие на строку открывает лист Entity Lock: дословный KR-оригинал, ссылка, время KST и 4 пункта сверки.', ko:"행을 누르면 Entity Lock 시트가 열려 한국어 원문 그대로, 출처 링크, KST 원문 시간, 4개 대조 목록을 보여 줍니다." } },
  { id:'rumor-iso', badge:'mvp',
    t:{ en:'Unverified rumours quarantined (marked Unconfirmed)', es:'Rumores sin verificar en cuarentena (marca Unconfirmed)', zh:'未确认传闻隔离（以 Unconfirmed 单独标识）', ja:'未確認のうわさを隔離（Unconfirmedを別表示）', ar:'الشائعات غير المؤكدة في الحجر (بوسم Unconfirmed)', ru:'Непроверенные слухи в карантине (пометка Unconfirmed)', ko:"미확인 루머 격리 (Unconfirmed 별도 표시)" },
    n:{ en:'Sample #006 carries an amber Unconfirmed badge, a quarantine sheet and is never included in alert previews.', es:'El ejemplo #006 lleva insignia ámbar Unconfirmed, hoja de cuarentena y nunca entra en las alertas.', zh:'示例 #006 带琥珀色 Unconfirmed 徽标与隔离开关说明，且从不进入提醒预览。', ja:'サンプル#006はアンバーのUnconfirmedバッジと隔離シートを持ち、通知プレビューから常に除外。', ar:'النموذج #006 يحمل شارة Unconfirmed الكهرمانية وورقة حجر، ولا يدخل أبدًا في معاينات التنبيه.', ru:'Пример #006 помечен янтарным Unconfirmed, имеет лист карантина и никогда не попадает в алерты.', ko:"샘플 #006은 호박색 Unconfirmed 배지와 격리 안내 시트를 가지며 알림 미리보기에서 항상 제외됩니다." } },
  { id:'tz-convert', badge:'mvp',
    t:{ en:'KST ↔ overseas local time (UTC/EST/PST/JST/WIB) auto-conversion', es:'Conversión automática KST ↔ hora local (UTC/EST/PST/JST/WIB)', zh:'KST ↔ 海外本地时间（UTC/EST/PST/JST/WIB）自动换算', ja:'KST ↔ 海外現地時間（UTC/EST/PST/JST/WIB）自動変換', ar:'تحويل تلقائي KST ↔ الوقت المحلي (UTC/EST/PST/JST/WIB)', ru:'Автоконвертация KST ↔ местное время (UTC/EST/PST/JST/WIB)', ko:"KST ↔ 해외 현지 시간(UTC/EST/PST/JST/WIB) 자동 변환" },
    n:{ en:'Pick a zone in the header and every row, countdown, sheet and alert preview converts immediately with exact offsets.', es:'Elige una zona en la cabecera y cada fila, cuenta atrás, hoja y alerta se convierten al instante con desfases exactos.', zh:'在顶部选择时区，所有行、倒计时、详情与提醒预览即时按精确偏移换算。', ja:'ヘッダーでタイムゾーンを選ぶと、行・カウントダウン・詳細・通知プレビューが正確なオフセットで即時変換。', ar:'اختر منطقة من الأعلى فتتحول كل الصفوف والعدادات والورقة ومعاينة التنبيه فورًا بإزاحات دقيقة.', ru:'Выберите пояс в шапке — строки, таймеры, лист и превью алерта сразу пересчитываются по точным смещениям.', ko:"상단에서 시간대를 고르면 모든 행·카운트다운·상세·알림 미리보기가 정확한 오프셋으로 즉시 변환됩니다. 시간대 칩에는 표준 UTC 오프셋(UTC+9 · UTC+0 · UTC-5 · UTC-8 · UTC+7)이 표시됩니다." } },
  { id:'site-publish', badge:'mvp',
    t:{ en:'Instant publishing to the site feed (category filters, mobile/desktop responsive)', es:'Publicación inmediata en el feed (filtros por categoría, diseño adaptable móvil/escritorio)', zh:'即时发布到网站信息流（分类筛选·手机/桌面响应式）', ja:'サイトフィードへ即時掲載（カテゴリ絞り込み・モバイル/デスクトップ対応）', ar:'نشر فوري في موجز الموقع (تصفية بالتصنيف، تصميم متجاوب للجوال والحاسوب)', ru:'Мгновенная публикация в ленту сайта (фильтры категорий, адаптивность моб./ПК)', ko:"사이트 피드 즉시 게시 (카테고리 필터·모바일/데스크톱 반응형)" },
    n:{ en:'5 filter chips, mobile-first + wide layout (data-wide), and language/timezone choices saved on this device.', es:'5 chips de filtro, móvil primero + vista ancha (data-wide) y elección de idioma/zona guardada en el dispositivo.', zh:'5 个筛选按钮、移动优先+宽屏布局（data-wide），语言与时区选择保存在本设备。', ja:'フィルター5種、モバイル優先＋ワイド対応（data-wide）、言語・時間帯の選択を端末に保存。', ar:'5 أزرار تصفية، تخطيط للجوال أولًا + شاشة واسعة (data-wide)، وحفظ اللغة والمنطقة على الجهاز.', ru:'5 фильтров, mobile-first + широкая вёрстка (data-wide), выбор языка и пояса сохраняется на устройстве.', ko:"필터 칩, 모바일 우선 + 와이드 레이아웃(data-wide), 언어·시간대 선택이 이 기기에 저장됩니다." } },
  { id:'fan-dispatch', badge:'design',
    t:{ en:'Overseas fan subscriptions & dispatch (Telegram / Discord / Email)', es:'Suscripción y envío a fans internacionales (Telegram / Discord / Email)', zh:'海外粉丝订阅·发送联动（Telegram / Discord / Email）', ja:'海外ファンの購読・配信連携（Telegram / Discord / Email）', ar:'اشتراك وإرسال للجمهور العالمي (Telegram / Discord / Email)', ru:'Подписка и рассылка для зарубежных фанатов (Telegram / Discord / Email)', ko:"해외 팬 구독·발송 연동 (Telegram / Discord / Email)" },
    n:{ en:'Channel, category and language switches with a live message preview work; real sending is not connected yet.', es:'Los interruptores de canal, categoría e idioma con vista previa en vivo funcionan; el envío real aún no está conectado.', zh:'渠道·分类·语言开关与实时消息预览已运作；实际发送尚未接入。', ja:'チャンネル・カテゴリ・言語切替とメッセージのライブプレビューは動作。実送信は未連携。', ar:'مفاتيح القناة والتصنيف واللغة مع معاينة حية تعمل؛ الإرسال الفعلي غير مربوط بعد.', ru:'Переключатели каналов, категорий и языка с живым превью работают; реальная отправка ещё не подключена.', ko:"채널·카테고리·언어 스위치와 실시간 메시지 미리보기가 작동합니다. 실제 발송은 아직 연결되지 않았습니다." } },
  { id:'tos-safe', badge:'design',
    t:{ en:'Terms-safe collection (no scraping; semi-manual Fast Queue)', es:'Recolección conforme a términos (sin scraping; Fast Queue semimanual)', zh:'合规采集结构（禁止擅自爬取·半自动快队列并行）', ja:'利用規約に沿った収集（無断スクレイピング禁止・半自動ファストキュー併用）', ar:'جمع متوافق مع الشروط (بلا كشط؛ قائمة سريعة شبه يدوية)', ru:'Сбор по правилам сервисов (без скрейпинга; полуручная быстрая очередь)', ko:"이용약관 준수 수집 (무단 크롤링 금지·반자동 빠른 큐 병행)" },
    n:{ en:'Fast Queue only processes notices pasted by an operator, extracts times and drafts, and requires manual check-off before publishing.', es:'La Cola rápida solo procesa avisos pegados por el operador: extrae horas y borradores y exige revisión manual antes de publicar.', zh:'快速队列只处理运营者粘贴的公告：提取时间并生成草稿，必须手动勾选核对后才能发布。', ja:'Fast Queueは運営者が貼り付けた告知のみを処理し、時刻抽出・下書き・手動チェック後に公開。', ar:'القائمة السريعة تعالج فقط الإشعارات التي يلصقها المشغّل: تستخرج الأوقات والمسودات وتشترط تحديدًا يدويًا قبل النشر.', ru:'Быстрая очередь обрабатывает только вставленные оператором объявления: извлекает время и черновик, публикация — после ручной отметки.', ko:"빠른 큐는 운영자가 붙여 넣은 공지만 처리하고 시간 추출·초안 작성·수동 체크 후 게시를 요구합니다." } },
  { id:'name-check', badge:'design',
    t:{ en:'Final site name: trademark & domain lookup', es:'Nombre definitivo del sitio: marca y dominio', zh:'网站名称商标·域名最终确认', ja:'サイト名の商標・ドメイン最終確定', ar:'اسم الموقع النهائي: العلامة التجارية والنطاق', ru:'Финальное имя сайта: товарный знак и домен', ko:"사이트 이름 최종 확정: 상표·도메인 조사" },
    n:{ en:'FirstK confirmed. Trademark/domain lookup still to finish (seoulwire.com, kpopsync.com, biaslist.co, biasdrops.com, biasmate.com are taken).', es:'FirstK confirmado. Falta la búsqueda final de marca/dominio (seoulwire.com, kpopsync.com, biaslist.co, biasdrops.com y biasmate.com ya están ocupados).', zh:'FirstK 已确定。商标·域名最终检索待完成（seoulwire.com、kpopsync.com、biaslist.co、biasdrops.com、biasmate.com 已被占用）。', ja:'FirstKに確定。商標・ドメインの最終調査が残り（seoulwire.com、kpopsync.com、biaslist.co、biasdrops.com、biasmate.com は使用中）。', ar:'تم تأكيد FirstK. يتبقى فحص العلامة والنطاق (seoulwire.com وkpopsync.com وbiaslist.co وbiasdrops.com وbiasmate.com مستخدمة).', ru:'FirstK подтверждён. Остаётся финальная проверка товарного знака и домена (seoulwire.com, kpopsync.com, biaslist.co, biasdrops.com, biasmate.com заняты).', ko:"FirstK로 확정. 상표·도메인 최종 조사가 남아 있습니다(seoulwire.com, kpopsync.com, biaslist.co, biasdrops.com, biasmate.com은 사용 중)." } },
  { id:'toss-ui', badge:'mvp',
    t:{ en:'Toss-style ultra-clean UI (light/dark · RTL · live ticker bar · list feed)', es:'Interfaz ultralimpia estilo Toss (claro/oscuro · RTL · ticker en vivo · feed en lista)', zh:'Toss 证券式极简 UI（浅色/深色·RTL·实时行情条·列表信息流）', ja:'Toss証券風の超簡潔UI（ライト/ダーク・RTL・ライブティッカー・リストフィード）', ar:'واجهة بأسلوب Toss فائقة البساطة (فاتح/داكن · RTL · شريط حي · قائمة موجز)', ru:'Сверхлаконичный UI в стиле Toss (светлая/тёмная · RTL · живой тикер · лента-список)', ko:"토스증권식 초간결 UI (라이트/다크 · RTL · 라이브 티커 · 목록 피드)" },
    n:{ en:'This screen: #3182F6 blue, 40px monograms, hairline list rows, live ticker (LIVE · comebacks · verified % · KST clock), light/dark modes, Arabic RTL mirroring.', es:'Esta pantalla: azul #3182F6, monogramas de 40px, filas con líneas finas, ticker en vivo (LIVE · comebacks · % verificado · reloj KST), modo claro/oscuro y espejo RTL en árabe.', zh:'本页面：#3182F6 蓝、40px 字母徽标、细分割线列表行、实时行情条（LIVE·回归·验证率·KST 时钟）、深浅色模式、阿拉伯语 RTL 镜像。', ja:'この画面：#3182F6ブルー、40pxモノグラム、細い区切り線のリスト行、ライブティッカー（LIVE・カムバック・検証率・KST時計）、ライト/ダーク、アラビア語RTLミラー。', ar:'هذه الشاشة: أزرق #3182F6، شعارات 40px، صفوف بخطوط فاصلة رقيقة، شريط حي (مباشر · كومباك · نسبة التوثيق · ساعة KST)، وضع فاتح/داكن، وانعكاس RTL للعربية.', ru:'Этот экран: синий #3182F6, монограммы 40px, строки с тонкими линиями, живой тикер (эфир · камбэки · % проверки · часы KST), светлая/тёмная темы, RTL-зеркало для арабского.', ko:"이 화면: #3182F6 블루, 40px 모노그램, 가는 구분선 목록 행, 라이브 티커(LIVE · 컴백 · 검증률 · KST 시계), 라이트/다크 모드, 아랍어 RTL 미러링." } },
  { id:'db-schema', badge:'design',
    t:{ en:'Locked data schema (immutable KR original · URL-hash dedupe · 6 language fields · Entity dictionary · error reports · latency table)', es:'Esquema de datos fijado (original KR inmutable · dedupe por hash de URL · campos en 6 idiomas · diccionario de entidades · reportes · tabla de latencia)', zh:'数据模型固定（KR 原文不可变 · URL 哈希去重 · 6 语种分字段 · Entity 词典 · 误译举报 · 延迟表）', ja:'データスキーマ固定（KR原文不変・URLハッシュ重複防止・6言語別フィールド・Entity辞書・誤訳通報・遅延テーブル）', ar:'مخطط بيانات مثبت (نص KR الأصلي ثابت · منع التكرار ببصمة URL · حقول لست لغات · قاموس كيانات · بلاغات · جدول زمن الاستجابة)', ru:'Зафиксированная схема данных (неизменный KR-оригинал · дедуп по хэшу URL · поля на 6 языках · словарь сущностей · жалобы · таблица задержек)', ko:"데이터 스키마 고정 (KR 원문 불변 · URL 해시 중복 방지 · 7개 언어 필드 · Entity 사전 · 오류 신고 · 지연 표)" },
    n:{ en:'Design stage: 6-language JSON shape, URL-hash unique key, Entity glossary, report and latency tables drafted next (sibling gate_engine draft exists).', es:'Etapa de diseño: forma JSON en 6 idiomas, clave única hash de URL, glosario de entidades y tablas de reportes/latencia a definir (ya hay borrador del gate).', zh:'设计阶段：6 语种 JSON 结构、URL 哈希唯一键、Entity 词典、举报与延迟表待细化（已有 gate 草稿）。', ja:'設計段階：6言語JSON構造、URLハッシュ一意キー、Entity辞書、通報・遅延テーブルを次に確定（gate草案あり）。', ar:'مرحلة التصميم: بنية JSON بست لغات، مفتاح فريد ببصمة URL، قاموس كيانات، وجداول البلاغات والزمن لاحقًا (مسودة gate موجودة).', ru:'Этап проектирования: 6-язычная JSON-структура, уникальный ключ по хэшу URL, глоссарий сущностей и таблицы жалоб/задержек — далее (черновик gate есть).', ko:"설계 단계: 7개 언어 JSON 구조, URL 해시 유일 키, Entity 용어집, 신고·지연 표를 다음에 확정합니다(gate 초안 있음)." } },
  { id:'publish-gate', badge:'design',
    t:{ en:'Zero-error auto publish-block gate (blocks on date/time/number or proper-noun mismatch, missing source; quarantines rumour keywords as Unconfirmed)', es:'Compuerta automática anti-errores (bloquea por desajuste de fecha/hora/número o nombre propio, o falta de fuente; aísla palabras de rumor como Unconfirmed)', zh:'零误差自动发布拦截门（日期/时间/数字·专有名词不一致或缺少来源时拦截；传闻关键词按 Unconfirmed 隔离）', ja:'誤差ゼロの自動公開ブロックゲート（日付/時刻/数字・固有名詞の不一致や出典欠落でブロック、うわさ語はUnconfirmedとして隔離）', ar:'بوابة منع نشر تلقائية بلا أخطاء (تمنع عند اختلاف التاريخ/الوقت/الرقم أو الاسم أو غياب المصدر؛ وتعزل كلمات الشائعات كـ Unconfirmed)', ru:'Автогейт блокировки публикации (блокирует при расхождении даты/времени/чисел или имён и при отсутствии источника; слухи — в карантин Unconfirmed)', ko:"오차 제로 자동 게시 차단 게이트 (날짜/시간/숫자·고유명사 불일치 및 출처 누락 시 차단, 루머 키워드는 Unconfirmed로 격리)" },
    n:{ en:'Fast Queue currently enforces a manual 4-check gate and the Unconfirmed quarantine; the automated mismatch/source check is in design.', es:'La Cola rápida aplica por ahora una compuerta manual de 4 comprobaciones y la cuarentena Unconfirmed; la comprobación automática está en diseño.', zh:'快速队列目前强制 4 项人工核对门与 Unconfirmed 隔离；自动不一致/来源检查仍在设计中。', ja:'Fast Queueは今のところ手動4項目ゲートとUnconfirmed隔離を強制。自動の不一致・出典チェックは設計中。', ar:'القائمة السريعة تفرض حاليًا بوابة يدوية من 4 فحوص وحجر Unconfirmed؛ فحص التعارض والمصدر التلقائي قيد التصميم.', ru:'Быстрая очередь пока применяет ручной гейт из 4 проверок и карантин Unconfirmed; автоматическая проверка несоответствий и источника — в проекте.', ko:"빠른 큐는 현재 수동 4항목 게이트와 Unconfirmed 격리를 적용합니다. 자동 불일치·출처 검사는 설계 중입니다." } },
  { id:'latency-report', badge:'mvp',
    t:{ en:'Source → post latency (+Xs) shown and mistranslation report button in the MVP', es:'Latencia fuente → publicación (+Xs) visible y botón de reporte de error en el MVP', zh:'原文→发布延迟（+Xs）显示及误译举报按钮已搭载于 MVP', ja:'原文→掲載の遅延（+Xs）表示と誤訳通報ボタンをMVPに搭載', ar:'عرض زمن الاستجابة من المصدر إلى النشر (+Xs) وزر الإبلاغ عن خطأ في MVP', ru:'Показ задержки «источник → пост» (+Xs) и кнопка жалобы на ошибку в MVP', ko:"원문 → 게시 지연(+Xs) 표시 및 오역 신고 버튼을 MVP에 탑재" },
    n:{ en:'Every verified row shows a +18s…+42s badge; the detail sheet has a working report form (time · noun · translation · rumour) saved to localStorage.', es:'Cada fila verificada muestra +18s…+42s; la hoja de detalle tiene un formulario de reporte (hora · nombre · traducción · rumor) guardado en localStorage.', zh:'每条验证行显示 +18s…+42s；详情页有可用举报表单（时间·专有名词·翻译·传闻），存入 localStorage。', ja:'検証済み行に+18s〜+42sバッジを表示。詳細シートには通報フォーム（時間・固有名詞・翻訳・うわさ）がありlocalStorageに保存。', ar:'كل صف موثّق يعرض شارة +18s…+42s؛ وورقة التفاصيل فيها نموذج بلاغ يعمل (وقت · اسم · ترجمة · شائعة) يُحفظ في localStorage.', ru:'Каждая Verified-строка показывает +18s…+42s; в листе деталей работает форма жалобы (время · имя · перевод · слух) с сохранением в localStorage.', ko:"검증된 모든 행에 +18s~+42s 배지가 표시됩니다. 상세 시트에는 신고 양식(시간·고유명사·번역·루머)이 있고 localStorage에 저장됩니다." } },
  { id:'trap-qa-20', badge:'design',
    t:{ en:'Automated QA set of 20 K-pop trap sentences passes (midnight, slang, negation, rumour, altered times)', es:'Set QA automático de 20 frases trampa de K-pop superado (medianoche, jerga, negación, rumor, horas alteradas)', zh:'K-Pop 陷阱句子 20 条自动测试集通过（午夜/缩略语/否定/传闻/时间篡改）', ja:'K-POPの罠文20件の自動テストセット通過（深夜0時・略語・否定・うわさ・時刻改変）', ar:'مجموعة اختبار تلقائية من 20 جملة خادعة في K-Pop (منتصف الليل، عامية، نفي، شائعة، أوقات معدلة)', ru:'Автонабор из 20 ловушек-фраз K-pop (полночь, сленг, отрицание, слух, искажённое время)', ko:"K-Pop 함정 문장 20문항 자동 QA 세트 통과 (자정·축약·부정·루머·시간 조작)" },
    n:{ en:'Design stage: 20 adversarial sentences (00:00 vs 24:00, abbreviations, negative phrasing, rumour wording, timezone tampering) to be scripted as an automated QA suite.', es:'Etapa de diseño: 20 frases adversarias (00:00 vs 24:00, abreviaturas, negación, lenguaje de rumor, manipulación de zona horaria) a guionizar como suite QA.', zh:'设计阶段：把 20 条对抗句（00:00 与 24:00、缩略语、否定表达、传闻措辞、时区篡改）写成自动 QA 用例。', ja:'設計段階：20件の敵対文（00:00と24:00、略語、否定表現、うわさ表現、タイムゾーン改ざん）を自動QAスイート化予定。', ar:'مرحلة التصميم: 20 جملة خادعة (00:00 مقابل 24:00، اختصارات، نفي، صياغة شائعة، تلاعب بالمنطقة الزمنية) تُكتب كاختبار تلقائي.', ru:'Этап проектирования: 20 провокационных фраз (00:00 vs 24:00, сокращения, отрицания, слухи, подмена пояса) — оформить как автотесты QA.', ko:"설계 단계: 20개 대항 문장(00:00 vs 24:00, 줄임말, 부정 표현, 루머 표현, 시간대 조작)을 자동 QA 스위트로 작성할 예정입니다." } },
  { id:'rss-live-pipe', badge:'mvp',
    t:{ en:"Free official RSS live pipeline (Yonhap · Donga · Ilgan Sports · SBS · Soompi · Koreaboo · Google News + hash dedupe)", es:"Pipeline RSS oficial gratuito (Yonhap · Donga · Ilgan Sports · SBS · Soompi · Koreaboo · Google News + dedupe por hash)", zh:"免费官方 RSS 实时采集管道（联合 · 东亚 · 日刊体育 · SBS · Soompi · Koreaboo · Google News + 哈希去重）", ja:"無料の公式RSSライブ収集パイプライン（聯合・東亜・日刊スポーツ・SBS・Soompi・Koreaboo・Google News + ハッシュ重複防止）", ar:"خط أنابيب RSS الرسمي المجاني (يونهاب · دونغا · إلجان سبورتس · SBS · Soompi · Koreaboo · Google News + منع التكرار بالبصمة)", ru:"Бесплатный конвейер официальных RSS (Yonhap · Donga · Ilgan Sports · SBS · Soompi · Koreaboo · Google News + дедуп по хэшу)", ko:"무료 공식 RSS 실시간 수집 파이프라인 (연합 · 동아 · 일간스포츠 · SBS · Soompi · Koreaboo · Google News + 해시 중복 방지)" },
    n:{ en:"Built: today (2026-12-30) 7 feeds returned 469 items → 147 matched → 10 shown as the LIVE RSS snapshot on the Feed screen. Only the GitHub Actions schedule is left to connect.", es:"Construido: hoy (2026-12-30) 7 fuentes devolvieron 469 ítems → 147 coincidencias → 10 mostradas como captura LIVE RSS en el Feed. Solo falta conectar la ejecución programada de GitHub Actions.", zh:"已构建：今日（2026-12-30）7 个源抓取 469 条 → 匹配 147 条 → 10 条作为 LIVE RSS 快照内嵌在 Feed 中。仅剩 GitHub Actions 定时执行待接入。", ja:"構築済み：本日（2026-12-30）7フィードから469件取得 → 147件マッチ → 10件をLIVE RSSスナップショットとしてFeedに内蔵。GitHub Actionsの定期実行接続のみ残り。", ar:"مكتمل: اليوم (2026-12-30) أعادت 7 خلاصات 469 عنصرًا → 147 مطابقة → 10 معروضة كلقطة LIVE RSS في الموجز. يتبقى ربط جدولة GitHub Actions فقط.", ru:"Сделано: сегодня (2026-12-30) 7 лент дали 469 записей → 147 совпадений → 10 показаны как снимок LIVE RSS в ленте. Осталось подключить расписание GitHub Actions.", ko:"구축 완료: 오늘(2026-12-30) 7개 피드에서 469건 수집 → 147건 매칭 → 10건을 Live RSS 스냅샷으로 Feed에 내장했습니다. GitHub Actions 예약 실행 연결만 남았습니다." } },
  { id:'share-card', badge:'mvp',
    t:{ en:'1-second share time card (Canvas PNG · KST + local time · FirstK logo)', es:'Tarjeta horaria para compartir en 1 s (PNG en Canvas · hora KST + local · logo FirstK)', zh:'1 秒分享时间卡（Canvas PNG · KST+本地时间 · FirstK 标志）', ja:'1秒共有用タイムカード（Canvas PNG・KST+現地時刻・FirstKロゴ）', ar:'بطاقة وقت للمشاركة خلال ثانية (Canvas PNG · KST + المحلي · شعار FirstK)', ru:'Шеринг-карточка времени за 1 с (Canvas PNG · KST + местное время · логотип FirstK)', ko:"1초 공유 타임카드 (Canvas PNG · KST+현지 시간 · FirstK 로고)" },
    n:{ en:'In every detail sheet: generates a 1080×1080 card in the chosen language (incl. Arabic RTL) with a PNG download — fully offline.', es:'En cada hoja de detalle: genera una tarjeta 1080×1080 en el idioma elegido (incl. árabe RTL) con descarga PNG, sin conexión.', zh:'在每个详情页：以所选语言（含阿拉伯语 RTL）生成 1080×1080 卡片并可下载 PNG，完全离线。', ja:'各詳細シートで選択言語（アラビア語RTL含む）の1080×1080カードを生成しPNG保存。完全オフライン。', ar:'في كل ورقة تفاصيل: ينشئ بطاقة 1080×1080 باللغة المختارة (بما فيها العربية RTL) مع تنزيل PNG بلا إنترنت.', ru:'В каждом листе деталей: генерирует карточку 1080×1080 на выбранном языке (вкл. арабский RTL) со скачиванием PNG — полностью офлайн.', ko:"모든 상세 시트에서 선택 언어(아랍어 RTL 포함)로 1080×1080 카드를 생성하고 PNG로 저장합니다. 완전 오프라인." } },
  { id:'correction-log', badge:'mvp',
    t:{ en:'Public correction log (before/after · reason · handled time, transparent record)', es:'Registro público de correcciones (antes/después · motivo · hora, registro transparente)', zh:'公开更正日志（修改前/后 · 原因 · 处理时间，透明记录）', ja:'公開訂正ログ（修正前/後・理由・処理時刻を透明に記録）', ar:'سجل تصحيحات علني (قبل/بعد · السبب · وقت المعالجة، سجل شفاف)', ru:'Публичный журнал исправлений (до/после · причина · время, прозрачная запись)', ko:"공개 정정 로그 (수정 전/후 · 사유 · 처리 시각, 투명한 기록)" },
    n:{ en:'Lives at the bottom of this Checklist tab: 2 demo entries plus every report you submit in a detail sheet appears instantly as Received.', es:'Está al final de esta pestaña Checklist: 2 ejemplos y cada reporte enviado desde el detalle aparece al instante como Recibido.', zh:'位于本清单页底部：2 条示范记录，且你在详情中提交的每条举报都会即刻以「已受理」出现。', ja:'このチェックリストタブ下部に設置：デモ2件＋詳細シートで送った報告が「受付済み」として即時追加。', ar:'في أسفل تبويب قائمة التحقق: مثالان تجريبيان وكل بلاغ ترسله من ورقة التفاصيل يظهر فورًا كمستلم.', ru:'Внизу этого чек-листа: 2 демо-записи и каждая жалоба из листа деталей сразу появляется как «Принято».', ko:"체크리스트 탭 하단에 위치: 데모 2건 + 상세 시트에서 보낸 모든 신고가 즉시 ‘접수됨’으로 표시됩니다." } },
  { id:'group-type-filter', badge:'mvp',
    t:{ en:'Boy group / girl group split filter', es:'Filtro separado de chicos / chicas', zh:'男团 · 女团分类筛选', ja:'ボーイズ・ガールズ分離フィルター', ar:'تصفية منفصلة لفرق الأولاد / فرق البنات', ru:'Раздельный фильтр бойз-бэнды / гёрл-бэнды', ko:"남돌 · 여돌 분리 필터" },
    n:{ en:'Feed segment All / Boy Groups / Girl Groups with BG·GG hints on every row, plus a group-type switch in Alert settings.', es:'Segmento Todo / Chicos / Chicas en el feed con marca BG·GG en cada fila, más un interruptor de tipo de grupo en Alertas.', zh:'信息流「全部/男团/女团」分段筛选，每行有 BG·GG 提示，提醒设置里也有组合类型开关。', ja:'フィードに「すべて/ボーイズ/ガールズ」セグメント、各行にBG・GGヒント、アラート設定にも種別切替。', ar:'شريحة الكل / فرق أولاد / فرق بنات في الموجز مع وسم BG·GG على كل صف، ومفتاح نوع الفرقة في التنبيهات.', ru:'Сегмент «Все / Бойз-бэнды / Гёрл-бэнды» в ленте, метки BG·GG в строках и переключатель типа группы в алертах.', ko:"피드의 ‘전체/남돌/여돌’ 세그먼트와 각 행의 남돌·여돌 표시, 알림 설정의 그룹 유형 스위치, 인터뷰·라이브 탭 필터까지 연동됩니다." } },
  { id:'fix-no-clickbait', badge:'mvp',
    t:{ en:'[Complaint 1] 0% community-aggro or sensational translations + original link & rumour block', es:'[Queja 1] 0% de traducciones agresivas o sensacionalistas + enlace original y bloqueo de rumores', zh:'[不满 1] 社区搬运号·刺激性情译 0% + 原文链接与传闻拦截', ja:'【不満1解決】コミュニティのネタ転載・煽り翻訳0% + 原文リンク・うわさ遮断', ar:'[الشكوى 1] صفر ترجمات تحريضية أو مثيرة + رابط المصدر وحجب الشائعات', ru:'[Жалоба 1] 0% сенсационных переводов-пересказов + ссылка на оригинал и блок слухов', ko:"[불만 1] 커뮤니티 요약 계정·자극적 의역 0% + 원문 링크·루머 차단" },
    n:{ en:'Every row opens on the verbatim Korean original and its source link; rumours are quarantined as Unconfirmed and excluded from alerts.', es:'Cada fila se abre sobre el original coreano literal y su enlace; los rumores quedan en cuarentena Unconfirmed fuera de las alertas.', zh:'每行详情都展示韩文原文与来源链接；传闻以 Unconfirmed 隔离并排除在提醒之外。', ja:'各行の詳細で韓国語原文と出典リンクを表示。うわさはUnconfirmedとして隔離し通知から除外。', ar:'كل صف يفتح على النص الكوري الأصلي ورابط المصدر؛ الشائعات تُحجز كـ Unconfirmed وتُستبعد من التنبيهات.', ru:'Каждая строка открывается на дословном KR-оригинале и ссылке; слухи — в карантине Unconfirmed и вне алертов.', ko:"모든 행의 상세는 한국어 원문 그대로와 출처 링크를 먼저 보여 주고, 루머는 Unconfirmed로 격리해 알림에서 제외합니다." } },
  { id:'fix-unlimited-follow', badge:'design',
    t:{ en:'[Complaint 2] Unlimited free artist follows + no change-cooldown limit', es:'[Queja 2] Seguir artistas gratis y sin límite + sin espera para cambiar', zh:'[不满 2] 免费关注艺人不限数量 + 更改无等待限制', ja:'【不満2解決】無料アーティストフォロー無制限 + 変更クールダウンなし', ar:'[الشكوى 2] متابعة فنانين مجانية بلا حد + بلا انتظار عند التغيير', ru:'[Жалоба 2] Бесплатные подписки на артистов без лимита + смена без ожидания', ko:"[불만 2] 무료 아티스트 팔로우 무제한 + 변경 쿨다운 없음" },
    n:{ en:'Design stage: the follow model is specified (unlimited follows, no cooldown) but the follow button is not built into this feed prototype yet.', es:'Etapa de diseño: el modelo de seguimiento está definido (sin límite ni espera) pero el botón de seguir aún no está en este prototipo.', zh:'设计阶段：关注模型已确定（不限数量、无冷却），但关注按钮尚未做进本信息流原型。', ja:'設計段階：フォロー仕様（無制限・クールダウンなし）は定義済みだが、フォローボタンは未実装。', ar:'مرحلة التصميم: نموذج المتابعة محدد (بلا حد ولا انتظار) لكن زر المتابعة غير مبني بعد في هذا النموذج.', ru:'Этап проектирования: модель подписок определена (без лимита и ожидания), но кнопки подписки в прототипе ещё нет.', ko:"설계 단계: 팔로우 모델(무제한·쿨다운 없음)은 정해졌지만 팔로우 버튼은 아직 이 피드 프로토타입에 없습니다." } },
  { id:'fix-no-ads', badge:'mvp',
    t:{ en:'[Complaint 2] 0% full-screen or excessive ads (information-first clean UI)', es:'[Queja 2] 0% de anuncios a pantalla completa o excesivos (UI limpia centrada en la información)', zh:'[不满 2] 全屏/过度广告 0%（信息优先的干净 UI）', ja:'【不満2解決】全画面・過剰広告0%（情報中心のクリーンUI）', ar:'[الشكوى 2] صفر إعلانات ملء الشاشة أو مفرطة (واجهة نظيفة تركّز على المعلومة)', ru:'[Жалоба 2] 0% полноэкранной и навязчивой рекламы (чистый UI, главное — информация)', ko:"[불만 2] 전면·과도 광고 0% (정보 우선 깔끔한 UI)" },
    n:{ en:'No ad slots, pop-ups or sponsored rows anywhere in this prototype — the screen carries only ticker stats, feed rows and controls.', es:'Sin espacios publicitarios, pop-ups ni filas patrocinadas en este prototipo: solo ticker, filas y controles.', zh:'本原型中没有任何广告位、弹窗或赞助行——界面只保留行情条、信息行与控件。', ja:'この試作に広告枠・ポップアップ・記事広告行は一切なし。ティッカー・リスト行・操作系のみ。', ar:'لا مساحات إعلانية ولا نوافذ ولا صفوف مدفوعة في هذا النموذج — الشاشة تحمل الشريط والصفوف والأزرار فقط.', ru:'В прототипе нет рекламных блоков, попапов и спонсорских строк — только тикер, строки ленты и элементы управления.', ko:"이 프로토타입 어디에도 광고 지면·팝업·협찬 행이 없습니다. 화면에는 티커·피드 행·조작 요소만 있습니다." } },
  { id:'fix-no-leak-noise', badge:'mvp',
    t:{ en:'[Complaint 2] Fan-chatter and paid content leaks (Bubble / Weverse) blocked at the source — official/allowed sources only', es:'[Queja 2] Se bloquean al origen los cotilleos y filtraciones de contenido de pago (Bubble / Weverse): solo fuentes oficiales o permitidas', zh:'[不满 2] 从源头阻断闲聊与付费内容（Bubble/Weverse）外泄——仅用官方/许可来源', ja:'【不満2解決】雑談・有料コンテンツ（Bubble／Weverse）の流出を元から遮断 — 公式・許容ソースのみ', ar:'[الشكوى 2] منع الدردشة وتسريب المحتوى المدفوع (Bubble / Weverse) من المصدر — مصادر رسمية أو مسموحة فقط', ru:'[Жалоба 2] Болтовня и утечки платного контента (Bubble / Weverse) отсечены у источника — только официальные/разрешённые источники', ko:"[불만 2] 잡담·유료 콘텐츠(Bubble/Weverse) 유출을 원천 차단 — 공식·허용 출처만" },
    n:{ en:'All sample items come from official notices; the Fast Queue only accepts text an operator pastes, and paid fan-message content is never collected.', es:'Todo el contenido de ejemplo viene de avisos oficiales; la Cola rápida solo acepta texto pegado por el operador y nunca recolecta mensajes de pago.', zh:'全部示例均来自官方公告；快速队列只接收运营者粘贴的文本，绝不采集付费粉丝消息内容。', ja:'サンプルはすべて公式告知由来。Fast Queueは運営者が貼った文だけを処理し、有料ファンメッセージは収集しません。', ar:'كل العناصر التجريبية من إشعارات رسمية؛ القائمة السريعة تقبل نصًا يلصقه المشغّل فقط ولا تجمع محتوى رسائل المعجبين المدفوع أبدًا.', ru:'Все примеры — из официальных объявлений; Быстрая очередь принимает только текст, вставленный оператором, платный контент фанатам не собирается.', ko:"모든 샘플은 공식 공지에서 나왔고 빠른 큐는 운영자가 붙여 넣은 텍스트만 처리하며 유료 팬 메시지 콘텐츠는 수집하지 않습니다." } },
  { id:'fix-rookie-fast-add', badge:'design',
    t:{ en:'[Complaints 2·4] Fast-add queue for rookies & small agencies + real data instead of empty screens', es:'[Quejas 2·4] Cola de alta rápida para rookies y agencias pequeñas + datos reales en lugar de pantallas vacías', zh:'[不满 2·4] 新人与中小公司快速登记队列 + 用真实数据替代空白页面', ja:'【不満2・4解決】新人・中小事務所の迅速登録キュー + 空白画面ではなく実データを表示', ar:'[الشكوى 2·4] قائمة إضافة سريعة للمبتدئين والوكالات الصغيرة + بيانات حقيقية بدل الشاشات الفارغة', ru:'[Жалобы 2·4] Быстрая очередь добавления новичков и малых агентств + реальные данные вместо пустых экранов', ko:"[불만 2·4] 신인·중소 기획사 빠른 등록 큐 + 빈 화면 대신 실제 데이터" },
    n:{ en:'Design stage: the Fast Queue is the manual stand-in for a rookie add-queue, and every category shows real sample rows (no blank state) — auto-enrolment is next.', es:'Etapa de diseño: la Cola rápida sustituye manualmente a la cola de alta de rookies y cada categoría muestra filas reales (sin vacíos); el alta automática es lo siguiente.', zh:'设计阶段：快速队列暂代新人登记队列，每个分类都展示真实示例行（无空白状态）——自动登记待后续。', ja:'設計段階：Fast Queueが新人登録キューの手動版として機能し、全カテゴリに実サンプル行を表示（空画面なし）。自動登録は次段階。', ar:'مرحلة التصميم: القائمة السريعة بديل يدوي لقائمة إضافة المبتدئين، وكل تصنيف يعرض صفوفًا حقيقية (بلا شاشة فارغة) — الإضافة التلقائية لاحقًا.', ru:'Этап проектирования: Быстрая очередь — ручной заменитель очереди добавления новичков, а в каждой категории есть реальные строки (без пустых экранов); авто-добавление — далее.', ko:"설계 단계: 빠른 큐가 신인 등록 큐의 수동 버전이고 모든 카테고리에 실제 샘플 행을 표시합니다(빈 화면 없음). 자동 등록은 다음 단계입니다." } },
  { id:'lang-flags-ko', badge:'mvp',
    t:{ en:"Top flag language bar + 🇰🇷 KO added (7 languages complete)", es:"Barra de idiomas con banderas arriba + 🇰🇷 KO añadido (7 idiomas completos)", zh:"顶部国旗语言栏 + 新增 🇰🇷 KO（7 种语言完整）", ja:"上部の国旗言語バー + 🇰🇷 KO 追加（7言語完成）", ar:"شريط اللغات بالأعلام في الأعلى + إضافة 🇰🇷 KO (7 لغات مكتملة)", ru:"Верхняя панель языков с флагами + добавлен 🇰🇷 KO (7 языков готовы)", ko:"상단 국기 언어 바 + 🇰🇷 KO 추가 (7개 언어 완성)" },
    n:{ en:"🇺🇸 EN · 🇪🇸 ES · 🇨🇳 ZH · 🇯🇵 JA · 🇸🇦 AR (RTL) · 🇷🇺 RU · 🇰🇷 KO — one tap switches the UI, posts, interviews, map and checklist at once.", es:"🇺🇸 EN · 🇪🇸 ES · 🇨🇳 ZH · 🇯🇵 JA · 🇸🇦 AR (RTL) · 🇷🇺 RU · 🇰🇷 KO — un toque cambia la interfaz, los posts, las entrevistas, el mapa y la lista a la vez.", zh:"🇺🇸 EN · 🇪🇸 ES · 🇨🇳 ZH · 🇯🇵 JA · 🇸🇦 AR(RTL) · 🇷🇺 RU · 🇰🇷 KO — 轻点即同时切换界面、帖子、采访、地图与清单。", ja:"🇺🇸 EN · 🇪🇸 ES · 🇨🇳 ZH · 🇯🇵 JA · 🇸🇦 AR(RTL) · 🇷🇺 RU · 🇰🇷 KO — タップ一つでUI・投稿・インタビュー・マップ・チェックリストが同時に切り替わります。", ar:"🇺🇸 EN · 🇪🇸 ES · 🇨🇳 ZH · 🇯🇵 JA · 🇸🇦 AR(RTL) · 🇷🇺 RU · 🇰🇷 KO — نقرة واحدة تبدّل الواجهة والمنشورات والمقابلات والخريطة وقائمة التحقق معًا.", ru:"🇺🇸 EN · 🇪🇸 ES · 🇨🇳 ZH · 🇯🇵 JA · 🇸🇦 AR(RTL) · 🇷🇺 RU · 🇰🇷 KO — одно нажатие переключает интерфейс, посты, интервью, карту и чек-лист.", ko:"🇺🇸 EN · 🇪🇸 ES · 🇨🇳 ZH · 🇯🇵 JA · 🇸🇦 AR(RTL) · 🇷🇺 RU · 🇰🇷 KO — 누르면 UI·게시물·인터뷰·지도·체크리스트가 즉시 해당 언어로 바뀝니다." } },
  { id:'apple-music-ui', badge:'mvp',
    t:{ en:"Apple Music feel + Toss Securities readability redesign", es:"Rediseño con aire de Apple Music + legibilidad de Toss Securities", zh:"Apple Music 质感 + Toss 证券可读性改版", ja:"Apple Music の質感 + Toss証券の可読性へリデザイン", ar:"إعادة تصميم بروح Apple Music + وضوح Toss Securities", ru:"Редизайн в духе Apple Music + читаемость Toss Securities", ko:"애플뮤직 감성 + 토스증권 가독성 리디자인" },
    n:{ en:"Big display type, rounded duotone artwork tiles, translucent blur (20px) bottom tab bar. Light #FFFFFF/#F5F5F7 · dark #000000/#1C1C1E, all text ≥ 4.5:1 contrast, accent #3182F6 kept.", es:"Tipografía display grande, portadas dúotono redondeadas y barra inferior translúcida con desenfoque (20px). Claro #FFFFFF/#F5F5F7 · oscuro #000000/#1C1C1E, contraste ≥ 4.5:1 y acento #3182F6.", zh:"大号展示字体、圆角双色封面瓷砖、半透明模糊（20px）底部标签栏。浅色 #FFFFFF/#F5F5F7 · 深色 #000000/#1C1C1E，文字对比度 ≥ 4.5:1，保留 #3182F6 主色。", ja:"大きなディスプレイ書体、角丸デュオトーンのアートワークタイル、半透明ブラー（20px）の下部タブバー。ライト #FFFFFF/#F5F5F7・ダーク #000000/#1C1C1E、文字コントラスト 4.5:1 以上、アクセント #3182F6 維持。", ar:"خطوط عرض كبيرة، وبطاقات فنية ثنائية اللون بزوايا دائرية، وشريط تبويب سفلي شبه شفاف بضبابية (20px). فاتح #FFFFFF/#F5F5F7 · داكن #000000/#1C1C1E، تباين النص ≥ 4.5:1 مع لون #3182F6.", ru:"Крупная акцидентная типографика, скруглённые дуотон-плитки обложек, полупрозрачная нижняя панель с блюром (20px). Светлая #FFFFFF/#F5F5F7 · тёмная #000000/#1C1C1E, контраст текста ≥ 4.5:1, акцент #3182F6.", ko:"대형 디스플레이 타이포, 둥근 듀오톤 아트워크 타일, 반투명 블러(blur 20px) 하단 탭 바. 라이트 #FFFFFF/#F5F5F7 · 다크 #000000/#1C1C1E, 대비 4.5:1 이상, 포인트 컬러 #3182F6 유지." } },
  { id:'interview-live-tab', badge:'mvp',
    t:{ en:"Interviews & Live tab (when · where · how it went)", es:"Pestaña Entrevistas y en vivo (cuándo · dónde · cómo fue)", zh:"采访 · 直播标签页（何时 · 何地 · 如何进行）", ja:"インタビュー・ライブタブ（いつ・どこで・どう進んだか）", ar:"تبويب المقابلات والبث المباشر (متى · أين · كيف جرى)", ru:"Вкладка «Интервью и эфиры» (когда · где · как прошло)", ko:"인터뷰·라이브 방송 탭 (언제·어디서·어떻게 요약)" },
    n:{ en:"KST ↔ local time auto-conversion, platform (IG / YouTube / Weverse Live, TV·radio, magazine), length & format, key questions & statements, original link — linked to the boy/girl filter with a DEMO badge.", es:"Conversión automática KST ↔ hora local, plataforma (IG / YouTube / Weverse Live, TV·radio, revista), duración y formato, preguntas y declaraciones clave y enlace original, con filtro chicos/chicas y distintivo DEMO.", zh:"KST ↔ 当地时间自动换算、平台（IG / YouTube / Weverse Live、电视·电台、杂志）、时长与形式、核心提问与发言、原文链接，并联动男团/女团筛选与 DEMO 标识。", ja:"KST ↔ 現地時刻の自動変換、プラットフォーム（IG / YouTube / Weverse Live、TV・ラジオ、雑誌）、長さ・形式、主な質問と発言、原文リンク。ボーイズ／ガールズフィルター連動、DEMO表記付き。", ar:"تحويل تلقائي KST ↔ الوقت المحلي، المنصة (IG / YouTube / Weverse Live، تلفزيون·راديو، مجلة)، المدة والصيغة، أهم الأسئلة والتصريحات، والرابط الأصلي — مرتبط بتصفية الأولاد/البنات مع وسم DEMO.", ru:"Автоконвертация KST ↔ местное время, платформа (IG / YouTube / Weverse Live, ТВ·радио, журнал), длительность и формат, ключевые вопросы и заявления, ссылка на оригинал — связано с фильтром бойз/гёрлз и меткой DEMO.", ko:"KST ↔ 현지 시간 자동 변환, 플랫폼(IG·YouTube·Weverse Live, TV/라디오, 매거진), 길이·형식, 핵심 질문·발언 요약, 원문 링크. 남돌/여돌 필터 연동 + DEMO 표시." } },
  { id:'official-schedule-map', badge:'mvp',
    t:{ en:"Official schedule map · last official check by venue (no private locations)", es:"Mapa de horarios oficiales · última verificación oficial por recinto (sin ubicaciones privadas)", zh:"官方日程地图 · 各场馆最后一次官方确认（不含私人位置）", ja:"公式スケジュールマップ · 会場ごとの最終公式確認（私的な場所は除外）", ar:"خريطة الجدول الرسمي · آخر تحقق رسمي لكل مكان (بلا مواقع خاصة)", ru:"Карта официальных событий · последняя официальная проверка по площадкам (без личных локаций)", ko:"공식 스케줄 지도 · 마지막 공식 확인 위치 (사적 위치 제외)" },
    n:{ en:"An inline SVG East Asia map (no external map API) with 7 official public-venue pins. Tapping a pin opens group, boy/girl, venue/city, last official check (KST ↔ local), next official schedule and official source link. The safety policy badge stays at the top.", es:"Mapa SVG de Asia Oriental en línea (sin API externa) con 7 pines de lugares públicos oficiales. Al tocar un pin se abre grupo, tipo, recinto/ciudad, última verificación oficial (KST ↔ local), próximo horario oficial y enlace a la fuente oficial. El aviso de política queda arriba.", zh:"内联 SVG 东亚地图（不使用外部地图 API），标出 7 个官方公开场馆图钉。点按图钉即可打开组合、男团/女团、场馆·城市、最后一次官方确认时间（KST ↔ 当地）、下一项官方日程与官方来源链接。顶部固定安全政策徽章。", ja:"インラインSVGの東アジア地図（外部地図APIなし）に公式公開会場のピン7箇所。ピンを押すとグループ・ボーイズ／ガールズ・会場／都市・最終公式確認時刻（KST ↔ 現地）・次の公式予定・公式出典リンクが開きます。上部に安全ポリシーを常時表示。", ar:"خريطة SVG شرق آسيوية مدمجة (بلا واجهة خرائط خارجية) مع 7 دبابيس لأماكن عامة رسمية. النقر على الدبوس يفتح الفرقة والنوع والمكان/المدينة وآخر تحقق رسمي (KST ↔ المحلي) والموعد الرسمي التالي ورابط المصدر الرسمي، مع شارة السياسة في الأعلى.", ru:"Встроенная SVG-карта Восточной Азии (без внешних карт-API) с 7 метками официальных публичных площадок. Нажатие на метку открывает группу, тип, площадку/город, последнюю официальную проверку (KST ↔ местное), следующее официальное событие и ссылку на официальный источник. Политика безопасности — всегда сверху.", ko:"인라인 SVG 동아시아 지도(외부 지도 API 없음) 위에 공식 공개 장소 핀 7곳. 핀을 누르면 그룹·남돌/여돌·공연장·도시·마지막 공식 확인 시각(KST↔현지)·다음 공식 일정·공식 출처 링크가 열립니다. 상단에 안전 정책 배지를 고정 표시." } }
];

/* ---------- time math (exact fixed offsets from KST) ---------- */
var DAY = 86400000;
function shiftParts(ms, offMin){
  var d = new Date(ms + offMin*60000);
  return { y:d.getUTCFullYear(), mo:d.getUTCMonth(), d:d.getUTCDate(), wd:d.getUTCDay(), h:d.getUTCHours(), mi:d.getUTCMinutes(), s:d.getUTCSeconds() };
}
var MON = {
  en:['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'],
  es:['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'],
  zh:['1月','2月','3月','4月','5月','6月','7月','8月','9月','10月','11月','12月'],
  ja:['1月','2月','3月','4月','5月','6月','7月','8月','9月','10月','11月','12月'],
  ar:['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'],
  ru:['янв','фев','мар','апр','май','июн','июл','авг','сен','окт','ноя','дек'],
  ko:['1월','2월','3월','4월','5월','6월','7월','8월','9월','10월','11월','12월']
};
var WKD = {
  en:['Sun','Mon','Tue','Wed','Thu','Fri','Sat'],
  es:['dom','lun','mar','mié','jue','vie','sáb'],
  zh:['周日','周一','周二','周三','周四','周五','周六'],
  ja:['日','月','火','水','木','金','土'],
  ar:['الأحد','الاثنين','الثلاثاء','الأربعاء','الخميس','الجمعة','السبت'],
  ru:['вс','пн','вт','ср','чт','пт','сб'],
  ko:['일','월','화','수','목','금','토']
};
function fmtTime(p, lang){
  if(lang === 'en'){ var h = p.h % 12; if(h === 0) h = 12; return h + ':' + pad2(p.mi) + ' ' + (p.h < 12 ? 'AM' : 'PM'); }
  return pad2(p.h) + ':' + pad2(p.mi);
}
function fmtDateShort(p, lang){
  switch(lang){
    case 'es': return p.d + ' ' + MON.es[p.mo] + ' (' + WKD.es[p.wd] + ')';
    case 'zh': return (p.mo + 1) + '月' + p.d + '日 (' + WKD.zh[p.wd] + ')';
    case 'ja': return (p.mo + 1) + '月' + p.d + '日(' + WKD.ja[p.wd] + ')';
    case 'ar': return p.d + ' ' + MON.ar[p.mo] + ' (' + WKD.ar[p.wd] + ')';
    case 'ru': return p.d + ' ' + MON.ru[p.mo] + ' (' + WKD.ru[p.wd] + ')';
    case 'ko': return (p.mo + 1) + '월 ' + p.d + '일 (' + WKD.ko[p.wd] + ')';
    default: return MON.en[p.mo] + ' ' + p.d + ' (' + WKD.en[p.wd] + ')';
  }
}
function fmtDateFull(p, lang){
  switch(lang){
    case 'es': return p.d + ' ' + MON.es[p.mo] + ' ' + p.y + ' (' + WKD.es[p.wd] + ')';
    case 'zh': return p.y + '年' + (p.mo + 1) + '月' + p.d + '日 (' + WKD.zh[p.wd] + ')';
    case 'ja': return p.y + '年' + (p.mo + 1) + '月' + p.d + '日(' + WKD.ja[p.wd] + ')';
    case 'ar': return p.d + ' ' + MON.ar[p.mo] + ' ' + p.y + ' (' + WKD.ar[p.wd] + ')';
    case 'ru': return p.d + ' ' + MON.ru[p.mo] + ' ' + p.y + ' (' + WKD.ru[p.wd] + ')';
    case 'ko': return p.y + '년 ' + (p.mo + 1) + '월 ' + p.d + '일 (' + WKD.ko[p.wd] + ')';
    default: return MON.en[p.mo] + ' ' + p.d + ', ' + p.y + ' (' + WKD.en[p.wd] + ')';
  }
}
function fmtStamp(p){ return p.y + '.' + pad2(p.mo + 1) + '.' + pad2(p.d) + ' ' + pad2(p.h) + ':' + pad2(p.mi); }
function isoKst(ms){ var p = shiftParts(ms, 540); return p.y + '-' + pad2(p.mo + 1) + '-' + pad2(p.d) + 'T' + pad2(p.h) + ':' + pad2(p.mi) + ':00+09:00'; }
function kstToMs(y, mo, d, h, mi){ return Date.UTC(y, mo - 1, d, h, mi, 0, 0) - 540*60000; }
function cdParts(target, now){
  var d = target - now; if(d <= 0) return null;
  var days = Math.floor(d / DAY); d -= days * DAY;
  var h = Math.floor(d / 3600000); d -= h * 3600000;
  var mi = Math.floor(d / 60000); d -= mi * 60000;
  return { days:days, h:h, mi:mi, s:Math.floor(d / 1000) };
}
function cdCompact(ms, now){
  var c = cdParts(ms, now); if(!c) return null;
  return c.days > 0 ? 'D-' + c.days + ' ' + pad2(c.h) + ':' + pad2(c.mi) : pad2(c.h) + ':' + pad2(c.mi) + ':' + pad2(c.s);
}
function diffStr(zone){
  var d = (zone.off - 540) / 60;
  if(d === 0) return '±0h';
  return (d > 0 ? '+' : '−') + Math.abs(d) + 'h';
}

/* ---------- state ---------- */
function validLang(l){ return LANGS.indexOf(l) >= 0; }
function loadTemps(){
  var out = [];
  try{
    for(var i = 0; i < localStorage.length; i++){
      var k = localStorage.key(i);
      if(k && k.indexOf(LS.tmpP) === 0){
        try{ var p = JSON.parse(localStorage.getItem(k)); if(p && p.id){ p._key = k; out.push(p); } }catch(e){}
      }
    }
  }catch(e){}
  out.sort(function(a,b){ return (b.createdAt || Date.parse(b.publishedAt) || 0) - (a.createdAt || Date.parse(a.publishedAt) || 0); });
  return out;
}
var state = {
  lang: (function(){ try{ var l = localStorage.getItem(LS.lang); return validLang(l) ? l : 'en'; }catch(e){ return 'en'; } })(),
  tz: (function(){ try{ var z = localStorage.getItem(LS.tz); return zoneById(z).id === z ? z : 'KST'; }catch(e){ return 'KST'; } })(),
  tab: (function(){ try{ var t = sessionStorage.getItem(LS.tab); return ['feed','live','map','queue','more'].indexOf(t) >= 0 ? t : 'feed'; }catch(e){ return 'feed'; } })(),
  moreTab: (function(){ try{ var m = sessionStorage.getItem(LS.more); return m === 'checklist' ? 'checklist' : 'alerts'; }catch(e){ return 'alerts'; } })(),
  filter: 'all',
  gender: 'all',
  livePlat: 'all',
  hidePast: true, biasOnly: false, rssOrig: {},
  pinId: null,
  alertLang: 'en',
  alertGroup: 'all',
  alertCats: {}, alertCh: {},
  temps: [],
  chk: {}, chkFilter: 'all',
  hero: null, openId: null
};
state.alertLang = (function(){ try{ var l = localStorage.getItem(LS.alertLang); return validLang(l) ? l : state.lang; }catch(e){ return state.lang; } })();
state.alertGroup = (function(){ try{ var g = localStorage.getItem(LS.group); return (g === 'boy' || g === 'girl') ? g : 'all'; }catch(e){ return 'all'; } })();
CATS.forEach(function(c){ state.alertCats[c.id] = readBool(LS.catP + c.id, true); });
state.alertCh.telegram = readBool(LS.chP + 'telegram', true);
state.alertCh.discord = readBool(LS.chP + 'discord', false);
state.alertCh.email = readBool(LS.chP + 'email', false);
state.temps = loadTemps();
state.hidePast = readBool(LS.hidePast, true);
CHK_ITEMS.forEach(function(it){ state.chk[it.id] = readBool(LS.chkP + it.id, false); });

var Q = { text:'', presetId:null, cat:'comeback', times:[], group:null, member:null, place:null, url:null, checks:{ name:false, time:false, src:false, tone:false }, draftLang:null, startedAt:0 };
var sheetUI = { formOpen:false, type:null, memo:'' };

/* ---------- string + data helpers ---------- */
function T(key){ var e = STR[key]; if(!e) return key; return e[state.lang] || e.en || key; }
function Td(key, lang){ var e = STR[key]; if(!e) return key; return e[lang] || e.en || key; }
function catLabel(catId, lang){ var c = null; for(var i=0;i<CATS.length;i++){ if(CATS[i].id===catId) c = CATS[i]; } if(!c) return catId; var e = STR[c.key]; return e[(lang||state.lang)] || e.en; }
function catColor(catId){ for(var i=0;i<CATS.length;i++){ if(CATS[i].id===catId) return CATS[i].color; } return 'var(--blue)'; }
function allPosts(){ return state.temps.concat(POSTS); }
function getPost(id){ var a = allPosts(); for(var i=0;i<a.length;i++){ if(a[i].id === id) return a[i]; } return null; }
function nextTime(p, now){
  if(!p.times || !p.times.length) return null;
  var best = null;
  for(var i=0;i<p.times.length;i++){ var ms = Date.parse(p.times[i].at); if(ms > now && (!best || ms < best.ms)) best = { ms:ms, t:p.times[i] }; }
  return best;
}
function nextEvent(now){
  var a = allPosts(), best = null, past = null;
  for(var i=0;i<a.length;i++){
    var p = a[i]; if(!p.verified || !p.times || !p.times.length) continue;
    for(var j=0;j<p.times.length;j++){
      var ms = Date.parse(p.times[j].at);
      if(ms > now && (!best || ms < best.ms)) best = { ms:ms, post:p, t:p.times[j], idx:j, past:false };
      if(!past || ms > past.ms) past = { ms:ms, post:p, t:p.times[j], idx:j, past:true };
    }
  }
  return best || past;
}
function reportCount(pid){
  var n = 0;
  try{ for(var i=0;i<localStorage.length;i++){ var k = localStorage.key(i); if(k && k.indexOf(LS.repP + pid + '_') === 0) n++; } }catch(e){}
  return n;
}

/* ---------- icons ---------- */
var IC = {
  check:'<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7"/></svg>',
  alert:'<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M12 4v10"/><circle cx="12" cy="19" r=".8" fill="currentColor"/></svg>',
  chev:'<svg class="chev flip" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>',
  x:'<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  arrow:'<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
  link:'<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.5 1.5"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.5-1.5"/></svg>',
  ext:'<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
  flag:'<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 21V4"/><path d="M5 5h11l-1.5 3.5L16 12H5"/></svg>',
  trash:'<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>',
  pass:'<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.7 2.7L16 9.5"/></svg>',
  fail:'<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/></svg>',
  na:'<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8 12h8"/></svg>',
  tg:'<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 4 3 11l6 2.5L11 20l4-6 6-10z"/><path d="M9 13.5 21 4"/></svg>',
  dc:'<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 6h8a4 4 0 0 1 4 4v5a3 3 0 0 1-3 3l-1.5-1.5H8.5L7 18a3 3 0 0 1-3-3v-5a4 4 0 0 1 4-4z"/><circle cx="9" cy="12" r=".9" fill="currentColor"/><circle cx="15" cy="12" r=".9" fill="currentColor"/></svg>',
  mail:'<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="M4 7l8 6 8-6"/></svg>',
  image:'<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="1.6"/><path d="M4 17l5-4 3 2.5 3-2.5 5 4"/></svg>',
  heart:'<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20.5S4.5 15.6 4.5 9.9A4.1 4.1 0 0 1 12 7.5a4.1 4.1 0 0 1 7.5 2.4c0 5.7-7.5 10.6-7.5 10.6z"/></svg>',
  rss:'<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M5 11a8 8 0 0 1 8 8"/><path d="M5 5a14 14 0 0 1 14 14"/><circle cx="6.5" cy="18" r="1.5" fill="currentColor" stroke="none"/></svg>'
};

/* ---------- render: chrome ---------- */
function applyLangAttrs(){
  document.documentElement.lang = LANG_ATTR[state.lang] || 'en';
  document.documentElement.dir = state.lang === 'ar' ? 'rtl' : 'ltr';
}
function applyI18n(){
  $$('[data-i18n]').forEach(function(el){ el.textContent = T(el.getAttribute('data-i18n')); });
  $$('[data-i18n-ph]').forEach(function(el){ el.setAttribute('placeholder', T(el.getAttribute('data-i18n-ph'))); });
  $$('[data-i18n-aria]').forEach(function(el){ el.setAttribute('aria-label', T(el.getAttribute('data-i18n-aria'))); });
}
function renderLangSeg(){
  /* flag + code for all 7 languages; AR sets dir=rtl, KO completes the set */
  $('#langSeg').innerHTML = LANGS.map(function(l){
    return '<button type="button" class="lang-btn" data-lang="' + l + '" aria-pressed="' + (l === state.lang) + '" lang="' + l + '" aria-label="' + esc(LANG_NAME[l]) + '">' +
      '<span class="lg-flag" aria-hidden="true">' + LANG_FLAG[l] + '</span>' +
      '<span class="lg-code">' + LANG_CODE[l] + '</span></button>';
  }).join('');
}
function renderTzRow(){
  /* v2 fix: show each zone's STANDARD UTC offset (KST UTC+9 · UTC UTC+0 · EST UTC-5 · PST UTC-8 · JST UTC+9 · WIB UTC+7)
     — v1 wrongly printed the offset relative to KST (UTC+0 / UTC-9 / UTC-14 ...). */
  $('#tzRow').innerHTML = ZONES.map(function(z){
    var lbl = 'UTC' + (z.off >= 0 ? '+' : '-') + Math.abs(z.off / 60);
    return '<button type="button" class="tz-chip" data-tz="' + z.id + '" aria-pressed="' + (z.id === state.tz) + '" title="' + esc(z.name[state.lang] || z.id) + '"><span>' + z.id + '</span><i>' + lbl + '</i></button>';
  }).join('');
}
function renderTicker(){
  var now = Date.now(), a = allPosts(), ver = 0, live = 0, cb = 0;
  a.forEach(function(p){ if(p.verified){ ver++; if(p.cat === 'iglive' && nextTime(p, now)) live++; if(p.cat === 'comeback') cb++; } });
  $('#tkLive').textContent = live;
  $('#tkComeback').textContent = cb;
  $('#tkPass').textContent = (a.length ? Math.round(ver / a.length * 100) : 0) + '%';
  tickKst(now);
}
function tickKst(now){
  var kp = shiftParts(now || Date.now(), 540);
  $('#tkKst').textContent = 'KST ' + pad2(kp.h) + ':' + pad2(kp.mi) + ':' + pad2(kp.s);
}

/* ---------- render: feed ---------- */
function renderNextUp(){
  var now = Date.now(); var ev = nextEvent(now); var host = $('#nextup');
  if(!ev){ host.innerHTML = ''; state.hero = null; return; }
  state.hero = { id: ev.post.id, ms: ev.ms, past: ev.past };
  var p = ev.post, lang = state.lang, zone = zoneById(state.tz);
  var lp = shiftParts(ev.ms, zone.off);
  var c = ev.past ? null : cdParts(ev.ms, now);
  var when = fmtDateShort(lp, lang) + ' · ' + fmtTime(lp, lang) + ' ' + zone.id;
  var kicker = ev.past ? T('latest') : T('nextUp');
  host.innerHTML = '<button type="button" class="nextup" data-open-post="' + p.id + '">' +
      artTile(p.mono || '?', p.tint || 'blue', 72) +
      '<span class="nu-main">' +
        '<span class="nu-kicker">' + esc(kicker) + ' · ' + esc(catLabel(p.cat)) + '</span>' +
        '<span class="nu-title">' + esc(p.title[lang]) + '</span>' +
        '<span class="nu-when"><bdi>' + esc(when) + '</bdi></span>' +
      '</span>' +
      '<span class="nu-side">' +
        (c ? '<span class="nu-d"><bdi id="nuDays">D-' + c.days + '</bdi></span><span class="nu-hms"><bdi id="nuHms">' + pad2(c.h) + ':' + pad2(c.mi) + ':' + pad2(c.s) + '</bdi></span>'
           : '<span class="nu-d">' + esc(T('ended')) + '</span>') +
      '</span>' +
    '</button>';
}
function renderGenderSeg(){
  /* one shared boy/girl filter drives the Feed AND the Interviews · Live tab */
  var opts = [['all','g_all'],['boy','g_boy'],['girl','g_girl']];
  var html = opts.map(function(o){
    return '<button type="button" data-gender="' + o[0] + '" aria-pressed="' + (state.gender === o[0]) + '">' + esc(T(o[1])) + '</button>';
  }).join('');
  ['#genderSeg', '#liveGenderSeg'].forEach(function(sel){ var el = $(sel); if(el) el.innerHTML = html; });
}
function renderFilters(){
  var a = allPosts().filter(function(p){ return state.gender === 'all' || p.groupType === state.gender; });
  var counts = { all:a.length };
  CATS.forEach(function(c){ counts[c.id] = a.filter(function(p){ return p.cat === c.id; }).length; });
  var html = '<button type="button" class="fchip" data-filter="all" aria-pressed="' + (state.filter === 'all') + '">' + esc(T('c_all')) + ' <i>' + counts.all + '</i></button>';
  CATS.forEach(function(c){
    html += '<button type="button" class="fchip" data-filter="' + c.id + '" aria-pressed="' + (state.filter === c.id) + '"><i class="cdot" style="--c:' + c.color + '"></i>' + esc(catLabel(c.id)) + ' <i>' + counts[c.id] + '</i></button>';
  });
  html += '<button type="button" class="fchip fchip-bias" data-bias-only aria-pressed="' + (state.biasOnly ? 'true' : 'false') + '">' + IC.heart + '<span>' + esc(T('myBias')) + '</span> <i>' + BIAS.count() + '</i></button>';
  $('#filterRow').innerHTML = html;
}
function visiblePosts(){
  return allPosts().filter(function(p){
    if(state.filter !== 'all' && p.cat !== state.filter) return false;
    if(state.gender !== 'all' && p.groupType !== state.gender) return false;
    if(state.biasOnly){
      var gv = p.entity && p.entity.group && p.entity.group.v;
      if(!gv || !BIAS.has(BIAS.canon(gv))) return false;
    }
    return true;
  });
}
function rowHTML(p, now){
  var lang = state.lang, zone = zoneById(state.tz);
  var nt = p.verified ? nextTime(p, now) : null;
  var pt = (p.times && p.times.length) ? p.times[p.primary || 0] : null;
  var side;
  if(pt){
    var lp = shiftParts(Date.parse(pt.at), zone.off);
    var cd = nt ? cdCompact(nt.ms, now) : null;
    side = '<span class="side-time"><bdi>' + esc(fmtTime(lp, lang)) + '</bdi></span>' +
           '<span class="side-date"><bdi>' + esc(fmtDateShort(lp, lang)) + ' · ' + zone.id + '</bdi></span>' +
           '<span class="side-cd' + (cd ? '' : ' muted') + '"><bdi data-cd="' + p.id + '">' + esc(cd || T('ended')) + '</bdi></span>';
  } else {
    side = '<span class="side-time muted">—</span><span class="side-date">' + esc(T('noTime')) + '</span>';
  }
  var badges = '';
  if(p.temp) badges += '<span class="badge temp">TEMP</span>';
  if(p.verified) badges += '<span class="badge ok">' + IC.check + 'Verified</span>';
  else badges += '<span class="badge warn">' + IC.alert + 'Unconfirmed</span>';
  if(p.latency != null) badges += '<span class="badge lat" title="' + esc(T('latencyLbl')) + ' +' + p.latency + 's"><bdi>+' + p.latency + 's</bdi></span>';
  return '<button type="button" class="row' + (p.verified ? '' : ' unconf') + '" data-open-post="' + p.id + '">' +
      artTile(p.mono || '?', p.tint || 'blue', 56) +
      '<span class="row-main">' +
        '<span class="row-meta"><span class="cat"><i class="cdot" style="--c:' + catColor(p.cat) + '"></i>' + esc(catLabel(p.cat)) + '</span><span class="gtype">' + esc(T(p.groupType === 'boy' ? 'gb_short' : 'gg_short')) + '</span>' + badges + '</span>' +
        '<span class="row-title">' + esc(p.title[lang]) + '</span>' +
        '<span class="row-sum">' + esc(p.summary[lang]) + '</span>' +
      '</span>' +
      '<span class="row-side">' + side + '</span>' + IC.chev +
    '</button>';
}
function renderFeed(){
  var now = Date.now(), list = visiblePosts(), el = $('#feedList');
  if(!list.length){ el.innerHTML = '<p class="empty">' + esc(state.biasOnly ? (BIAS.count() ? T('noItems') : T('biasEmpty')) : T('noItems')) + '</p>'; return; }
  el.innerHTML = list.map(function(p){ return rowHTML(p, now); }).join('');
}

/* ---------- render: detail sheet ---------- */
function renderSheet(p){
  var lang = state.lang, zone = zoneById(state.tz), now = Date.now();
  var h = '<div class="sheet-handle" aria-hidden="true"></div>' +
    '<div class="sheet-top"><span class="sheet-kicker"><i class="cdot" style="--c:' + catColor(p.cat) + '"></i>' + esc(catLabel(p.cat)) + ' · No.' + esc(p.serial) + '</span>' +
    '<button type="button" class="xbtn" id="sheetClose" aria-label="' + esc(T('close')) + '">' + IC.x + '</button></div>' +
    '<div class="sheet-hero">' + artTile(p.mono || '?', p.tint || 'blue', 44) + '<h2 class="sheet-title" id="sheetTitle">' + esc(p.title[lang]) + '</h2></div>' +
    '<p class="sheet-sum">' + esc(p.summary[lang]) + '</p>' +
    '<div class="srow-meta">' +
      (p.temp ? '<span class="badge temp">TEMP</span>' : '') +
      (p.verified ? '<span class="badge ok">' + IC.check + 'Verified</span>' : '<span class="badge warn">' + IC.alert + 'Unconfirmed</span>') +
      (p.latency != null ? '<span class="badge lat"><bdi>+' + p.latency + 's</bdi></span><span class="meta-t">' + esc(T('latencyLbl')) + '</span>' : '') +
    '</div>';
  h += sheetBiasHTML(p);
  if(!p.verified){
    h += '<div class="quar" role="note"><b>' + esc(T('quarantineHead')) + '</b><p>' + esc(T('quarantineBody')) + '</p></div>';
  }
  /* 01 original */
  h += '<div class="sblock"><div class="sblock-h"><span class="snum">01</span><span>' + esc(T('secOriginal')) + '</span></div>' +
       '<div class="orig" dir="ltr" lang="ko">' + esc(p.original) + '</div></div>';
  /* 02 source */
  h += '<div class="sblock"><div class="sblock-h"><span class="snum">02</span><span>' + esc(T('secSource')) + '</span></div>' +
       '<div><div class="src-name">' + esc(p.source.name[lang] || p.source.name.en) + '</div>' +
       (p.source.handle || p.source.domain ? '<div class="src-handle"><bdi>' + esc(p.source.handle || p.source.domain) + '</bdi></div>' : '') + '</div>';
  if(p.source.url){
    h += '<a class="link-btn" id="srcLink" href="' + esc(p.source.url) + '" target="_blank" rel="noopener">' + IC.link + '<span>' + esc(T('openSource')) + ' · ' + esc(p.source.domain || '') + '</span>' + IC.ext + '</a>';
    h += '<p class="note">' + esc(p.temp ? T('tempMeta') : T('sampleNote')) + '</p>';
  } else {
    h += '<p class="note">' + esc(T('noUrl')) + '</p>';
  }
  h += '</div>';
  /* 03 time compare */
  h += '<div class="sblock"><div class="sblock-h"><span class="snum">03</span><span>' + esc(T('secTime')) + '</span><span class="diff"><bdi>' + zone.id + ' = KST ' + diffStr(zone) + '</bdi></span></div>';
  if(p.times && p.times.length){
    p.times.forEach(function(t){
      var ms = Date.parse(t.at), kp = shiftParts(ms, 540), lp = shiftParts(ms, zone.off);
      var lbl = LBL[t.k] ? (LBL[t.k][lang] || LBL[t.k].en) : T('fTime');
      h += '<div class="trow"><div class="trow-lbl">' + esc(lbl) + '</div><div class="tcmp">' +
           '<div class="tcol"><span class="tc-k">' + esc(T('kstRaw')) + '</span><span class="tc-v"><bdi>' + esc(fmtTime(kp, lang)) + '</bdi></span><span class="tc-d"><bdi>' + esc(fmtDateFull(kp, lang)) + '</bdi></span></div>' +
           '<span class="tc-arrow flip">' + IC.arrow + '</span>' +
           '<div class="tcol"><span class="tc-k">' + zone.id + ' · ' + esc(T('localCol')) + '</span><span class="tc-v blue"><bdi>' + esc(fmtTime(lp, lang)) + '</bdi></span><span class="tc-d"><bdi>' + esc(fmtDateFull(lp, lang)) + '</bdi></span></div>' +
           '</div></div>';
    });
  } else {
    h += '<div class="orig noTimes">' + esc(T('noTimesBox')) + '</div>';
  }
  h += '</div>';
  /* 04 entity lock */
  var keys = [['group','entGroup'],['member','entMember'],['time','entTime'],['place','entPlace']];
  var pass = 0, rows = '';
  keys.forEach(function(kv){
    var key = kv[0], e = (p.entity && p.entity[key]) ? p.entity[key] : { s:'na' };
    var val = e.v || '';
    if(key === 'time' && p.times && p.times.length && e.s !== 'fail'){
      var kp2 = shiftParts(Date.parse(p.times[p.primary || 0].at), 540);
      val = 'KST ' + fmtStamp(kp2);
    }
    if(e.s === 'fail'){ val = T(key === 'group' ? 'fGroupFail' : key === 'member' ? 'fMemberFail' : key === 'time' ? 'fTimeFail' : 'fPlaceFail'); }
    if(e.s === 'na'){ val = (key === 'member') ? T('naMember') : '—'; }
    if(e.s === 'pass') pass++;
    var icon = e.s === 'pass' ? IC.pass : e.s === 'fail' ? IC.fail : IC.na;
    var st = e.s === 'pass' ? T('stPass') : e.s === 'fail' ? T('stFail') : T('stNa');
    rows += '<div class="erow"><span class="e-ic ' + e.s + '">' + icon + '</span>' +
      '<span class="e-main"><span class="e-lbl">' + esc(T(kv[1])) + '</span><span class="e-val">' + esc(val) + '</span></span>' +
      '<span class="e-st ' + e.s + '">' + esc(st) + '</span></div>';
  });
  h += '<div class="sblock"><div class="sblock-h"><span class="snum">04</span><span>' + esc(T('secEntity')) + '</span></div>' +
       '<div class="ent">' + rows + '</div>' +
       '<div class="elock-sum"><bdi>' + pass + ' / 4</bdi> ' + esc(T('entMatched')) + '</div></div>';
  /* checked-at meta */
  var cms = p.checkedAt ? Date.parse(p.checkedAt) : now;
  var cp = shiftParts(cms, zone.off);
  h += '<p class="checked">' + esc(T('checkedAt')) + ' <bdi>' + esc(fmtDateFull(cp, lang)) + ' ' + esc(fmtTime(cp, lang)) + ' ' + zone.id + '</bdi> · ' + esc(p.temp ? T('tempMeta') : T('verifiedMethod')) + '</p>';
  /* share time card */
  h += '<div class="sblock" style="border-top:0;padding-top:4px;margin-top:10px">' +
    '<button type="button" class="share-btn" id="shareBtn">' + IC.image + esc(T('shareBtn')) + '</button>' +
    '<div id="shareBox"></div></div>';
  /* temp delete */
  if(p.temp){
    h += '<button type="button" class="del-btn" id="delTemp">' + IC.trash + esc(T('deleteTemp')) + '</button>';
  }
  /* report form */
  var rc = reportCount(p.id);
  h += '<div class="sblock" style="border-top:0;padding-top:4px;margin-top:10px">' +
    '<button type="button" class="report-btn" id="reportToggle" aria-expanded="' + (sheetUI.formOpen ? 'true' : 'false') + '">' + IC.flag + '<span>' + esc(T('reportBtn')) + '</span>' +
    (rc ? '<span class="rc-badge" title="' + esc(T('repCount')) + '">' + rc + '</span>' : '') + '</button>';
  h += '<form class="report-form" id="reportForm"' + (sheetUI.formOpen ? '' : ' hidden') + ' novalidate>' +
    '<div class="rf-head">' + esc(T('reportHead')) + '</div>' +
    '<p class="rf-desc">' + esc(T('reportDesc')) + '</p>' +
    '<div class="rchips" role="group" aria-label="' + esc(T('reportHead')) + '">' +
      ['time','name','trans','rumor'].map(function(tp){
        var lab = tp === 'time' ? T('repTime') : tp === 'name' ? T('repName') : tp === 'trans' ? T('repTrans') : T('repRumor');
        return '<button type="button" class="rchip" data-rtype="' + tp + '" aria-pressed="' + (sheetUI.type === tp) + '">' + esc(lab) + '</button>';
      }).join('') +
    '</div>' +
    '<textarea id="repMemo" class="rmemo" placeholder="' + esc(T('repMemoPh')) + '" aria-label="' + esc(T('repMemo')) + '">' + esc(sheetUI.memo) + '</textarea>' +
    '<button type="submit" class="btn btn-primary" id="repSubmit"' + (sheetUI.type ? '' : ' disabled') + '>' + esc(T('repSubmit')) + '</button>' +
    '</form></div>';
  $('#sheet').innerHTML = h;
}
function openSheet(id){
  var p = getPost(id); if(!p) return;
  state.openId = id; sheetUI = { formOpen:false, type:null, memo:'' };
  renderSheet(p);
  $('#overlay').classList.add('open');
  $('#sheet').classList.add('open');
  $('#sheet').setAttribute('aria-hidden', 'false');
  document.body.classList.add('sheet-open');
  setTimeout(function(){ var b = $('#sheetClose'); if(b && b.focus) b.focus(); }, 80);
}
function closeSheet(){
  state.openId = null;
  $('#overlay').classList.remove('open');
  $('#sheet').classList.remove('open');
  $('#sheet').setAttribute('aria-hidden', 'true');
  document.body.classList.remove('sheet-open');
}

/* ---------- share time card (Canvas PNG, offline) ---------- */
var shareURL = null;
function roundRectPath(ctx, x, y, w, h, r){ ctx.beginPath(); ctx.moveTo(x+r,y); ctx.arcTo(x+w,y,x+w,y+h,r); ctx.arcTo(x+w,y+h,x,y+h,r); ctx.arcTo(x,y+h,x,y,r); ctx.arcTo(x,y,x+w,y,r); ctx.closePath(); }
function wrapCanvas(ctx, text, maxW){
  var words = String(text).split(' ');
  var lines = [], cur = '';
  for(var i=0;i<words.length;i++){
    var w = words[i];
    if(ctx.measureText(w).width > maxW){
      if(cur){ lines.push(cur); cur = ''; }
      var chunk = '';
      for(var c=0;c<w.length;c++){
        if(chunk && ctx.measureText(chunk + w[c]).width > maxW){ lines.push(chunk); chunk = w[c]; }
        else chunk += w[c];
      }
      cur = chunk; continue;
    }
    var cand = cur ? cur + ' ' + w : w;
    if(ctx.measureText(cand).width <= maxW) cur = cand;
    else { if(cur) lines.push(cur); cur = w; }
  }
  if(cur) lines.push(cur);
  return lines;
}
function drawShareCard(post){
  var lang = state.lang, zone = zoneById(state.tz), rtl = lang === 'ar';
  var dark = false;
  try{ dark = !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches); }catch(e){}
  var W = 1080, H = 1080;
  var cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  var ctx = cv.getContext('2d');
  if(!ctx) throw new Error('no canvas 2d');
  var P = dark ? { bg:'#101014', text:'#F2F4F6', sub:'#8B95A1', line:'#26272E', blue:'#3182F6', blueInk:'#6EA8FE', greenBg:'#13302A', greenInk:'#3DD68C', amberBg:'#36261A', amberInk:'#FFB86B' }
               : { bg:'#FFFFFF', text:'#191F28', sub:'#6B7684', line:'#E9ECEF', blue:'#3182F6', blueInk:'#1B64DA', greenBg:'#E4F6EF', greenInk:'#067A57', amberBg:'#FFF1E0', amberInk:'#9A4F00' };
  var FONT = 'Pretendard, -apple-system, "Apple SD Gothic Neo", "Hiragino Sans", "Noto Sans JP", "Noto Sans SC", "Segoe UI", Arial, sans-serif';
  var font = function(size, weight){ return (weight || 700) + ' ' + size + 'px ' + FONT; };
  try{ ctx.direction = rtl ? 'rtl' : 'ltr'; }catch(e){}
  ctx.fillStyle = P.bg; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = P.blue; ctx.fillRect(0, 0, W, 12);
  var align = rtl ? 'right' : 'left';
  var x0 = rtl ? W - 72 : 72;
  ctx.textBaseline = 'alphabetic';
  /* logo */
  ctx.font = font(76, 800); ctx.textAlign = align;
  if(rtl){ ctx.fillStyle = P.text; ctx.fillText(SITE_NAME, x0, 132); }
  else {
    var head = SITE_NAME.slice(0, -1), tail = SITE_NAME.slice(-1);
    ctx.fillStyle = P.text; ctx.fillText(head, 72, 132);
    var fw = ctx.measureText(head).width;
    ctx.fillStyle = P.blue; ctx.fillText(tail, 72 + fw, 132);
  }
  /* badge */
  var bt = post.verified ? 'VERIFIED' : 'UNCONFIRMED';
  ctx.font = font(30, 800);
  var bw = ctx.measureText(bt).width + 52;
  var bx = rtl ? 72 : W - 72 - bw;
  roundRectPath(ctx, bx, 76, bw, 62, 18);
  ctx.fillStyle = post.verified ? P.greenBg : P.amberBg; ctx.fill();
  ctx.fillStyle = post.verified ? P.greenInk : P.amberInk;
  ctx.textAlign = 'center'; ctx.fillText(bt, bx + bw / 2, 118);
  /* category */
  ctx.textAlign = align; ctx.fillStyle = P.sub; ctx.font = font(32, 700);
  ctx.fillText(catLabel(post.cat, lang) + ' · No.' + post.serial, x0, 224);
  /* title */
  ctx.fillStyle = P.text; ctx.font = font(56, 800);
  var lines = wrapCanvas(ctx, post.title[lang], W - 144);
  var ty = 312;
  for(var i = 0; i < Math.min(lines.length, 5); i++){ ctx.fillText(lines[i], x0, ty); ty += 74; }
  /* divider */
  ctx.fillStyle = P.line; ctx.fillRect(72, 676, W - 144, 2);
  /* times */
  var pt = (post.times && post.times.length) ? post.times[post.primary || 0] : null;
  if(pt){
    var ms = Date.parse(pt.at), kp = shiftParts(ms, 540), lp = shiftParts(ms, zone.off);
    ctx.textAlign = align; ctx.fillStyle = P.sub; ctx.font = font(28, 600);
    ctx.fillText(Td('kstRaw', lang), x0, 744);
    ctx.fillStyle = P.text; ctx.font = font(88, 800);
    ctx.fillText(fmtTime(kp, lang), x0, 838);
    ctx.fillStyle = P.sub; ctx.font = font(28, 600);
    ctx.fillText(fmtDateFull(kp, lang), x0, 884);
    var lx = rtl ? 72 : W - 72;
    ctx.textAlign = rtl ? 'left' : 'right';
    ctx.fillStyle = P.blueInk; ctx.font = font(28, 700);
    ctx.fillText(zone.id + ' · ' + Td('localCol', lang), lx, 744);
    ctx.font = font(88, 800);
    ctx.fillText(fmtTime(lp, lang), lx, 838);
    ctx.fillStyle = P.sub; ctx.font = font(28, 600);
    ctx.fillText(fmtDateFull(lp, lang), lx, 884);
    ctx.textAlign = 'center'; ctx.fillStyle = P.sub; ctx.font = font(26, 600);
    ctx.fillText(zone.id + ' = KST ' + diffStr(zone), W / 2, 940);
  } else {
    ctx.textAlign = align; ctx.fillStyle = P.sub; ctx.font = font(36, 600);
    ctx.fillText(Td('noTime', lang), x0, 800);
  }
  /* footer */
  ctx.textAlign = align; ctx.fillStyle = P.sub; ctx.font = font(26, 600);
  ctx.fillText((post.source.name[lang] || post.source.name.en) + (post.source.handle ? ' · ' + post.source.handle : ''), x0, 1010);
  ctx.textAlign = rtl ? 'left' : 'right'; ctx.fillStyle = P.sub; ctx.font = font(24, 600);
  ctx.fillText(Td('demoSample', lang) + ' · ' + SITE_NAME, rtl ? 72 : W - 72, 1010);
  return cv;
}
function buildShare(p){
  var box = $('#shareBox'); if(!box) return;
  try{
    var cv = drawShareCard(p);
    if(shareURL){ try{ URL.revokeObjectURL(shareURL); }catch(e){} shareURL = null; }
    var done = function(url){
      shareURL = url;
      box.innerHTML = '<div class="share-out"><img src="' + url + '" alt="' + esc(SITE_NAME) + ' time card"><p class="note">' + esc(T('shareNote')) + '</p><a class="btn btn-primary" download="firstk-card.png" href="' + url + '">' + esc(T('shareSave')) + '</a></div>';
    };
    if(cv.toBlob){ cv.toBlob(function(blob){ if(blob){ var u = URL.createObjectURL(blob); done(u); } else done(cv.toDataURL('image/png')); }, 'image/png'); }
    else done(cv.toDataURL('image/png'));
  }catch(err){
    box.innerHTML = '<p class="note">' + esc('PNG error: ' + (err && err.message ? err.message : err)) + '</p>';
  }
}

/* ---------- fast queue: extraction ---------- */
var KDAYS = { '오늘':0, '내일':1, '모레':2 };
function classifyKind(text, idx){
  var s = text.lastIndexOf('\n', idx); var e = text.indexOf('\n', idx);
  var seg = text.slice(s + 1, e < 0 ? text.length : e);
  if(/예매/.test(seg)) return 'booking';
  if(/티저/.test(seg)) return 'teaser';
  if(/(인스타그램?\s*라이브|인스타\s*라이브|라이브)/.test(seg)) return 'live';
  if(/(공연|콘서트)/.test(seg)) return 'show';
  if(/(발매|음원|앨범|릴리즈|공개)/.test(seg)) return 'release';
  return 'time';
}
function extractEntities(text){
  var now = Date.now(); var today = shiftParts(now, 540);
  var out = { times:[], group:null, member:null, place:null, url:null, cat:'xig' };
  var um = text.match(/https?:\/\/[^\s<>"')]+/);
  if(um) out.url = um[0].replace(/[.,;]+$/, '');
  var gm = text.match(/([가-힣A-Za-z0-9]{2,10})\s+([가-힣]{2,3})가\s+(?:인스타그램|인스타|IG)/);
  if(gm){ out.group = gm[1]; out.member = gm[2]; }
  if(!out.group){
    var g1 = text.match(/안녕하세요[,\s]*\s*([^\n]{1,20}?)(?:입니다|이에요|예요)/);
    if(g1) out.group = g1[1].trim();
  }
  if(!out.group){
    var g2 = text.match(/그룹\s*([^\n(（]{1,16}?)\s*[\(（]([A-Za-z0-9:]{2,12})[\)）]/);
    if(g2) out.group = g2[1].trim() + ' (' + g2[2] + ')';
  }
  if(!out.member){
    var mm = text.match(/멤버\s*([가-힣]{2,4})/);
    if(mm) out.member = mm[1];
  }
  var pm = text.match(/장소\s*[:：]\s*([^\n]+)/);
  if(pm) out.place = pm[1].trim();
  else {
    var venues = ['올림픽공원','올림픽홀','KSPO DOME','고척스카이돔','에스팩토리','잠실','상암','홍대','성수'];
    for(var vi=0; vi<venues.length; vi++){ if(text.indexOf(venues[vi]) >= 0){ out.place = venues[vi]; break; } }
  }
  var seen = {}; var m;
  var rxAbs = /(?:(20\d{2})\s*년\s*)?(\d{1,2})\s*월\s*(\d{1,2})\s*일\s*(?:\([월화수목금토일]\))?\s*(?:(오전|오후)\s*)?(?:(\d{1,2})\s*(?:시|:)\s*(?:(\d{1,2})\s*분?)?)?/g;
  while((m = rxAbs.exec(text))){
    if(m[5] === undefined) continue;
    var mo = +m[2], dd = +m[3], hh = +m[5], mm2 = m[6] ? +m[6] : 0, ap = m[4];
    if(mo < 1 || mo > 12 || dd < 1 || dd > 31) continue;
    if(ap === '오후' && hh < 12) hh += 12;
    if(ap === '오전' && hh === 12) hh = 0;
    if(hh > 23 || mm2 > 59) continue;
    var yy = m[1] ? +m[1] : today.y;
    var ms = kstToMs(yy, mo, dd, hh, mm2);
    if(!m[1] && ms < now - 45*DAY){ yy++; ms = kstToMs(yy, mo, dd, hh, mm2); }
    if(seen[ms]) continue; seen[ms] = 1;
    out.times.push({ ms:ms, kind: classifyKind(text, m.index) });
  }
  var rxRel = /(오늘|내일|모레)\s*(밤|저녁|아침|새벽|낮)?\s*(?:(오전|오후)\s*)?(\d{1,2})\s*시\s*(?:(\d{1,2})\s*분)?/g;
  while((m = rxRel.exec(text))){
    var off = KDAYS[m[1]]; var period = m[2]; var ap2 = m[3]; var h2 = +m[4]; var mi2 = m[5] ? +m[5] : 0;
    if(ap2 === '오후' && h2 < 12) h2 += 12;
    else if(ap2 === '오전'){ if(h2 === 12) h2 = 0; }
    else if(!ap2 && (period === '밤' || period === '저녁')){ if(h2 === 12) h2 = 0; else if(h2 < 12) h2 += 12; }
    else if(!ap2 && period === '낮'){ if(h2 < 12) h2 += 12; }
    if(h2 > 23 || mi2 > 59) continue;
    var base = new Date(Date.UTC(today.y, today.mo, today.d) + off * DAY);
    var ms2 = kstToMs(base.getUTCFullYear(), base.getUTCMonth() + 1, base.getUTCDate(), h2, mi2);
    if(seen[ms2]) continue; seen[ms2] = 1;
    out.times.push({ ms:ms2, kind: classifyKind(text, m.index) });
  }
  out.times.sort(function(a,b){ return a.ms - b.ms; });
  if(/(인스타그램?\s*라이브|인스타\s*라이브)/.test(text)) out.cat = 'iglive';
  else if(/(팝업|음악방송|M COUNTDOWN|엠카운트다운|콘서트|공연|예매|선공개 무대|티켓)/i.test(text)) out.cat = 'krfirst';
  else if(/(컴백|앨범|미니앨범|싱글|타이틀곡|발매|티저)/.test(text)) out.cat = 'comeback';
  return out;
}
function analyzeQueue(){
  var raw = $('#qText').value;
  if(!Q.text.trim() && raw.trim()) Q.startedAt = Date.now();
  Q.text = raw;
  var trimmed = raw.trim();
  var preset = null;
  for(var i=0;i<PRESETS.length;i++){ if(PRESETS[i].text.trim() === trimmed) preset = PRESETS[i]; }
  Q.presetId = preset ? preset.id : null;
  Q.checks = { name:false, time:false, src:false, tone:false };
  Q.group = null; Q.member = null; Q.place = null; Q.url = null; Q.times = [];
  if(trimmed){
    var ex = extractEntities(raw);
    Q.group = ex.group; Q.member = ex.member; Q.place = ex.place; Q.url = ex.url; Q.times = ex.times;
    if(preset && Q.times.length === preset.kinds.length){
      for(var j=0;j<Q.times.length;j++) Q.times[j].kind = preset.kinds[j];
    }
    Q.cat = preset ? preset.cat : ex.cat;
  }
  renderQueueAnalysis();
}
function buildTemplateDraft(dl){
  var cat = catLabel(Q.cat, dl);
  var grp = Q.group || Td('notFound', dl);
  var firstLine = (Q.text.split('\n').map(function(s){ return s.trim(); }).filter(Boolean)[0] || '').slice(0, 80);
  var tstr = Td('draftNoTime', dl);
  if(Q.times.length){ var p = shiftParts(Q.times[0].ms, 540); tstr = fmtDateFull(p, dl) + ' ' + fmtTime(p, dl) + ' KST'; }
  return { title: grp + ' — ' + cat + ' · ' + tstr, summary: Td('draftSrcLbl', dl) + ': “' + firstLine + '”' };
}
function canPublish(){
  return !!(Q.text.trim() && Q.times.length > 0 && Q.checks.name && Q.checks.time && Q.checks.src && Q.checks.tone);
}
function renderQueue(){
  $('#presetRow').innerHTML = PRESETS.map(function(p){
    return '<button type="button" class="fchip" data-preset="' + p.id + '" aria-pressed="' + (Q.presetId === p.id) + '">' + esc(T(p.labelKey)) + '</button>';
  }).join('');
  renderQueueAnalysis();
}
function renderQueueAnalysis(){
  var el = $('#qAnalysis');
  var chars = $('#qChars');
  chars.textContent = Q.text.length + ' ' + T('chars');
  if(!Q.text.trim()){ el.innerHTML = '<p class="empty">' + esc(T('queueEmpty')) + '</p>'; return; }
  var lang = state.lang, zone = zoneById(state.tz);
  var preset = null;
  for(var i=0;i<PRESETS.length;i++){ if(PRESETS[i].id === Q.presetId) preset = PRESETS[i]; }
  var dl = Q.draftLang || (LANGS.indexOf(lang) >= 0 ? lang : 'en');
  var draft = preset ? { title: preset.title[dl], summary: preset.summary[dl] } : buildTemplateDraft(dl);
  var host = '';
  if(Q.url){ try{ host = new URL(Q.url).hostname; }catch(e){ host = Q.url; } }

  var h = '';
  /* extracted */
  h += '<div class="sec-label">' + esc(T('extractedTitle')) + '</div><div class="extract">';
  h += '<div class="ex"><div class="ex-k">' + esc(T('fGroup')) + '</div><div class="ex-v' + (Q.group ? '' : ' none') + '">' + esc(Q.group || T('notFound')) + '</div></div>';
  h += '<div class="ex"><div class="ex-k">' + esc(T('fMember')) + '</div><div class="ex-v' + (Q.member ? '' : ' none') + '">' + esc(Q.member || T('notFound')) + '</div></div>';
  h += '<div class="ex"><div class="ex-k">' + esc(T('fPlace')) + '</div><div class="ex-v' + (Q.place ? '' : ' none') + '">' + esc(Q.place || T('notFound')) + '</div></div>';
  h += '<div class="ex"><div class="ex-k">' + esc(T('fUrl')) + '</div><div class="ex-v' + (host ? '' : ' none') + '">' + esc(host || T('notFound')) + '</div></div>';
  h += '</div>';
  /* category picker */
  h += '<div class="card"><div class="card-h">' + esc(T('fCat')) + '</div><div class="chiprow">' +
    CATS.map(function(c){ return '<button type="button" class="fchip" data-qcat="' + c.id + '" aria-pressed="' + (Q.cat === c.id) + '"><i class="cdot" style="--c:' + c.color + '"></i>' + esc(catLabel(c.id)) + '</button>'; }).join('') +
    '</div></div>';
  /* times */
  h += '<div class="card"><div class="card-h">' + esc(T('fTime')) + (Q.times.length ? ' · ' + Q.times.length : '') + '</div>';
  if(Q.times.length){
    Q.times.forEach(function(t, idx){
      var kp = shiftParts(t.ms, 540), lp = shiftParts(t.ms, zone.off);
      var kl = LBL[t.kind] ? (LBL[t.kind][lang] || LBL[t.kind].en) : T('fTime');
      h += '<div class="xtime"><div class="xtime-main">' +
        '<span class="xlabel">' + esc(kl) + '</span>' +
        '<b><bdi>' + esc(fmtDateFull(kp, lang)) + ' ' + esc(fmtTime(kp, lang)) + ' KST</bdi></b>' +
        '<span class="xsub"><bdi>' + esc(fmtDateFull(lp, lang)) + ' ' + esc(fmtTime(lp, lang)) + ' · ' + zone.id + '</bdi></span>' +
        '</div><button type="button" class="xdel" data-del-time="' + idx + '" aria-label="' + esc(T('removeT')) + '">' + IC.x + '</button></div>';
    });
  } else {
    h += '<div class="warnbox" role="alert">' + esc(T('noTimesWarn')) + '</div>';
  }
  h += '<div class="manual"><label class="mlbl" for="mTime">' + esc(T('manualTimeLabel')) + '</label>' +
       '<div class="mrow"><input id="mTime" type="datetime-local" class="minput" step="60"><button type="button" class="btn btn-sub" id="mAdd">' + esc(T('addBtn')) + '</button></div></div></div>';
  /* draft preview */
  h += '<div class="card"><div class="card-h">' + esc(T('draftTitle')) + '</div>' +
    '<div class="seg on-card small" id="draftLangSeg">' + LANGS.map(function(l){
      return '<button type="button" data-dlang="' + l + '" aria-pressed="' + (l === dl) + '" lang="' + l + '">' + LANG_CODE[l] + '</button>';
    }).join('') + '</div>' +
    '<div class="draft-box" dir="auto" lang="' + dl + '"><div class="d-k">' + esc(T('titleLbl')) + '</div><div class="d-t">' + esc(draft.title) + '</div>' +
    '<div class="d-k">' + esc(T('sumLbl')) + '</div><div class="d-s">' + esc(draft.summary) + '</div></div>' +
    '<p class="note">' + esc(preset ? T('draftNotePreset') : T('draftNoteTemplate')) + '</p></div>';
  /* zero-error checklist */
  var timeDetail = Q.times.length ? ('KST ' + fmtStamp(shiftParts(Q.times[0].ms, 540)) + (Q.times.length > 1 ? ' · +' + (Q.times.length - 1) : '')) : '—';
  var qcs = [
    ['name', T('qc1'), (Q.group || T('notFound')) + (Q.member ? ' · ' + Q.member : '')],
    ['time', T('qc2'), timeDetail],
    ['src', T('qc3'), Q.url || T('noUrl')],
    ['tone', T('qc4'), T('qc4d')]
  ];
  h += '<div class="card"><div class="card-h">' + esc(T('chkTitle')) + '</div><div class="qcs">' +
    qcs.map(function(q){
      return '<button type="button" class="qc" data-qcheck="' + q[0] + '" role="checkbox" aria-checked="' + (Q.checks[q[0]] ? 'true' : 'false') + '">' +
        '<span class="cbox">' + IC.check + '</span>' +
        '<span class="qc-t"><b>' + esc(q[1]) + '</b><span>' + esc(q[2]) + '</span></span></button>';
    }).join('') + '</div></div>';
  /* publish */
  var ok = canPublish();
  h += '<button type="button" class="btn btn-primary" id="qPublish"' + (ok ? '' : ' disabled') + '>' + esc(T('publishBtn')) + '</button>';
  if(!ok) h += '<p class="hint">' + esc(Q.times.length ? T('chkNeedAll') : T('noTimesWarn')) + '</p>';
  el.innerHTML = h;
}
function monogramOf(group){
  if(!group) return 'FK';
  var m = String(group).match(/[A-Za-z0-9]+/g);
  if(m){ var s = m.join('').toUpperCase(); if(s.length >= 2) return s.slice(0, 2); if(s.length === 1) return s + s; }
  var kr = String(group).match(/[가-힣]/);
  return kr ? kr[0] : 'FK';
}
function publishTemp(){
  if(!canPublish()) return;
  var preset = null;
  for(var i=0;i<PRESETS.length;i++){ if(PRESETS[i].id === Q.presetId) preset = PRESETS[i]; }
  var ts = Date.now(); var id = 't' + ts;
  var titles = {}, sums = {};
  LANGS.forEach(function(l){
    if(preset){ titles[l] = preset.title[l]; sums[l] = preset.summary[l]; }
    else { var d = buildTemplateDraft(l); titles[l] = d.title; sums[l] = d.summary; }
  });
  var host = '';
  if(Q.url){ try{ host = new URL(Q.url).hostname; }catch(e){ host = Q.url; } }
  var n = state.temps.length + 1;
  var primaryIdx = 0;
  if(preset){
    for(var k=0;k<Q.times.length;k++){ if(Q.times[k].kind === preset.primaryKind){ primaryIdx = k; break; } }
  }
  var post = {
    id: id, serial: 'T' + pad2(n), temp: true, verified: true, cat: Q.cat,
    mono: preset ? preset.mono : monogramOf(Q.group), tint: preset ? preset.tint : 'blue',
    groupType: preset ? preset.groupType : (/(보이그룹|남돌|밴드|소년|보이즈)/.test(Q.text) ? 'boy' : 'girl'),
    latency: Math.max(1, Math.round((ts - (Q.startedAt || ts)) / 1000)),
    publishedAt: new Date(ts).toISOString(), createdAt: ts,
    source: { name: SRC_MANUAL, handle:'', url: Q.url || null, domain: host || null },
    original: Q.text.trim(), title: titles, summary: sums,
    times: Q.times.map(function(t){ return { at: isoKst(t.ms), k: t.kind }; }),
    primary: primaryIdx,
    entity: {
      group: Q.group ? { s:'pass', v: Q.group } : { s:'na' },
      member: Q.member ? { s:'pass', v: Q.member } : { s:'na' },
      time: { s:'pass' },
      place: (Q.place || host) ? { s:'pass', v: Q.place || host } : { s:'na' }
    },
    checkedAt: new Date(ts).toISOString()
  };
  saveLS(LS.tmpP + id, JSON.stringify(post));
  post._key = LS.tmpP + id;
  state.temps.unshift(post);
  Q.text = ''; Q.presetId = null; Q.times = []; Q.group = null; Q.member = null; Q.place = null; Q.url = null;
  Q.checks = { name:false, time:false, src:false, tone:false }; Q.startedAt = 0;
  $('#qText').value = '';
  state.tab = 'feed';
  try{ sessionStorage.setItem(LS.tab, 'feed'); }catch(e){}
  renderAll();
  toast(T('publishedToast'));
}

/* ---------- render: alerts ---------- */
function nextAlertEvent(now, catIds){
  var a = allPosts(), best = null, past = null;
  for(var i=0;i<a.length;i++){
    var p = a[i];
    if(!p.verified || !p.times || !p.times.length) continue;
    if(catIds.indexOf(p.cat) < 0) continue;
    if(state.alertGroup !== 'all' && p.groupType !== state.alertGroup) continue;
    for(var j=0;j<p.times.length;j++){
      var ms = Date.parse(p.times[j].at);
      if(ms > now && (!best || ms < best.ms)) best = { post:p, t:p.times[j], ms:ms };
      if(!past || ms > past.ms) past = { post:p, t:p.times[j], ms:ms };
    }
  }
  return best || past;
}
function previewHTML(ch, ev){
  var al = state.alertLang, zone = zoneById(state.tz);
  var p = ev.post, ms = ev.ms;
  var lp = shiftParts(ms, zone.off), kp = shiftParts(ms, 540);
  var localStr = fmtDateFull(lp, al) + ' ' + fmtTime(lp, al) + ' · ' + zone.id;
  var kstStr = fmtDateFull(kp, al) + ' ' + fmtTime(kp, al) + ' KST';
  var cat = catLabel(p.cat, al);
  var title = p.title[al], src = (p.source.name && (p.source.name[al] || p.source.name.en)) || '';
  if(ch === 'telegram'){
    return '<div class="pv"><div class="pv-top">' + IC.tg + 'Telegram</div><div class="pv-bubble">' +
      '<div class="pv-h">FirstK ALERT <span class="pv-cat">· ' + esc(cat) + '</span></div>' +
      '<div class="pv-title" dir="auto">' + esc(title) + '</div>' +
      '<div class="pv-line"><bdi>' + esc(localStr) + '</bdi></div>' +
      '<div class="pv-line pv-q"><bdi>' + esc(kstStr) + '</bdi></div>' +
      '<div class="pv-foot">Verified · ' + esc(src) + '</div></div></div>';
  }
  if(ch === 'discord'){
    return '<div class="pv"><div class="pv-top">' + IC.dc + 'Discord</div><div class="pv-embed"><div class="pv-embed-bar"></div><div class="pv-embed-body">' +
      '<div class="pv-emb-author">FirstK <span class="pv-cat">· ' + esc(cat) + '</span></div>' +
      '<div class="pv-title" dir="auto">' + esc(title) + '</div>' +
      '<div class="pv-line"><bdi>' + esc(localStr) + '</bdi></div>' +
      '<div class="pv-line pv-q"><bdi>' + esc(kstStr) + '</bdi></div>' +
      '<div class="pv-foot">' + esc(Td('sourceLbl', al)) + ' · ' + esc(src) + ' · Verified</div>' +
      '</div></div></div>';
  }
  return '<div class="pv"><div class="pv-top">' + IC.mail + 'Email</div><div class="pv-mail">' +
    '<div class="pv-kv"><span>' + esc(Td('mailSubject', al)) + '</span><b dir="auto">FirstK Alert · ' + esc(cat) + ' — ' + esc(title) + '</b></div>' +
    '<div class="pv-kv"><span>' + esc(Td('mailFrom', al)) + '</span><b dir="ltr">FirstK Alerts &lt;alerts@firstk.demo&gt;</b></div>' +
    '<div class="pv-kv"><span>' + esc(Td('mailBody', al)) + '</span><div dir="auto">' + esc(title) + '<br><bdi>' + esc(localStr) + '</bdi><br><bdi>' + esc(kstStr) + '</bdi><br>Verified · ' + esc(src) + '</div></div>' +
    '</div></div>';
}
function renderAlerts(){
  var el = $('#alertsBody');
  var lang = state.lang;
  var seg = LANGS.map(function(l){
    return '<button type="button" data-alang="' + l + '" aria-pressed="' + (state.alertLang === l) + '" lang="' + l + '">' + LANG_CODE[l] + '</button>';
  }).join('');
  var catsHTML = CATS.map(function(c){
    return '<button type="button" class="set-row" role="switch" aria-checked="' + (state.alertCats[c.id] ? 'true' : 'false') + '" data-acat="' + c.id + '">' +
      '<span class="set-ic"><i class="cdot" style="--c:' + c.color + '"></i></span>' +
      '<span class="set-main"><span class="set-t">' + esc(catLabel(c.id)) + '</span></span>' +
      '<span class="sw" aria-hidden="true"></span></button>';
  }).join('');
  var chs = [
    ['telegram', IC.tg, 'Telegram', T('chTelegramDesc')],
    ['discord', IC.dc, 'Discord', T('chDiscordDesc')],
    ['email', IC.mail, 'Email', T('chEmailDesc')]
  ];
  var chHTML = chs.map(function(c){
    return '<button type="button" class="set-row" role="switch" aria-checked="' + (state.alertCh[c[0]] ? 'true' : 'false') + '" data-ach="' + c[0] + '">' +
      '<span class="set-ic">' + c[1] + '</span>' +
      '<span class="set-main"><span class="set-t">' + c[2] + '</span><span class="set-d">' + esc(c[3]) + '</span></span>' +
      '<span class="sw" aria-hidden="true"></span></button>';
  }).join('');

  var enabledCh = ['telegram','discord','email'].filter(function(c){ return state.alertCh[c]; });
  var enabledCats = CATS.filter(function(c){ return state.alertCats[c.id]; });
  var zone = zoneById(state.tz);
  var prev = '';
  if(!enabledCh.length) prev = '<div class="pv-empty">' + esc(T('noChannel')) + '</div>';
  else if(!enabledCats.length) prev = '<div class="pv-empty">' + esc(T('noCat')) + '</div>';
  else {
    var ev = nextAlertEvent(Date.now(), enabledCats.map(function(c){ return c.id; }));
    if(!ev) prev = '<div class="pv-empty">' + esc(T('noUpcoming')) + '</div>';
    else prev = enabledCh.map(function(ch){ return previewHTML(ch, ev); }).join('');
  }
  var canTest = enabledCh.length > 0 && enabledCats.length > 0;

  var gseg = [['all','g_all'],['boy','g_boy'],['girl','g_girl']].map(function(o){
    return '<button type="button" data-agroup="' + o[0] + '" aria-pressed="' + (state.alertGroup === o[0]) + '">' + esc(T(o[1])) + '</button>';
  }).join('');
  el.innerHTML =
    '<div class="card"><div class="card-h">' + esc(T('alertLangTitle')) + '</div><div class="seg on-card" id="alertLangSeg">' + seg + '</div></div>' +
    '<div class="card"><div class="card-h">' + esc(T('alertGroupTitle')) + '</div><div class="seg seg3 on-card" id="alertGroupSeg">' + gseg + '</div></div>' +
    '<div class="card"><div class="card-h">' + esc(T('alertCatTitle')) + '</div><div class="set-list">' + catsHTML + '</div></div>' +
    '<div class="card"><div class="card-h">' + esc(T('alertChTitle')) + '</div><div class="set-list">' + chHTML + '</div></div>' +
    '<div class="card" id="previewCard"><div class="card-h">' + esc(T('previewTitle')) + '</div>' +
      '<div class="pv-meta"><bdi>' + LANG_CODE[state.alertLang] + ' · ' + zone.id + ' · ' + enabledCats.length + '/' + CATS.length + ' ' + esc(T('alertCatTitle')) + '</bdi></div>' +
      '<div class="pane" id="pvList">' + prev + '</div>' +
      '<button type="button" class="btn btn-sub" id="testSend"' + (canTest ? '' : ' disabled') + '>' + esc(T('testBtn')) + '</button>' +
      '<p class="note">' + esc(T('previewNote')) + '</p></div>' +
    '<p class="note center">' + esc(T('savedNote')) + '</p>';
}

/* ---------- render: checklist ---------- */
function renderChecklist(){
  var el = $('#chkBody');
  var lang = state.lang;
  var total = CHK_ITEMS.length;
  var done = CHK_ITEMS.filter(function(it){ return state.chk[it.id]; }).length;
  var todo = total - done;
  var pct = Math.round(done / total * 100);
  var f = state.chkFilter;
  var list = CHK_ITEMS.filter(function(it){ return f === 'all' ? true : f === 'done' ? state.chk[it.id] : !state.chk[it.id]; });
  var badgeCls = { mvp:'b-mvp', design:'b-design', later:'b-later' };
  var badgeKey = { mvp:'badgeMvp', design:'badgeDesign', later:'badgeLater' };
  var rows = list.map(function(it){
    var on = !!state.chk[it.id];
    return '<button type="button" class="chk-row' + (on ? ' on' : '') + '" role="checkbox" aria-checked="' + (on ? 'true' : 'false') + '" data-chk="' + it.id + '">' +
      '<span class="cbox">' + IC.check + '</span>' +
      '<span class="chk-main"><span class="chk-t">' + esc(it.t[lang] || it.t.en) + '</span>' +
      '<span class="chk-badge ' + badgeCls[it.badge] + '">' + esc(T(badgeKey[it.badge])) + '</span>' +
      '<span class="chk-n">' + esc(it.n[lang] || it.n.en) + '</span></span></button>';
  }).join('');
  el.innerHTML =
    '<div class="card chk-head">' +
      '<div class="chk-top"><span class="chk-num">' + done + ' <span>/ ' + total + '</span></span><span class="chk-pct">' + pct + '%</span></div>' +
      '<div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="' + total + '" aria-valuenow="' + done + '"><i style="width:' + pct + '%"></i></div>' +
      '<div class="seg on-card small" id="chkFilterSeg">' +
        '<button type="button" data-cf="all" aria-pressed="' + (f === 'all') + '">' + esc(T('chkAll')) + ' ' + total + '</button>' +
        '<button type="button" data-cf="todo" aria-pressed="' + (f === 'todo') + '">' + esc(T('chkTodo')) + ' ' + todo + '</button>' +
        '<button type="button" data-cf="done" aria-pressed="' + (f === 'done') + '">' + esc(T('chkDone')) + ' ' + done + '</button>' +
      '</div>' +
    '</div>' +
    (list.length ? '<div class="chk-list">' + rows + '</div>' : '<p class="empty">' + esc(T('chkEmpty')) + '</p>') +
    '<p class="note center">' + esc(T('chkSavedNote')) + '</p>' +
    renderCorrections();
}
function renderCorrections(){
  var lang = state.lang, zone = zoneById(state.tz);
  var rows = '';
  var reps = [];
  try{
    for(var i=0;i<localStorage.length;i++){
      var k = localStorage.key(i);
      if(k && k.indexOf(LS.repP) === 0){
        try{ var r = JSON.parse(localStorage.getItem(k)); if(r && r.at) reps.push(r); }catch(e){}
      }
    }
  }catch(e){}
  reps.sort(function(a,b){ return b.at - a.at; });
  reps.forEach(function(r){
    var p = getPost(r.postId);
    var tname = r.type === 'time' ? T('repTime') : r.type === 'name' ? T('repName') : r.type === 'trans' ? T('repTrans') : T('repRumor');
    var ttl = p ? p.title[lang] : ('No.' + r.serial);
    var lp = shiftParts(r.at, zone.off);
    rows += '<div class="corr-row"><div class="corr-top"><span class="badge recv">' + esc(T('corrReceived')) + '</span><span class="badge temp">' + esc(T('corrYouTag')) + '</span><span class="corr-time"><bdi>' + esc(fmtDateFull(lp, lang)) + ' ' + esc(fmtTime(lp, lang)) + ' ' + zone.id + '</bdi></span></div>' +
      '<div class="corr-t">' + esc(ttl) + ' <span class="meta-t"><bdi>No.' + esc(r.serial || '') + '</bdi></span></div>' +
      '<div class="corr-m"><b>' + esc(tname) + '</b>' + (r.memo ? ' — ' + esc(r.memo) : '') + '</div></div>';
  });
  CORRECTIONS.slice().reverse().forEach(function(c){
    var lp2 = shiftParts(Date.parse(c.at), zone.off);
    rows += '<div class="corr-row"><div class="corr-top"><span class="badge ok">' + IC.check + esc(T('corrResolved')) + '</span><span class="badge lat">DEMO</span><span class="corr-time"><bdi>' + esc(fmtDateFull(lp2, lang)) + ' ' + esc(fmtTime(lp2, lang)) + ' ' + zone.id + '</bdi></span></div>' +
      '<div class="corr-t">' + esc(c.title[lang] || c.title.en) + '</div>' +
      '<div class="corr-ba"><span class="corr-b"><b>' + esc(T('corrBefore')) + '</b> ' + esc(c.before) + '</span><span aria-hidden="true">→</span><span class="corr-a"><b>' + esc(T('corrAfter')) + '</b> ' + esc(c.after) + '</span></div>' +
      '<div class="corr-m"><b>' + esc(T('corrReason')) + '</b> · ' + esc(c.reason[lang] || c.reason.en) + '</div></div>';
  });
  return '<div class="sec-label" id="corrLog">' + esc(T('corrTitle')) + '</div>' +
    '<p class="note">' + esc(T('corrDesc')) + '</p>' +
    '<div class="corr-list">' + (rows || '<p class="empty">' + esc(T('corrEmpty')) + '</p>') + '</div>';
}

/* LIVE RSS SNAPSHOT embedded from kpop-live-hub/data/live_feed_sample.json (run_date_kst 2026-12-30, 10 items, generated 2026-12-30T22:13:51+09:00) — raw originals, no translation */
var LIVE_RSS = {
 "meta": {
  "run_date_kst": "2026-12-30",
  "generated_at": "2026-12-30T22:13:51+09:00",
  "feeds_configured": 7,
  "feeds_ok": 7,
  "items_parsed": 469,
  "items_keyword_matched": 147,
  "items_output": 10,
  "duplicates_removed_by_title": 3
 },
 "items": [
  {
   "source_name": "연합뉴스 연예",
   "source_lang": "ko",
   "source_url": "https://www.yna.co.kr/view/AKR20261230178100005",
   "source_posted_at": "2026-12-30T21:20:40+09:00",
   "raw_title": "'새해 컴백' 아이유, 6년 만에 지상파 음악방송 출연",
   "raw_summary": "(서울=연합뉴스) 김선우 기자 = 가수 겸 배우 아이유가 새해 컴백과 함께 약 6년 만에 지상파 음악 방송 무대에 오른다.",
   "category": "comeback",
   "topic_category": "comeback",
   "is_rumor": false
  },
  {
   "source_name": "Koreaboo",
   "source_lang": "en",
   "source_url": "https://www.koreaboo.com/news/reporter-bts-jin-personal-question-airport-sparks-backlash/",
   "source_posted_at": "2026-12-30T20:51:45+09:00",
   "raw_title": "Reporter Crosses Boundaries Towards BTS's Jin At Airport, Sparks Backlash",
   "raw_summary": "Fans were furious.",
   "category": "kr_first",
   "topic_category": "other",
   "is_rumor": false
  },
  {
   "source_name": "Koreaboo",
   "source_lang": "en",
   "source_url": "https://www.koreaboo.com/news/tws-love-option-challenge-bestie-sparks-heated-debate/",
   "source_posted_at": "2026-12-30T20:23:48+09:00",
   "raw_title": "HYBE Idol Group's \"Love Options\" Challenge Sparks Heated Debate",
   "raw_summary": "Fans were divided.",
   "category": "kr_first",
   "topic_category": "other",
   "is_rumor": false
  },
  {
   "source_name": "일간스포츠",
   "source_lang": "ko",
   "source_url": "https://isplus.com/article/view/isp202612300207",
   "source_posted_at": "2026-12-30T20:16:10+09:00",
   "raw_title": "[포토] 양세찬-하하, 에이티즈 산 보고 있나?",
   "raw_summary": "2026 SBS 연예대상 레드카펫 행사가 30일 서울 마포구 SBS 프리즘타워에서 열렸다. 양세찬, 하하가 포토타임을 갖고 있다. 상암=서병수 기자 qudtn@edaily.co.kr /2026.12.30/",
   "category": "kr_first",
   "topic_category": "award",
   "is_rumor": false
  },
  {
   "source_name": "Google News (K-pop 검색)",
   "source_lang": "ko",
   "source_url": "https://news.google.com/rss/articles/CBMic0FVX3lxTE1TR1RYSlQtUlhVWXVtN2hERlpCdUlBTEtEMFlSc1pDamRDOXM2ZmZ2a1FZTTBqSkx0aTVtNkpZWkJWUThPZTU0SUFlMHVmSW1YTkxuSXZ0aHI3dk9GV1B4bkNtZFVtUnJJeTZaQjZURzVMZVXSAXhBVV95cUxPM1lzOS13YTZoUW5UV1paaTloRFlrekJMMWM4bC1zMFJrbDYxQkdCbHc3VW5QOVFzSmZ0N0tubWtyTHVVYlpobS1NTWZIMDJGTENTRGxOV2RyWEVmNEhoeGx2SGJjSHZrV3A0NDc0NU0wZklicUlaV1U?oc=5",
   "source_posted_at": "2026-12-30T19:56:29+09:00",
   "raw_title": "핑클 컴백 앞둔 이효리...\"체력적으로 힘들어서 마음 흔들려\" - 머니투데이",
   "raw_summary": "핑클 컴백 앞둔 이효리...\"체력적으로 힘들어서 마음 흔들려\" 머니투데이",
   "category": "comeback",
   "topic_category": "comeback",
   "is_rumor": false
  },
  {
   "source_name": "Google News (K-pop 검색)",
   "source_lang": "ko",
   "source_url": "https://news.google.com/rss/articles/CBMickFVX3lxTFA3X2VxVWZuV0dkRlk3MEY1WW82dkN6YTRoLVVPTUYtazhTQ3BJaDFGaTlmeU1iWm81VG50TWNDTllHdjNsaGJ4X192Sml4ZEJEZjRKZ3pHaEJvYm5nUmdBNmJaSmU2Vmt5YllZQ3NjLVJSUQ?oc=5",
   "source_posted_at": "2026-12-30T19:07:22+09:00",
   "raw_title": "빅뱅 대성, '기립' 비하인드로 컴백 열기 잇는다 - 톱스타뉴스",
   "raw_summary": "빅뱅 대성, '기립' 비하인드로 컴백 열기 잇는다 톱스타뉴스",
   "category": "comeback",
   "topic_category": "comeback",
   "is_rumor": false
  },
  {
   "source_name": "일간스포츠",
   "source_lang": "ko",
   "source_url": "https://isplus.com/article/view/isp202612300141",
   "source_posted_at": "2026-12-30T18:25:28+09:00",
   "raw_title": "[영상] '고딩형사' 신류진, 첫 상업영화 도전 설레여…\"커피차는 못 받았지만 있지 멤버들이 항상 응원\"",
   "raw_summary": "그룹 있지 신류진이 30일 오후 용산 CGV에서 열린 영화 '고딩형사' 언론시사회에 참석했다. 정다이 기자 diana23@edaily.co.kr /2026.12.30",
   "category": "kr_first",
   "topic_category": "other",
   "is_rumor": false
  },
  {
   "source_name": "Soompi",
   "source_lang": "en",
   "source_url": "https://www.soompi.com/article/1901024wpp/newjeans-haerin-talks-about-discovering-new-sides-of-herself-entering-her-20s-and-more",
   "source_posted_at": "2026-12-30T18:10:25+09:00",
   "raw_title": "NewJeans' Haerin Talks About Discovering New Sides Of Herself, Entering Her 20s, And More",
   "raw_summary": "NewJeans' Haerin recently teamed up with ELLE Korea for a pictorial and interview! The photo shoot was conducted in collaboration with Dior Addict, Dior's makeup collection. In the interview that followed the photo shoot, Haerin spoke candidly about what she has been up to lately and her personal g…",
   "category": "kr_first",
   "topic_category": "other",
   "is_rumor": false
  },
  {
   "source_name": "연합뉴스 연예",
   "source_lang": "ko",
   "source_url": "https://www.yna.co.kr/view/AKR20261230159100005",
   "source_posted_at": "2026-12-30T17:48:00+09:00",
   "raw_title": "엔하이픈 성훈, '대한민국사회공헌대상' 통일부 장관상",
   "raw_summary": "(서울=연합뉴스) 김선우 기자 = 그룹 엔하이픈의 성훈이 '2026 대한민국사회공헌대상'에서 통일부 장관상을 받았다고 소속사 빌리프랩이 30일 ...",
   "category": "kr_first",
   "topic_category": "other",
   "is_rumor": false
  },
  {
   "source_name": "동아일보 연예",
   "source_lang": "ko",
   "source_url": "https://sports.donga.com/ent/article/all/20261230/135292473/1",
   "source_posted_at": "2026-12-30T17:03:06+09:00",
   "raw_title": "피겨 상비군에서 케이팝 스타로…성훈, 스포츠·사회 공헌 인정받았다",
   "raw_summary": "[스포츠동아 곽현수 기자] 피겨 스케이팅 선수에서 케이팝 스타로 변신한 그룹 엔하이픈의 성훈이 한국 스포츠와 사회에 기여한 공로를 인정받았다. 30일 소속사 빌리프랩에 따르면 성훈은 지난 29일 서울 한국프레스센터에서 열린 '2026 대한민국사회공헌대상'에서 통일부장관상을 받았다. 올해로 21회를 맞은 이 시상식은 보건복지부, 통일부 등 정부 부처와 공공기관 후원으로 사회 각 분야에서 나눔과 상생에 기여한 인물을 발굴해 시상한다.데뷔 전 피겨 스케이팅 국가대표 상비군으로 활동했던 성훈에게 올해는 가수로서 스포츠계와 다시 인연을 맺…",
   "category": "kr_first",
   "topic_category": "award",
   "is_rumor": false
  }
 ]
};

/* =====================================================================
   FirstK v2 additions — real RSS snapshot, Interviews · Live,
   Official schedule map (public venues only), More tab switcher.
   (LIVE_RSS is embedded above the script by the build.)
   ===================================================================== */

/* =====================================================================
   REAL official data (replaces the v2 DEMO samples)
   - Interviews · Live : data/interviews_live_real.json (11 items)
   - Official schedule map : data/official_schedules_real.json (12 items,
     real public-venue coordinates; private locations excluded)
   The facts below are embedded as an instant fallback; the boot layer also
   fetches ./data/*.json (fetch-first) and re-renders with fresh facts while
   keeping these 7-language translations keyed by dataset id.
   ===================================================================== */

/* translated display fields by dataset id (7 languages) */
var IV_X = {"iv-mbc-gayo-2026":{"group":{"en":"2026 MBC Gayo Daejejeon lineup","es":"Cartel del 2026 MBC Gayo Daejejeon","zh":"2026 MBC 歌谣大祭典演出阵容","ja":"2026 MBC 歌謡大祭典 出演陣","ar":"تشكيلة 2026 MBC Gayo Daejejeon","ru":"Лайнап 2026 MBC Gayo Daejejeon","ko":"2026 MBC 가요대제전 출연진"},"groupType":"mixed","mono":"MB","tint":"blue","platform":"tv","fmt":"tv","outlet":{"en":"MBC TV","es":"MBC TV","zh":"MBC TV","ja":"MBC TV","ar":"MBC TV","ru":"MBC TV","ko":"MBC TV"},"title":{"en":"2026 MBC Gayo Daejejeon: SHOUT OUT","es":"2026 MBC Gayo Daejejeon: SHOUT OUT","zh":"2026 MBC 歌谣大祭典：SHOUT OUT","ja":"2026 MBC 歌謡大祭典：SHOUT OUT","ar":"2026 MBC Gayo Daejejeon: SHOUT OUT","ru":"2026 MBC Gayo Daejejeon: SHOUT OUT","ko":"2026 MBC 가요대제전 : 샤라웃"},"points":{"en":["Live on MBC TV at 8:50 p.m. KST on Dec 31 — hosts SHINee's Minho, aespa's Karina and TWS's Dohoon","BESTie joins the 37 announced acts for 38 in total; Lotte World Tower's midnight countdown is simulcast"],"es":["En directo por MBC TV el 31 de diciembre a las 20:50 KST — presentan Minho (SHINee), Karina (aespa) y Dohoon (TWS)","BESTie se suma a los 37 artistas anunciados (38 en total); la cuenta atrás de medianoche de Lotte World Tower se emite en simulcast"],"zh":["12 月 31 日晚 8:50（KST）MBC TV 直播 · 主持：SHINee 珉豪、aespa Karina、TWS 道勋","37 组阵容加上 BESTie 共 38 组；乐天世界塔跨年倒计时同步直播"],"ja":["12月31日20時50分(KST) MBC TV 生放送 — MC：SHINee ミンホ、aespa カリナ、TWS ドフン","発表済み37組にBESTieが加わり計38組が出演。ロッテワールドタワーのカウントダウンも同時生中継"],"ar":["بث مباشر على MBC TV في 31 ديسمبر الساعة 8:50 مساءً بتوقيت KST — التقديم: مينهو من SHINee وكارينا من aespa ودوهون من TWS","تنضم BESTie إلى 37 فريقًا معلنًا ليصبح المجموع 38؛ ويُبث العد التنازلي لمنتصف الليل من برج لوتي وورلد بالتوازي"],"ru":["Прямой эфир на MBC TV 31 декабря в 20:50 KST — ведущие: Минхо (SHINee), Карина (aespa) и Дохун (TWS)","BESTie присоединились к 37 объявленным артистам — всего 38; полуночный обратный отсчёт Lotte World Tower идёт в параллельном эфире"],"ko":["12월 31일(목) 밤 8시 50분 MBC TV 생방송 · MC 샤이니 민호, 에스파 카리나, 투어스 도훈","37팀에 베스티 합류 → 38팀 출연 · 롯데월드타워 자정 카운트다운 이원 생중계"]}},"iv-sbs-gayo-2026":{"group":{"en":"2026 SBS Gayo Daejeon lineup","es":"Cartel del 2026 SBS Gayo Daejeon","zh":"2026 SBS 歌谣大战演出阵容","ja":"2026 SBS 歌謡大戦 出演陣","ar":"تشكيلة 2026 SBS Gayo Daejeon","ru":"Лайнап 2026 SBS Gayo Daejeon","ko":"2026 SBS 가요대전 출연진"},"groupType":"mixed","mono":"SB","tint":"violet","platform":"tv","fmt":"tv","outlet":{"en":"SBS TV","es":"SBS TV","zh":"SBS TV","ja":"SBS TV","ar":"SBS TV","ru":"SBS TV","ko":"SBS TV"},"title":{"en":"2026 SBS Gayo Daejeon 30th","es":"2026 SBS Gayo Daejeon 30th","zh":"2026 SBS 歌谣大战 30th","ja":"2026 SBS 歌謡大戦 30th","ar":"2026 SBS Gayo Daejeon 30th","ru":"2026 SBS Gayo Daejeon 30th","ko":"2026 SBS 가요대전 30th"},"points":{"en":["30th edition, first-ever two-day run (Dec 24–25, KINTEX). Day 1 main show 16:30, Day 2 17:30","Official lineup: 22 acts on Day 1, 23 on Day 2 (BOA, SHINee, Stray Kids, IVE and more)"],"es":["30.ª edición, primera con dos días (24–25 de diciembre, KINTEX). Show principal: día 1 a las 16:30, día 2 a las 17:30","Cartel oficial: 22 artistas el día 1 y 23 el día 2 (BOA, SHINee, Stray Kids, IVE y más)"],"zh":["30 周年 · 首次连办两天（12 月 24–25 日，KINTEX）。主演出：第 1 天 16:30，第 2 天 17:30","官方阵容：第 1 天 22 组、第 2 天 23 组（BoA、SHINee、Stray Kids、IVE 等）"],"ja":["30周年・初の2日間開催（12月24〜25日、KINTEX）。本公演は1日目16:30、2日目17:30開始","公式ラインナップ：1日目22組・2日目23組（BoA、SHINee、Stray Kids、IVE ほか）"],"ar":["النسخة الثلاثون وأول إقامة على يومين (24–25 ديسمبر، KINTEX). العرض الرئيسي: اليوم الأول 16:30 والثاني 17:30","الخط الرسمي: 22 فنانًا في اليوم الأول و23 في الثاني (BOA وSHINee وStray Kids وIVE وغيرهم)"],"ru":["30-й выпуск, впервые два дня (24–25 декабря, KINTEX). Основное шоу: 1-й день в 16:30, 2-й день в 17:30","Официальный лайнап: 22 артиста в первый день и 23 во второй (BOA, SHINee, Stray Kids, IVE и другие)"],"ko":["30주년 · 첫 양일 개최(12/24~25, 킨텍스). 1일차 16:30, 2일차 17:30 본공연","공식 라인업 1일차 22개·2일차 23개 팀 (보아·샤이니·스트레이 키즈·아이브 등)"]}},"iv-kbs-gayo-2026":{"group":{"en":"2026 KBS Song Festival lineup","es":"Cartel del 2026 KBS Song Festival","zh":"2026 KBS 歌谣大祝祭演出阵容","ja":"2026 KBS 歌謡大祝祭 出演陣","ar":"تشكيلة 2026 KBS Song Festival","ru":"Лайнап 2026 KBS Song Festival","ko":"2026 KBS 가요대축제 출연진"},"groupType":"mixed","mono":"KB","tint":"green","platform":"tv","fmt":"tv","outlet":{"en":"KBS 2TV","es":"KBS 2TV","zh":"KBS 2TV","ja":"KBS 2TV","ar":"KBS 2TV","ru":"KBS 2TV","ko":"KBS 2TV"},"title":{"en":"2026 KBS Song Festival Global Festival: PLAYVERSE","es":"2026 KBS Song Festival Global Festival: PLAYVERSE","zh":"2026 KBS 歌谣大祝祭 全球盛典：PLAYVERSE","ja":"2026 KBS 歌謡大祝祭 グローバルフェスティバル：PLAYVERSE","ar":"2026 KBS Song Festival Global Festival: PLAYVERSE","ru":"2026 KBS Song Festival Global Festival: PLAYVERSE","ko":"2026 KBS 가요대축제 글로벌 페스티벌 : PLAYVERSE"},"points":{"en":["Dec 18, 19:00 KST from KBS Arena, live on KBS 2TV — hosts Choo Young-woo and izna's Bang Ji-min","'K-POP multiverse PLAYVERSE' concept — lineup includes Kim Jae-joong, CL, MAMAMOO, TOMORROW X TOGETHER, NMIXX"],"es":["18 de diciembre a las 19:00 KST en KBS Arena, en directo por KBS 2TV — presentan Choo Young-woo y Bang Ji-min (izna)","Concepto «K-POP multiverso PLAYVERSE»: Kim Jae-joong, CL, MAMAMOO, TOMORROW X TOGETHER y NMIXX, entre otros"],"zh":["12 月 18 日 19:00（KST）KBS 竞技场，KBS 2TV 直播 — 主持：秋英宇、izna 方智敏","概念「K-POP 多元宇宙 PLAYVERSE」· 阵容：金在中、CL、MAMAMOO、TOMORROW X TOGETHER、NMIXX 等"],"ja":["12月18日19時(KST) KBSアリーナ、KBS 2TV生放送 — MC：チュ・ヨンウ、izna パン・ジミン","コンセプトは「K-POPマルチバース PLAYVERSE」— キム・ジェジュン、CL、MAMAMOO、TOMORROW X TOGETHER、NMIXX ら"],"ar":["18 ديسمبر الساعة 19:00 بتوقيت KST من KBS Arena، بث مباشر على KBS 2TV — التقديم: تشو يونغ-وو و بانغ جي-مين من izna","مفهوم «K-POP multiverse PLAYVERSE» — من التشكيلة: كيم جي-جونغ وCL وMAMAMOO وTOMORROW X TOGETHER وNMIXX"],"ru":["18 декабря в 19:00 KST, KBS Arena, прямой эфир на KBS 2TV — ведущие: Чу Ён-у и Пан Чи-мин (izna)","Концепция «K-POP мультивселенная PLAYVERSE» — в лайнапе Ким Джэ-джун, CL, MAMAMOO, TOMORROW X TOGETHER, NMIXX"],"ko":["12월 18일(금) 19:00 KBS아레나, KBS 2TV 생방송 — MC 추영우·이즈나 방지민","콘셉트 'K-POP 멀티버스 PLAYVERSE' · 라인업 김재중·CL·마마무·투모로우바이투게더·NMIXX 등"]}},"iv-iu-youquiz-375":{"group":{"en":"IU","es":"IU","zh":"IU","ja":"IU","ar":"IU","ru":"IU","ko":"아이유 (IU)"},"groupType":"solo","mono":"IU","tint":"orange","platform":"tv","fmt":"tv","outlet":{"en":"tvN","es":"tvN","zh":"tvN","ja":"tvN","ar":"tvN","ru":"tvN","ko":"tvN"},"title":{"en":"You Quiz on the Block Ep.375 — IU","es":"You Quiz on the Block Ep.375 — IU","zh":"You Quiz on the Block 第 375 期 — IU","ja":"ユ・クイズ ON THE BLOCK 第375回 — IU","ar":"You Quiz on the Block الحلقة 375 — IU","ru":"You Quiz on the Block, выпуск 375 — IU","ko":"유 퀴즈 온 더 블럭 375회 — 아이유"},"points":{"en":["Jan 6, 20:45 KST on tvN — her first appearance since the 100th-episode special in March 2021","Talks her sixth studio album 'Unknown Person' (out Jan 4); Noh Hee-kyung, Park Chan-gook and Kim Sung-eun join"],"es":["6 de enero a las 20:45 KST en tvN — su primera aparición desde el especial del episodio 100 en marzo de 2021","Habla de su sexto álbum de estudio 'Unknown Person' (4 de enero); también aparecen Noh Hee-kyung, Park Chan-gook y Kim Sung-eun"],"zh":["1 月 6 日 20:45（KST）tvN 播出 — 自 2021 年 3 月第 100 期特辑后时隔约 5 年 9 个月再出演","谈 30 代首张正规专辑《Unknown Person》（1 月 4 日发行）；卢熙京、朴赞国、金成恩同台"],"ja":["1月6日20時45分(KST) tvN放送 — 2021年3月の第100回特集以来、約5年9か月ぶりの出演","30代最初のフルアルバム『Unknown Person』（1月4日発売）を語る。ノ・ヒギョン、パク・チャングク、キム・ソンウンも出演"],"ar":["6 يناير الساعة 20:45 بتوقيت KST على tvN — أول ظهور لها منذ حلقة المئة في مارس 2021","تتحدث عن ألبومها السادس 'Unknown Person' (صادر في 4 يناير)؛ ويشارك نور هي-كيونغ وبارك تشان-غوك وكيم سونغ-أون"],"ru":["6 января в 20:45 KST на tvN — первое появление после спецвыпуска к сотому эпизоду в марте 2021 года","Разговор о шестом студийном альбоме 'Unknown Person' (выходит 4 января); также Но Хи-гён, Пак Чхан-гук и Ким Сон-ын"],"ko":["1월 6일 20:45 tvN 방송 · 2021년 100회 특집 이후 약 5년 9개월 만의 출연","30대 첫 정규앨범 'Unknown Person'(1월 4일 발매) 이야기 · 노희경·박찬국·김성은 동반 출연"]}},"iv-iu-teum-73":{"group":{"en":"IU","es":"IU","zh":"IU","ja":"IU","ar":"IU","ru":"IU","ko":"아이유 (IU)"},"groupType":"solo","mono":"IU","tint":"orange","platform":"tv","fmt":"tv","outlet":{"en":"SBS","es":"SBS","zh":"SBS","ja":"SBS","ar":"SBS","ru":"SBS","ko":"SBS"},"title":{"en":"Whenever Possible Ep.73 — IU & ILLIT's Wonhee","es":"Whenever Possible Ep.73 — IU y Wonhee (ILLIT)","zh":"Whenever Possible 第 73 期 — IU × ILLIT 沅禧","ja":"Whenever Possible 第73回 — IU × ILLIT ウォンヒ","ar":"Whenever Possible الحلقة 73 — IU ووونهي من ILLIT","ru":"Whenever Possible, выпуск 73 — IU и Вонхи из ILLIT","ko":"틈만나면, 73회 — 아이유 × 원희(아일릿)"},"points":{"en":["Jan 5, 21:00 KST on SBS — IU and ILLIT's Wonhee are the first guests of the new year","SBS's official page posted the preview clip on Dec 29"],"es":["5 de enero a las 21:00 KST en SBS — IU y Wonhee (ILLIT) son los primeros invitados del año","La página oficial de SBS publicó el avance el 29 de diciembre"],"zh":["1 月 5 日 21:00（KST）SBS 播出 — IU 与 ILLIT 沅禧为新年首位嘉宾","SBS 官方页面于 12 月 29 日公开预告片"],"ja":["1月5日21時(KST) SBS放送 — IUとILLIT ウォンヒが新年最初のゲスト","SBS公式サイトが12月29日に予告クリップを公開"],"ar":["5 يناير الساعة 21:00 بتوقيت KST على SBS — IU ووونهي من ILLIT أول ضيوف العام الجديد","نشر الموقع الرسمي لـ SBS مقطع التشويق في 29 ديسمبر"],"ru":["5 января в 21:00 KST на SBS — IU и Вонхи из ILLIT стали первыми гостями нового года","Официальный сайт SBS опубликовал превью-клип 29 декабря"],"ko":["1월 5일(화) 21:00 SBS 방송 · 아이유·아일릿 원희, 새해 첫 게스트","SBS 공식 홈페이지가 12월 29일 예고 클립 공개"]}},"iv-oftheblue-debut-showcase":{"group":{"en":"oftheblue","es":"oftheblue","zh":"oftheblue","ja":"oftheblue","ar":"oftheblue","ru":"oftheblue","ko":"오브더블루 (oftheblue)"},"groupType":"boy","mono":"OB","tint":"teal","platform":"showcase","fmt":"showcase","outlet":{"en":"Offline debut media showcase (Seoul)","es":"Showcase mediático presencial (Seúl)","zh":"线下出道媒体发布会（首尔）","ja":"オフライン・デビューメディアショーケース（ソウル）","ar":"عرض إعلامي حضوري للترسيم (سيول)","ru":"Офлайн медиа-шоукейс дебюта (Сеул)","ko":"오프라인 데뷔 미디어 쇼케이스 (서울)"},"title":{"en":"oftheblue Debut Media Showcase — 1st Mini Album 'out of the blue'","es":"Showcase mediático de debut de oftheblue — 1.er mini álbum 'out of the blue'","zh":"oftheblue 出道媒体发布会 — 首张迷你专辑《out of the blue》","ja":"oftheblue デビューメディアショーケース — 1stミニアルバム『out of the blue』","ar":"عرض إعلامي لأول ظهور لـ oftheblue — أول ألبوم مصغّر 'out of the blue'","ru":"Медиа-шоукейс дебюта oftheblue — первый мини-альбом 'out of the blue'","ko":"오브더블루(oftheblue) 데뷔 미디어 쇼케이스 — 첫 미니앨범 'out of the blue'"},"points":{"en":["Jan 11, 11:00 KST media showcase in Seoul; first mini album 'out of the blue' and title track '100 Beon Bye' drop at 6 p.m.","JYP's new boy group (Jaiden, Shane, Cha Min-jun, Kang Ian); SM's new boy group XTNS also holds its showcase the same day"],"es":["Showcase mediático el 11 de enero a las 11:00 KST en Seúl; el mini álbum 'out of the blue' y el tema '100 Beon Bye' salen a las 18:00","Nuevo grupo de chicos de JYP (Jaiden, Shane, Cha Min-jun, Kang Ian); el mismo día también debuta el grupo de SM, XTNS"],"zh":["1 月 11 日 11:00（KST）首尔媒体发布会；下午 6 点发行首张迷你专辑《out of the blue》及主打歌《100 Beon Bye》","JYP 新男团（Jaiden、Shane、车民俊、Kang Ian）；同日 SM 新男团 XTNS 也举行发布会"],"ja":["1月11日11時(KST) ソウルでデビューメディアショーケース。18時に1stミニアルバム『out of the blue』とタイトル曲「100 Beon Bye」を発売","JYPの新人ボーイグループ（ジェイデン、シェイン、チャ・ミンジュン、カン・イアン）。同日、SMの新人XTNSもショーケース開催"],"ar":["عرض إعلامي في 11 يناير الساعة 11:00 بتوقيت KST في سيول؛ أول ألبوم مصغّر 'out of the blue' والأغنية الرئيسية '100 Beon Bye' الساعة 6 مساءً","فرقة فتيان جديدة من JYP (جايدن، شين، تشا مين-جون، كانغ إيان)؛ وفي اليوم نفسه تقيم فرقة SM الجديدة XTNS عرضها"],"ru":["Медиа-шоукейс 11 января в 11:00 KST в Сеуле; первый мини-альбом 'out of the blue' и титульный трек '100 Beon Bye' выходят в 18:00","Новая бойз-группа JYP (Джейден, Шейн, Ча Мин-джун, Кан Иан); в тот же день шоукейс проводит и новая группа SM XTNS"],"ko":["1월 11일 11:00 서울 데뷔 미디어 쇼케이스 · 오후 6시 첫 미니앨범 'out of the blue'·타이틀곡 '100번 Bye' 발매","JYP 신인 보이그룹 (제이든·쉐인·차민준·강이안) · 같은 날 SM 신인 익스틴스(XTNS)도 쇼케이스"]}},"iv-zb1-comeback-theater":{"group":{"en":"ZEROBASEONE","es":"ZEROBASEONE","zh":"ZEROBASEONE","ja":"ZEROBASEONE","ar":"ZEROBASEONE","ru":"ZEROBASEONE","ko":"제로베이스원 (ZEROBASEONE)"},"groupType":"boy","mono":"ZB","tint":"blue","platform":"showcase","fmt":"showcase","outlet":{"en":"Mnet · M2 · Mnet Plus","es":"Mnet · M2 · Mnet Plus","zh":"Mnet · M2 · Mnet Plus","ja":"Mnet · M2 · Mnet Plus","ar":"Mnet · M2 · Mnet Plus","ru":"Mnet · M2 · Mnet Plus","ko":"Mnet · M2 · Mnet Plus"},"title":{"en":"ZEROBASEONE Comeback Theater: The Invitation","es":"ZEROBASEONE Comeback Theater: The Invitation","zh":"ZEROBASEONE 回归剧场：The Invitation","ja":"ZEROBASEONE カムバックシアター：The Invitation","ar":"ZEROBASEONE Comeback Theater: The Invitation","ru":"ZEROBASEONE Comeback Theater: The Invitation","ko":"제로베이스원 컴백 시어터: 디 인비테이션"},"points":{"en":["Opens Jan 18 (comeback day) on M2, Mnet and Mnet Plus — exact release time not yet announced","Seventh mini album 'FINE CONTROL' out Jan 18 at 6 p.m. KST; an immersive-theatre comeback show"],"es":["Se estrena el 18 de enero (día del comeback) en M2, Mnet y Mnet Plus — hora aún sin anunciar","Séptimo mini álbum 'FINE CONTROL' el 18 de enero a las 18:00 KST; un show de comeback con formato de teatro inmersivo"],"zh":["1 月 18 日（回归当天）通过 M2、Mnet、Mnet Plus 公开 — 公开时间尚未公布","第 7 张迷你专辑《FINE CONTROL》1 月 18 日 18:00 发行 · 沉浸式剧场形式的回归演出"],"ja":["1月18日（カムバック当日）M2・Mnet・Mnet Plusで公開 — 公開時刻は未発表","7thミニアルバム『FINE CONTROL』は1月18日18時発売。没入型シアター形式のカムバック公演"],"ar":["يُعرض في 18 يناير (يوم الكومباك) عبر M2 وMnet وMnet Plus — وقت العرض لم يُعلن بعد","الألبوم المصغّر السابع 'FINE CONTROL' في 18 يناير الساعة 6 مساءً بتوقيت KST؛ عرض كومباك بأسلوب المسرح التفاعلي"],"ru":["Премьера 18 января (в день камбэка) на M2, Mnet и Mnet Plus — точное время не объявлено","Седьмой мини-альбом 'FINE CONTROL' выходит 18 января в 18:00 KST; иммерсивное театральное шоу"],"ko":["1월 18일(컴백 당일) M2·Mnet·Mnet Plus 공개 — 공개 시각은 미발표","미니 7집 'FINE CONTROL' 1월 18일 18:00 발매 · 몰입형 연극 형식의 컴백 공연"]}},"iv-pippp-showcase":{"group":{"en":"PIPPP","es":"PIPPP","zh":"PIPPP","ja":"PIPPP","ar":"PIPPP","ru":"PIPPP","ko":"핍 (PIPPP)"},"groupType":"girl","mono":"PP","tint":"pink","platform":"showcase","fmt":"showcase","outlet":{"en":"Offline showcase (YES24 Live Hall, Seoul)","es":"Showcase presencial (YES24 Live Hall, Seúl)","zh":"线下发布会（YES24 Live Hall，首尔）","ja":"オフラインショーケース（YES24ライブホール、ソウル）","ar":"عرض حضوري (YES24 Live Hall، سيول)","ru":"Офлайн-шоукейс (YES24 Live Hall, Сеул)","ko":"오프라인 쇼케이스 (예스24 라이브홀, 서울)"},"title":{"en":"PIPPP 1st EP [PINK AURORA] Showcase","es":"Showcase del 1.er EP [PINK AURORA] de PIPPP","zh":"PIPPP 首张 EP《PINK AURORA》发行纪念发布会","ja":"PIPPP 1st EP『PINK AURORA』発売記念ショーケース","ar":"عرض بمناسبة إصدار أول EP لـ PIPPP '[PINK AURORA]'","ru":"Шоукейс к выходу 1-го EP [PINK AURORA] от PIPPP","ko":"PIPPP 1st EP [PINK AURORA] 발매기념 쇼케이스"},"points":{"en":["Jan 11, 20:00 KST at YES24 Live Hall, Gwangjin-gu, Seoul — entry by lottery for album buyers","ATRP's first girl group PIPPP; the EP arrives Jan 18 at 6 p.m. KST"],"es":["11 de enero a las 20:00 KST en YES24 Live Hall (Gwangjin-gu, Seúl) — acceso por sorteo entre compradores del álbum","PIPPP, el primer grupo femenino de ATRP; el EP sale el 18 de enero a las 18:00 KST"],"zh":["1 月 11 日 20:00（KST）首尔广津区 YES24 Live Hall · 专辑购买者抽选入场","ATRP 首个女团 PIPPP · EP 于 1 月 18 日 18:00 发行"],"ja":["1月11日20時(KST) ソウル・広津区 YES24ライブホール — アルバム購入者から抽選招待","ATRP初のガールグループPIPPP。EPは1月18日18時に発売"],"ar":["11 يناير الساعة 20:00 بتوقيت KST في YES24 Live Hall بمنطقة غوانغجين، سيول — الدخول بالقرعة لمشتري الألبوم","PIPPP، أول فرقة فتيات من ATRP؛ يصدر الـEP في 18 يناير الساعة 6 مساءً بتوقيت KST"],"ru":["11 января в 20:00 KST, YES24 Live Hall, Кванджин-гу, Сеул — вход по розыгрышу среди покупателей альбома","PIPPP — первая гёрл-группа ATRP; EP выходит 18 января в 18:00 KST"],"ko":["1월 11일 20:00 서울 광진구 예스24 라이브홀 · 앨범 구매자 추첨 초대","ATRP 첫 걸그룹 핍(PIPPP) · EP는 1월 18일 18:00 발매"]}},"iv-babydontcry-jp-showcase":{"group":{"en":"Baby DONT Cry","es":"Baby DONT Cry","zh":"Baby DONT Cry","ja":"Baby DONT Cry","ar":"Baby DONT Cry","ru":"Baby DONT Cry","ko":"Baby DONT Cry"},"groupType":"girl","mono":"BD","tint":"pink","platform":"showcase","fmt":"showcase","outlet":{"en":"Offline showcase (duo MUSIC EXCHANGE, Tokyo)","es":"Showcase presencial (duo MUSIC EXCHANGE, Tokio)","zh":"线下发布会（duo MUSIC EXCHANGE，东京）","ja":"オフラインショーケース（duo MUSIC EXCHANGE、東京）","ar":"عرض حضوري (duo MUSIC EXCHANGE، طوكيو)","ru":"Офлайн-шоукейс (duo MUSIC EXCHANGE, Токио)","ko":"오프라인 쇼케이스 (duo MUSIC EXCHANGE, 도쿄)"},"title":{"en":"Baby DONT Cry JAPAN DEBUT SHOWCASE 'DAYBREAK'","es":"Baby DONT Cry JAPAN DEBUT SHOWCASE 'DAYBREAK'","zh":"Baby DONT Cry 日本出道发布会「DAYBREAK」","ja":"Baby DONT Cry JAPAN DEBUT SHOWCASE「DAYBREAK」","ar":"Baby DONT Cry JAPAN DEBUT SHOWCASE 'DAYBREAK'","ru":"Baby DONT Cry JAPAN DEBUT SHOWCASE 'DAYBREAK'","ko":"Baby DONT Cry JAPAN DEBUT SHOWCASE 「DAYBREAK」"},"points":{"en":["Jan 19 at duo MUSIC EXCHANGE, Shibuya, Tokyo — doors 18:15, start 19:00 JST","P NATION girl group's first solo show in Japan; Japanese debut mini album follows on Jan 20"],"es":["19 de enero en duo MUSIC EXCHANGE, Shibuya, Tokio — apertura 18:15, inicio 19:00 JST","Primer concierto en solitario en Japón del grupo de P NATION; el mini álbum de debut japonés sale el 20 de enero"],"zh":["1 月 19 日 东京涩谷 duo MUSIC EXCHANGE · 18:15 入场，19:00 开演","P NATION 女团的首场日本单独演出 · 1 月 20 日发行日本出道迷你专辑"],"ja":["1月19日 東京・渋谷 duo MUSIC EXCHANGE — OPEN 18:15 / START 19:00","P NATIONのガールグループ初の日本単独公演。1月20日に日本デビューミニアルバムを発売"],"ar":["19 يناير في duo MUSIC EXCHANGE بشيبويا، طوكيو — الأبواب 18:15 والبداية 19:00 بتوقيت JST","أول عرض منفرد في اليابان لفرقة P NATION؛ ويصدر ألبوم الديبو المصغّر الياباني في 20 يناير"],"ru":["19 января в duo MUSIC EXCHANGE, Сибуя, Токио — двери 18:15, начало 19:00 JST","Первый сольный концерт гёрл-группы P NATION в Японии; японский дебютный мини-альбом выйдет 20 января"],"ko":["1월 19일(화) 도쿄 시부야 duo MUSIC EXCHANGE · 오픈 18:15, 공연 19:00","P NATION 걸그룹의 첫 일본 단독 공연 · 1월 20일 일본 데뷔 미니앨범 발매"]}},"iv-wonder-attack-showcase":{"group":{"en":"WONDER ATTACK","es":"WONDER ATTACK","zh":"WONDER ATTACK","ja":"WONDER ATTACK","ar":"WONDER ATTACK","ru":"WONDER ATTACK","ko":"원더어택 (WONDER ATTACK)"},"groupType":"boy","mono":"WA","tint":"violet","platform":"showcase","fmt":"showcase","outlet":{"en":"Offline showcase (Ilchi Art Hall, Seoul)","es":"Showcase presencial (Ilchi Art Hall, Seúl)","zh":"线下发布会（一智艺术厅，首尔）","ja":"オフラインショーケース（イルジアートホール、ソウル）","ar":"عرض حضوري (Ilchi Art Hall، سيول)","ru":"Офлайн-шоукейс (Ilchi Art Hall, Сеул)","ko":"오프라인 쇼케이스 (일지아트홀, 서울)"},"title":{"en":"WONDER ATTACK Debut Showcase 'DEAR TOMORROW'","es":"Showcase de debut de WONDER ATTACK 'DEAR TOMORROW'","zh":"WONDER ATTACK 出道发布会《DEAR TOMORROW》","ja":"WONDER ATTACK デビューショーケース『DEAR TOMORROW』","ar":"عرض ظهور WONDER ATTACK الأول 'DEAR TOMORROW'","ru":"Дебютный шоукейс WONDER ATTACK 'DEAR TOMORROW'","ko":"WONDER ATTACK DEBUT SHOWCASE ‘DEAR TOMORROW’"},"points":{"en":["Jan 4, 20:00 KST at Ilchi Art Hall, Gangnam-gu, Seoul — release day of debut single 'DEAR TOMORROW'","Running time 100 min; all seats 33,000 KRW via Melon Ticket only"],"es":["4 de enero a las 20:00 KST en Ilchi Art Hall (Gangnam-gu, Seúl) — día de lanzamiento del sencillo 'DEAR TOMORROW'","Duración 100 min; todas las localidades a 33.000 KRW, solo en Melon Ticket"],"zh":["1 月 4 日 20:00（KST）首尔江南区 一智艺术厅 · 出道单曲《DEAR TOMORROW》发行日","时长 100 分钟 · 全场 33,000 韩元 · Melon Ticket 独家售票"],"ja":["1月4日20時(KST) ソウル・江南区 イルジアートホール — デビューシングル「DEAR TOMORROW」発売日","鑑賞時間100分・全席33,000ウォン・Melon Ticket限定販売"],"ar":["4 يناير الساعة 20:00 بتوقيت KST في Ilchi Art Hall بمنطقة غانغنام، سيول — يوم إصدار الأغنية الأولى 'DEAR TOMORROW'","المدة 100 دقيقة؛ جميع المقاعد بـ33,000 وون عبر Melon Ticket فقط"],"ru":["4 января в 20:00 KST, Ilchi Art Hall, Каннам-гу, Сеул — день выхода дебютного сингла 'DEAR TOMORROW'","Длительность 100 минут; все места 33 000 вон, только на Melon Ticket"],"ko":["1월 4일 20:00 서울 강남구 일지아트홀 · 데뷔 싱글 'DEAR TOMORROW' 발매일","관람 100분 · 전석 33,000원 · 멜론티켓 단독 판매"]}},"iv-idolradio-countdown-2027":{"group":{"en":"THE BOYZ Sunwoo & Eric (DJs) · guests POW, WHIB, TUNEXX","es":"THE BOYZ Sunwoo y Eric (DJ) · invitados POW, WHIB, TUNEXX","zh":"THE BOYZ 善旴·Eric（DJ）· 嘉宾 POW、WHIB、TUNEXX","ja":"THE BOYZ ソヌ・エリック（DJ）／ゲスト POW・WHIB・TUNEXX","ar":"THE BOYZ سونو وإريك (DJ) · الضيوف POW وWHIB وTUNEXX","ru":"THE BOYZ Сону и Эрик (DJ) · гости POW, WHIB, TUNEXX","ko":"더보이즈 선우·에릭 (DJ), 게스트 파우·휘브·튜넥스"},"groupType":"boy","mono":"IR","tint":"teal","platform":"radio","fmt":"radio","outlet":{"en":"MBC FM4U 91.9MHz · YouTube IDOL RADIO Universe","es":"MBC FM4U 91.9MHz · YouTube IDOL RADIO Universe","zh":"MBC FM4U 91.9MHz · YouTube IDOL RADIO Universe","ja":"MBC FM4U 91.9MHz・YouTube『アイドルラジオ』ユニバース","ar":"MBC FM4U 91.9MHz · قناة YouTube IDOL RADIO Universe","ru":"MBC FM4U 91.9MHz · YouTube IDOL RADIO Universe","ko":"MBC FM4U 91.9MHz · YouTube 아이돌 라디오 유니버스"},"title":{"en":"IDOL RADIO 2027 Countdown (EP#262)","es":"IDOL RADIO 2027 Countdown (EP#262)","zh":"IDOL RADIO 2027 倒计时特辑（EP#262）","ja":"アイドルラジオ 2027 カウントダウン（EP#262）","ar":"IDOL RADIO 2027 Countdown (EP#262)","ru":"IDOL RADIO 2027 Countdown (EP#262)","ko":"아이돌 라디오 2027 카운트다운 (EP#262)"},"points":{"en":["Dec 31, 22:00–01:00 KST, three-hour live special (MBC FM4U 91.9MHz and YouTube simulcast)","DJs THE BOYZ's Sunwoo & Eric; POW, WHIB and TUNEXX join from 23:00"],"es":["31 de diciembre de 22:00 a 01:00 KST, especial en directo de tres horas (MBC FM4U 91.9MHz y YouTube)","DJ: Sunwoo y Eric (THE BOYZ); POW, WHIB y TUNEXX se suman desde las 23:00"],"zh":["12 月 31 日 22:00~次日 01:00（KST）3 小时直播（MBC FM4U 91.9MHz 与 YouTube 同步）","DJ：THE BOYZ 善旴·Eric · 嘉宾 POW、WHIB、TUNEXX 23:00 起登场"],"ja":["12月31日22時〜翌1時(KST) 3時間生放送（MBC FM4U 91.9MHz・YouTube同時）","DJ：THE BOYZ ソヌ・エリック／ゲスト：POW、WHIB、TUNEXX は23時から出演"],"ar":["31 ديسمبر من 22:00 إلى 01:00 بتوقيت KST، بث مباشر خاص لثلاث ساعات (MBC FM4U 91.9MHz ويوتيوب معًا)","الدي جي: سونو وإريك من THE BOYZ؛ وينضم POW وWHIB وTUNEXX من الساعة 23:00"],"ru":["31 декабря с 22:00 до 01:00 KST, трёхчасовой прямой спецвыпуск (MBC FM4U 91.9MHz и YouTube)","Ведущие: Сону и Эрик (THE BOYZ); POW, WHIB и TUNEXX присоединятся с 23:00"],"ko":["12월 31일 22:00~새벽 1:00 3시간 생방송 (MBC FM4U 91.9MHz·유튜브 동시)","DJ 더보이즈 선우·에릭 · 게스트 파우·휘브·튜넥스 23:00부터"]}}};

/* embedded fallback facts (mirrors interviews_live_real.json) */
var INTERVIEWS_REAL_CORE = [{"id":"iv-mbc-gayo-2026","event_at_kst":"2026-12-31T20:50:00+09:00","date_note":"","status":"upcoming","source_url":"https://program.imbc.com/2026gayo"},{"id":"iv-sbs-gayo-2026","event_at_kst":"2026-12-24T16:30:00+09:00","date_note":"양일 개최: 1일차 2026-12-24 16:30 / 2일차 2026-12-25 17:30 (현장 본공연 기준, SBS 공식 홈페이지)","status":"ended","source_url":"https://gayo.sbs.co.kr/"},{"id":"iv-kbs-gayo-2026","event_at_kst":"2026-12-18T19:00:00+09:00","date_note":"","status":"ended","source_url":"https://kstar.kbs.co.kr/list_view.html?idx=415016"},{"id":"iv-iu-youquiz-375","event_at_kst":"2027-01-06T20:45:00+09:00","date_note":"","status":"upcoming","source_url":"https://tvn.cjenm.com/ko/youquizontheblock/video/"},{"id":"iv-iu-teum-73","event_at_kst":"2027-01-05T21:00:00+09:00","date_note":"","status":"upcoming","source_url":"https://programs.sbs.co.kr/enter/teum/main"},{"id":"iv-oftheblue-debut-showcase","event_at_kst":"2027-01-11T11:00:00+09:00","date_note":"같은 날 18:00 첫 미니앨범 'out of the blue' 발매","status":"upcoming","source_url":"https://isplus.com/article/view/isp202612290078"},{"id":"iv-zb1-comeback-theater","event_at_kst":null,"date_note":"2027-01-18(컴백 당일) 공개, 공개 시각 미발표. 앨범 'FINE CONTROL'은 2027-01-18 18:00 KST 발매.","status":"upcoming","source_url":"https://www.joynews24.com/view/9991947"},{"id":"iv-pippp-showcase","event_at_kst":"2027-01-11T20:00:00+09:00","date_note":"","status":"upcoming","source_url":"https://weverse.io/pippp/notice/42172"},{"id":"iv-babydontcry-jp-showcase","event_at_kst":"2027-01-19T19:00:00+09:00","date_note":"","status":"upcoming","source_url":"https://babydontcryjapan.com/news/detail/97446"},{"id":"iv-wonder-attack-showcase","event_at_kst":"2027-01-04T20:00:00+09:00","date_note":"","status":"upcoming","source_url":"https://ticket.melon.com/performance/index.htm?prodId=214535"},{"id":"iv-idolradio-countdown-2027","event_at_kst":"2026-12-31T22:00:00+09:00","date_note":"","status":"upcoming","source_url":"https://www.imbc.com/broad/radio/fm4u/idolradio/"}];

function buildIv(r){
  var x = IV_X[r.id];
  if(!x) return null;
  return {
    id: r.id,
    group: x.group,
    groupType: x.groupType,
    mono: x.mono,
    tint: x.tint,
    platform: x.platform,
    fmt: x.fmt,
    outlet: x.outlet,
    url: r.source_url,
    at: (r.event_at_kst != null && r.event_at_kst !== '') ? r.event_at_kst : null,
    dateNote: r.date_note || '',
    status: r.status || 'upcoming',
    title: x.title,
    points: x.points
  };
}
var INTERVIEWS = INTERVIEWS_REAL_CORE.map(buildIv).filter(Boolean);

/* translated display fields by dataset id (7 languages) */
var MAP_X = {"sch-straykids-run-it-seoul-special":{"group":{"en":"Stray Kids","es":"Stray Kids","zh":"Stray Kids","ja":"Stray Kids","ar":"ستري كيدز","ru":"Stray Kids","ko":"스트레이 키즈 (Stray Kids)"},"groupType":"boy","eventType":"concert","mono":"SK","tint":"blue","cityKey":"citySeoul","venue":{"en":"Gocheok Sky Dome","es":"Gocheok Sky Dome","zh":"高尺天空巨蛋","ja":"高尺スカイドーム","ar":"قبة جوتشيوك سكاي دوم","ru":"Gocheok Sky Dome","ko":"고척스카이돔"},"eventName":{"en":"Stray Kids World Tour 'RUN IT SEOUL SPECIAL'","es":"Stray Kids World Tour 'RUN IT SEOUL SPECIAL'","zh":"Stray Kids World Tour《RUN IT SEOUL SPECIAL》","ja":"Stray Kids World Tour『RUN IT SEOUL SPECIAL』","ar":"Stray Kids World Tour 'RUN IT SEOUL SPECIAL'","ru":"Stray Kids World Tour 'RUN IT SEOUL SPECIAL'","ko":"Stray Kids World Tour 〈RUN IT SEOUL SPECIAL〉"},"sourceName":{"en":"Stray Kids official site notice (JYP Entertainment)","es":"","zh":"","ja":"","ar":"","ru":"","ko":"JYP엔터테인먼트 스트레이 키즈 공식 사이트 공지"}},"sch-mamamoo-4ward-finale-seoul":{"group":{"en":"MAMAMOO","es":"MAMAMOO","zh":"MAMAMOO","ja":"MAMAMOO","ar":"مامامو","ru":"MAMAMOO","ko":"마마무 (MAMAMOO)"},"groupType":"girl","eventType":"concert","mono":"MM","tint":"pink","cityKey":"citySeoul","venue":{"en":"Ticketlink Live Arena","es":"Ticketlink Live Arena","zh":"奥林匹克公园手球馆 (Ticketlink Live Arena)","ja":"チケットリンク・ライブアリーナ","ar":"صالة تيكتلينك لايف آرينا","ru":"Ticketlink Live Arena","ko":"티켓링크 라이브 아레나"},"eventName":{"en":"MAMAMOO 2026 WORLD TOUR [4WARD] FINALE in SEOUL","es":"MAMAMOO 2026 WORLD TOUR [4WARD] FINALE in SEOUL","zh":"MAMAMOO 2026 WORLD TOUR [4WARD] FINALE in SEOUL","ja":"MAMAMOO 2026 WORLD TOUR [4WARD] FINALE in SEOUL","ar":"MAMAMOO 2026 WORLD TOUR [4WARD] FINALE in SEOUL","ru":"MAMAMOO 2026 WORLD TOUR [4WARD] FINALE in SEOUL","ko":"마마무(MAMAMOO) 2026 WORLD TOUR [4WARD] FINALE in SEOUL"},"sourceName":{"en":"Ticketlink notice (official ticket open guide)","es":"","zh":"","ja":"","ar":"","ru":"","ko":"티켓링크 공지사항 (공식 티켓 오픈 안내)"}},"sch-sjde-ode-venture-park-popup":{"group":{"en":"SUPER JUNIOR-D&E","es":"SUPER JUNIOR-D&E","zh":"SUPER JUNIOR-D&E","ja":"SUPER JUNIOR-D&E","ar":"سوبر جونيور-D&E","ru":"SUPER JUNIOR-D&E","ko":"슈퍼주니어-D&E (SUPER JUNIOR-D&E)"},"groupType":"boy","eventType":"popup","mono":"SJ","tint":"blue","cityKey":"citySeoul","venue":{"en":"mm SEONGSU","es":"mm SEONGSU","zh":"mm 圣水 (mm SEONGSU)","ja":"mm聖水（mm SEONGSU）","ar":"mm SEONGSU","ru":"mm SEONGSU","ko":"mm성수 (mmSEONGSU)"},"eventName":{"en":"SUPER JUNIOR-D&E 15th POP-UP STORE : ODE-VENTURE PARK","es":"SUPER JUNIOR-D&E 15th POP-UP STORE : ODE-VENTURE PARK","zh":"SUPER JUNIOR-D&E 15th POP-UP STORE : ODE-VENTURE PARK","ja":"SUPER JUNIOR-D&E 15th POP-UP STORE : ODE-VENTURE PARK","ar":"SUPER JUNIOR-D&E 15th POP-UP STORE : ODE-VENTURE PARK","ru":"SUPER JUNIOR-D&E 15th POP-UP STORE : ODE-VENTURE PARK","ko":"SUPER JUNIOR-D&E 15th POP-UP STORE : ODE-VENTURE PARK"},"sourceName":{"en":"fromm store official reservation page","es":"","zh":"","ja":"","ar":"","ru":"","ko":"fromm store 공식 예약 페이지"}},"sch-golden-disc-awards-41":{"group":{"en":"Golden Disc Awards","es":"Golden Disc Awards","zh":"金唱片大奖","ja":"ゴールデンディスクアワード","ar":"جوائز Golden Disc","ru":"Golden Disc Awards","ko":"골든디스크어워즈"},"groupType":"mixed","eventType":"award","mono":"GD","tint":"green","cityKey":"cityHanoi","venue":{"en":"VEC (Vietnam Exposition Center) outdoor stage","es":"Escenario exterior del VEC (Vietnam Exposition Center)","zh":"VEC（越南展览中心）户外特设舞台","ja":"VEC（ベトナム国際展示場）屋外特設ステージ","ar":"المسرح الخارجي في VEC (مركز فيتنام للمعارض)","ru":"Открытая сцена VEC (вьетнамский выставочный центр)","ko":"VEC (Vietnam Exposition Center) 야외 특설무대"},"eventName":{"en":"The 41st Golden Disc Awards with MBBank","es":"41.º Golden Disc Awards with MBBank","zh":"第 41 届金唱片大奖 with MBBank","ja":"第41回ゴールデンディスクアワード with MBBank","ar":"حفل جوائز Golden Disc الـ41 with MBBank","ru":"41-я церемония Golden Disc Awards with MBBank","ko":"제41회 골든디스크어워즈 with MBBank"},"sourceName":{"en":"MBC News (iMBC) · ABEMA official press release","es":"","zh":"","ja":"","ar":"","ru":"","ko":"MBC 연예뉴스(iMBC) · ABEMA 공식 보도자료"}},"sch-inkigayo-iu-20270110":{"group":{"en":"IU","es":"IU","zh":"IU","ja":"IU","ar":"IU","ru":"IU","ko":"아이유 (IU)"},"groupType":"solo","eventType":"music_show","mono":"IU","tint":"violet","cityKey":"citySeoul","venue":{"en":"SBS Prism Tower, Sangam","es":"SBS Prism Tower, Sangam","zh":"SBS Prism Tower 公开厅（上岩）","ja":"SBSプリズムタワー公開ホール（上岩）","ar":"قاعة SBS Prism Tower، سانغام","ru":"SBS Prism Tower, Сангам","ko":"SBS 프리즘타워 공개홀 (상암)"},"eventName":{"en":"SBS Inkigayo — IU (Jan 10, 2027)","es":"SBS Inkigayo — IU (10 de enero de 2027)","zh":"SBS 人气歌谣 — IU 出演（2027 年 1 月 10 日）","ja":"SBS 人気歌謡 — IU 出演（2027年1月10日）","ar":"SBS Inkigayo — IU (10 يناير 2027)","ru":"SBS Inkigayo — IU (10 января 2027 г.)","ko":"SBS 인기가요 — 아이유 출연 (2027년 1월 10일)"},"sourceName":{"en":"Berriz · IU official fanclub (Uaena) notice","es":"","zh":"","ja":"","ar":"","ru":"","ko":"Berriz · 아이유 공식 팬클럽(유애나) 공지 (아이유 공식 채널)"}},"sch-nctwish-into-the-wish-seoul":{"group":{"en":"NCT WISH","es":"NCT WISH","zh":"NCT WISH","ja":"NCT WISH","ar":"NCT WISH","ru":"NCT WISH","ko":"엔시티 위시 (NCT WISH)"},"groupType":"boy","eventType":"concert","mono":"NW","tint":"blue","cityKey":"citySeoul","venue":{"en":"Gocheok Sky Dome","es":"Gocheok Sky Dome","zh":"高尺天空巨蛋","ja":"高尺スカイドーム","ar":"قبة جوتشيوك سكاي دوم","ru":"Gocheok Sky Dome","ko":"고척스카이돔"},"eventName":{"en":"NCT WISH 2nd CONCERT TOUR 'INTO THE WISH : Face Our WISH' IN SEOUL","es":"NCT WISH 2nd CONCERT TOUR 'INTO THE WISH : Face Our WISH' IN SEOUL","zh":"NCT WISH 2nd CONCERT TOUR 'INTO THE WISH : Face Our WISH' IN SEOUL","ja":"NCT WISH 2nd CONCERT TOUR 'INTO THE WISH : Face Our WISH' IN SEOUL","ar":"NCT WISH 2nd CONCERT TOUR 'INTO THE WISH : Face Our WISH' IN SEOUL","ru":"NCT WISH 2nd CONCERT TOUR 'INTO THE WISH : Face Our WISH' IN SEOUL","ko":"NCT WISH 2nd CONCERT TOUR ‘INTO THE WISH : Face Our WISH’ IN SEOUL"},"sourceName":{"en":"Weverse · NCT WISH official notice (SM ENTERTAINMENT)","es":"","zh":"","ja":"","ar":"","ru":"","ko":"Weverse · NCT WISH 공식 공지 (SM ENTERTAINMENT)"}},"sch-taeyeon-fly-seoul":{"group":{"en":"TAEYEON","es":"TAEYEON","zh":"泰妍","ja":"テヨン","ar":"تايكون","ru":"Тхэён","ko":"태연 (TAEYEON)"},"groupType":"solo","eventType":"concert","mono":"TY","tint":"violet","cityKey":"citySeoul","venue":{"en":"KSPO DOME (Olympic Gymnastics Arena)","es":"KSPO DOME (Gimnasio Olímpico)","zh":"KSPO DOME（奥林匹克体操竞技场）","ja":"KSPO DOME（オリンピック体操競技場）","ar":"KSPO DOME (صالة الأولمبيك للجمباز)","ru":"KSPO DOME (Олимпийская арена гимнастики)","ko":"KSPO DOME (올림픽체조경기장)"},"eventName":{"en":"TAEYEON CONCERT - F.L.Y. in Seoul","es":"TAEYEON CONCERT - F.L.Y. in Seoul","zh":"TAEYEON CONCERT - F.L.Y. in Seoul","ja":"TAEYEON CONCERT - F.L.Y. in Seoul","ar":"TAEYEON CONCERT - F.L.Y. in Seoul","ru":"TAEYEON CONCERT - F.L.Y. in Seoul","ko":"TAEYEON CONCERT - F.L.Y. in Seoul"},"sourceName":{"en":"Weverse · TAEYEON official notice","es":"","zh":"","ja":"","ar":"","ru":"","ko":"Weverse · TAEYEON 공식 공지"}},"sch-d-awards-2027":{"group":{"en":"D Awards","es":"D Awards","zh":"D 大奖","ja":"Dアワード","ar":"جوائز D","ru":"D Awards","ko":"디 어워즈 (D AWARDS 2027)"},"groupType":"mixed","eventType":"award","mono":"DA","tint":"green","cityKey":"cityIncheon","venue":{"en":"Namdong Gymnasium, Incheon","es":"Gimnasio de Namdong, Incheon","zh":"仁川南洞体育馆","ja":"仁川 南洞体育館","ar":"صالة نامدونغ، إنتشون","ru":"Дворец спорта Намдон, Инчхон","ko":"인천 남동체육관"},"eventName":{"en":"D Awards 2027","es":"D Awards 2027","zh":"D Awards 2027（D 大奖）","ja":"Dアワード 2027","ar":"جوائز D 2027","ru":"D Awards 2027","ko":"디 어워즈 2027 (D AWARDS 2027)"},"sourceName":{"en":"D Awards official website","es":"","zh":"","ja":"","ar":"","ru":"","ko":"D Awards 공식 홈페이지"}},"sch-ateez-zero-to-all-incheon":{"group":{"en":"ATEEZ","es":"ATEEZ","zh":"ATEEZ","ja":"ATEEZ","ar":"إيتيز","ru":"ATEEZ","ko":"에이티즈 (ATEEZ)"},"groupType":"boy","eventType":"concert","mono":"AT","tint":"blue","cityKey":"cityIncheon","venue":{"en":"NAVER ARENA at INSPIRE","es":"NAVER ARENA at INSPIRE","zh":"NAVER ARENA at INSPIRE（仁川应斯派尔）","ja":"NAVER ARENA at INSPIRE","ar":"NAVER ARENA at INSPIRE","ru":"NAVER ARENA at INSPIRE","ko":"네이버 아레나 앳 인스파이어 (NAVER ARENA at INSPIRE)"},"eventName":{"en":"2027 ATEEZ WORLD TOUR [ZERO TO ALL] IN INCHEON","es":"2027 ATEEZ WORLD TOUR [ZERO TO ALL] IN INCHEON","zh":"2027 ATEEZ WORLD TOUR [ZERO TO ALL] IN INCHEON","ja":"2027 ATEEZ WORLD TOUR [ZERO TO ALL] IN INCHEON","ar":"2027 ATEEZ WORLD TOUR [ZERO TO ALL] IN INCHEON","ru":"2027 ATEEZ WORLD TOUR [ZERO TO ALL] IN INCHEON","ko":"2027 ATEEZ WORLD TOUR [ZERO TO ALL] IN INCHEON"},"sourceName":{"en":"ATEEZ official site notice (KQ Entertainment)","es":"","zh":"","ja":"","ar":"","ru":"","ko":"KQ엔터테인먼트 ATEEZ 공식 사이트 공지"}},"sch-fromis9-fanmeeting-2027":{"group":{"en":"fromis_9","es":"fromis_9","zh":"fromis_9","ja":"fromis_9","ar":"fromis_9","ru":"fromis_9","ko":"프로미스나인 (fromis_9)"},"groupType":"girl","eventType":"fanmeeting","mono":"F9","tint":"pink","cityKey":"citySeoul","venue":{"en":"Kyung Hee University Grand Peace Hall","es":"Gran Sala de la Paz, Universidad Kyung Hee","zh":"庆熙大学和平殿堂","ja":"慶熙大学 平和の殿堂","ar":"قاعة السلام الكبرى بجامعة كيونغ هي","ru":"Гранд-холл мира, Университет Кёнхи","ko":"경희대학교 평화의전당"},"eventName":{"en":"2027 fromis_9 2nd FANMEETING [FROMIS ON AIR : Friend]","es":"2027 fromis_9 2nd FANMEETING [FROMIS ON AIR : Friend]","zh":"2027 fromis_9 2nd FANMEETING [FROMIS ON AIR : Friend]","ja":"2027 fromis_9 2nd FANMEETING [FROMIS ON AIR : Friend]","ar":"2027 fromis_9 2nd FANMEETING [FROMIS ON AIR : Friend]","ru":"2027 fromis_9 2nd FANMEETING [FROMIS ON AIR : Friend]","ko":"2027 fromis_9 2nd FANMEETING [FROMIS ON AIR : 친구]"},"sourceName":{"en":"Ticketlink notice (official ticket open guide)","es":"","zh":"","ja":"","ar":"","ru":"","ko":"티켓링크 공지사항 (공식 티켓 오픈 안내)"}},"sch-ive-encore-seoul":{"group":{"en":"IVE","es":"IVE","zh":"IVE","ja":"IVE","ar":"آيف","ru":"IVE","ko":"아이브 (IVE)"},"groupType":"girl","eventType":"concert","mono":"IV","tint":"pink","cityKey":"citySeoul","venue":{"en":"KSPO DOME (Olympic Gymnastics Arena)","es":"KSPO DOME (Gimnasio Olímpico)","zh":"KSPO DOME（奥林匹克体操竞技场）","ja":"KSPO DOME（オリンピック体操競技場）","ar":"KSPO DOME (صالة الأولمبيك للجمباز)","ru":"KSPO DOME (Олимпийская арена гимнастики)","ko":"KSPO DOME (올림픽체조경기장)"},"eventName":{"en":"IVE WORLD TOUR 'SHOW WHAT I AM' ENCORE","es":"IVE WORLD TOUR 'SHOW WHAT I AM' ENCORE","zh":"IVE WORLD TOUR《SHOW WHAT I AM》ENCORE","ja":"IVE WORLD TOUR『SHOW WHAT I AM』ENCORE","ar":"IVE WORLD TOUR 'SHOW WHAT I AM' ENCORE","ru":"IVE WORLD TOUR 'SHOW WHAT I AM' ENCORE","ko":"IVE WORLD TOUR 〈SHOW WHAT I AM〉 ENCORE"},"sourceName":{"en":"Melon Ticket official performance page (exclusive sales)","es":"","zh":"","ja":"","ar":"","ru":"","ko":"멜론티켓 공식 공연 정보 (단독판매)"}},"sch-hanteo-music-awards-2026":{"group":{"en":"Hanteo Music Awards","es":"Hanteo Music Awards","zh":"韩特音乐大奖","ja":"ハント音楽大賞","ar":"جوائز هانتيو للموسيقى","ru":"Hanteo Music Awards","ko":"한터뮤직어워즈"},"groupType":"mixed","eventType":"award","mono":"HM","tint":"green","cityKey":"cityGoyang","venue":{"en":"KINTEX Exhibition Hall 1","es":"KINTEX, Pabellón 1","zh":"KINTEX 第 1 展馆 1 厅","ja":"KINTEX 第1展示場 1ホール","ar":"قاعة 1 في مركز KINTEX للمعارض","ru":"KINTEX, выставочный зал 1","ko":"킨텍스 제1전시장 1홀"},"eventName":{"en":"34th Hanteo Music Awards 2026 (HMA 2026)","es":"34.º Hanteo Music Awards 2026 (HMA 2026)","zh":"第 34 届韩特音乐大奖 2026（HMA 2026）","ja":"第34回ハント音楽大賞 2026（HMA 2026）","ar":"جوائز هانتيو للموسيقى الـ34 لعام 2026 (HMA 2026)","ru":"34-я церемония Hanteo Music Awards 2026 (HMA 2026)","ko":"34주년 한터뮤직어워즈 2026 (HMA 2026)"},"sourceName":{"en":"Hanteo Music Awards official website · Hanteo News","es":"","zh":"","ja":"","ar":"","ru":"","ko":"34주년 한터뮤직어워즈 2026 공식 홈페이지 · 한터뉴스"}}};

/* embedded fallback facts (mirrors official_schedules_real.json, chronological) */
var SCHED_REAL_CORE = [{"id":"sch-straykids-run-it-seoul-special","lat":37.4980629,"lng":126.8670625,"event_at_kst":"2027-01-01T18:00:00+09:00","date_note":"2027-01-01(금) 18:00, 2027-01-02(토) 17:00 — 총 2회","last_official_check_at":"2026-12-31T11:15:00+09:00","source_url":"https://straykids.jype.com/notice/b6bj5grg"},{"id":"sch-sjde-ode-venture-park-popup","lat":37.54131,"lng":127.0598727,"event_at_kst":"2027-01-02T11:00:00+09:00","date_note":"2027-01-02(토) ~ 2027-01-06(수), 매일 11:00~20:45 (fromm 공지 기준). 회차당 40명, 45분 운영.","last_official_check_at":"2026-12-31T11:15:00+09:00","source_url":"https://store.frommyarti.com/en/bundle/31455"},{"id":"sch-mamamoo-4ward-finale-seoul","lat":37.5173557,"lng":127.1262224,"event_at_kst":"2027-01-02T17:00:00+09:00","date_note":"2027-01-02(토) 17:00, 2027-01-03(일) 16:00","last_official_check_at":"2026-12-31T11:15:00+09:00","source_url":"https://www.ticketlink.co.kr/help/notice/66663"},{"id":"sch-golden-disc-awards-41","lat":21.0865613,"lng":105.8627933,"event_at_kst":"2027-01-09T20:00:00+09:00","date_note":"2027-01-09(토)~10(일) 양일. 본편 20:00 KST(하노이 18:00), 레드카펫 18:00 KST.","last_official_check_at":"2026-12-31T11:15:00+09:00","source_url":"https://enews.imbc.com/News/RetrieveNewsInfo/517096"},{"id":"sch-inkigayo-iu-20270110","lat":37.5764972,"lng":126.8909117,"event_at_kst":"2027-01-10T15:20:00+09:00","date_note":"2027-01-10(일) 15:20 방송(SBS 인기가요 편성). 아이유 사전 녹화는 1월 4일, 인원 체크 장소는 SBS 프리즘 타워 앞. 인기가요는 12/13~1/3 결방 후 1/10 재개.","last_official_check_at":"2026-12-31T11:15:00+09:00","source_url":"https://berriz.in/ko/IU/notice/3087/"},{"id":"sch-nctwish-into-the-wish-seoul","lat":37.4980629,"lng":126.8670625,"event_at_kst":"2027-01-14T19:00:00+09:00","date_note":"2027-01-14(목) 19:00 추가 회차, 2027-01-15(금) 18:00, 2027-01-16(토) 17:00 — 총 3회","last_official_check_at":"2026-12-31T11:15:00+09:00","source_url":"https://weverse.io/nctwish/notice/41332"},{"id":"sch-taeyeon-fly-seoul","lat":37.5191503,"lng":127.1273644,"event_at_kst":"2027-01-15T19:00:00+09:00","date_note":"2027-01-15(금) 19:00, 2027-01-16(토) 17:00, 2027-01-17(일) 17:00","last_official_check_at":"2026-12-31T11:15:00+09:00","source_url":"https://weverse.io/taeyeon/notice/41092?hl=ko"},{"id":"sch-d-awards-2027","lat":37.4345875,"lng":126.7335833,"event_at_kst":"2027-01-16T17:30:00+09:00","date_note":"2027-01-16(토). 레드카펫 16:00, 본식 17:30 KST.","last_official_check_at":"2026-12-31T11:15:00+09:00","source_url":"https://d-awards.world/?hl=ko-KR"},{"id":"sch-ateez-zero-to-all-incheon","lat":37.4667363,"lng":126.3906251,"event_at_kst":"2027-01-22T19:00:00+09:00","date_note":"2027-01-22(금) 19:00, 2027-01-23(토) 17:00, 2027-01-24(일) 16:00","last_official_check_at":"2026-12-31T11:15:00+09:00","source_url":"https://ateez.kqent.com/contents/6ae94a808d38027a8d6b8b65"},{"id":"sch-fromis9-fanmeeting-2027","lat":37.5986474,"lng":127.0527525,"event_at_kst":"2027-01-23T18:00:00+09:00","date_note":"2027-01-23(토) 18:00, 2027-01-24(일) 16:00. 24일 공연은 온라인 스트리밍 병행.","last_official_check_at":"2026-12-31T11:15:00+09:00","source_url":"https://www.ticketlink.co.kr/help/notice/66796"},{"id":"sch-ive-encore-seoul","lat":37.5191503,"lng":127.1273644,"event_at_kst":"2027-01-29T19:30:00+09:00","date_note":"2027-01-29(금) 19:30, 2027-01-30(토) 18:00, 2027-01-31(일) 16:00","last_official_check_at":"2026-12-31T11:15:00+09:00","source_url":"https://ticket.melon.com/performance/index.htm?prodId=214368"},{"id":"sch-hanteo-music-awards-2026","lat":37.6689863,"lng":126.745887,"event_at_kst":"2027-01-29","date_note":"2027-01-29(금) 개최. 공식 홈페이지에 시작 시각은 아직 미표기.","last_official_check_at":"2026-12-31T11:15:00+09:00","source_url":"https://awards.hanteo.com/"}];

function pinKey(iso){ if(!iso) return '9999'; return String(iso).length <= 10 ? (iso + 'T23:59:59') : String(iso); }
function pinTimeSort(a, b){ var ka = pinKey(a.at), kb = pinKey(b.at); return ka < kb ? -1 : ka > kb ? 1 : 0; }

function buildPin(r){
  var x = MAP_X[r.id];
  if(!x) return null;
  return {
    id: r.id,
    lat: r.lat,
    lng: r.lng,
    group: x.group,
    groupType: x.groupType,
    eventType: x.eventType,
    mono: x.mono,
    tint: x.tint,
    cityKey: x.cityKey,
    venue: x.venue,
    eventName: x.eventName,
    dateNote: r.date_note || '',
    at: (r.event_at_kst != null && r.event_at_kst !== '') ? r.event_at_kst : null,
    checkedAt: r.last_official_check_at || '',
    source: { name: x.sourceName, url: r.source_url }
  };
}
var MAP_PINS = SCHED_REAL_CORE.map(buildPin).filter(Boolean).sort(pinTimeSort);

/* ---------- map projection: REAL lat/lng → 420×320 SVG viewBox ---------- */
var MAP_PROJ = null;
function mapProj(){
  if(MAP_PROJ) return MAP_PROJ;
  var latMin = 90, latMax = -90, lngMin = 180, lngMax = -180;
  MAP_PINS.forEach(function(p){
    if(p.lat < latMin) latMin = p.lat; if(p.lat > latMax) latMax = p.lat;
    if(p.lng < lngMin) lngMin = p.lng; if(p.lng > lngMax) lngMax = p.lng;
  });
  var padL = 46, padR = 46, padT = 90, padB = 44;
  var kx = Math.cos((latMin + latMax) / 2 * Math.PI / 180);
  var s = Math.min((420 - padL - padR) / ((lngMax - lngMin) * kx), (320 - padT - padB) / (latMax - latMin));
  var x0 = padL + ((420 - padL - padR) - (lngMax - lngMin) * kx * s) / 2;
  var y0 = padT + ((320 - padT - padB) - (latMax - latMin) * s) / 2;
  MAP_PROJ = { latMin: latMin, latMax: latMax, lngMin: lngMin, lngMax: lngMax, kx: kx, s: s, x0: x0, y0: y0,
    px: function(lat, lng){ return [x0 + (lng - lngMin) * kx * s, y0 + (latMax - lat) * s]; } };
  return MAP_PROJ;
}

/* schematic land outlines in [lng, lat] — public geography only (draws the frame; pins use real coordinates) */
var MAP_LAND = [
  [[95,45],[131,45],[130.6,41.2],[129.7,40.1],[129.4,39.4],[129.4,38.4],[129.5,37.6],[129.4,36.8],[129.3,36.0],[129.0,35.4],[128.5,34.9],[127.9,34.6],[127.2,34.35],[126.6,34.35],[126.2,34.65],[126.4,35.3],[126.55,35.9],[126.3,36.4],[126.6,36.9],[126.35,37.3],[126.15,37.7],[125.5,37.9],[125.0,38.05],[124.6,38.5],[124.1,38.95],[123.2,39.55],[122.2,39.3],[121.2,39.0],[121.0,38.8],[121.8,38.55],[122.6,37.85],[122.2,37.35],[121.0,36.9],[120.5,36.0],[120.0,34.5],[121.0,32.5],[121.9,30.8],[121.0,28.0],[119.6,25.6],[117.0,23.5],[114.0,22.4],[110.6,21.2],[108.3,21.5],[106.8,20.8],[105.9,19.7],[105.7,18.7],[106.6,17.5],[107.6,16.5],[108.3,16.0],[108.9,15.0],[109.2,13.8],[109.3,12.5],[108.8,11.2],[107.3,10.4],[106.3,9.6],[105.0,8.7],[105.1,9.5],[105.5,10.8],[105.0,11.5],[105.7,12.4],[106.6,13.6],[107.5,14.6],[107.3,16.0],[106.5,17.1],[105.6,18.2],[104.8,18.9],[104.0,19.4],[103.2,20.0],[102.5,20.7],[101.8,21.2],[101.1,21.7],[100.4,22.3],[99.6,22.8],[98.8,23.6],[98.0,24.2],[95,24.6]],
  [[126.2,33.5],[126.6,33.55],[126.95,33.4],[126.9,33.25],[126.5,33.2],[126.2,33.3]]
];

function mapGridSVG(){
  var pr = mapProj(), out = '';
  for(var la = 22; la <= 38; la += 2){ var y = pr.px(la, pr.lngMin)[1]; out += '<line x1="0" y1="' + y.toFixed(1) + '" x2="420" y2="' + y.toFixed(1) + '"/>'; }
  for(var lo = 106; lo <= 126; lo += 2){ var x = pr.px(pr.latMin, lo)[0]; out += '<line x1="' + x.toFixed(1) + '" y1="0" x2="' + x.toFixed(1) + '" y2="320"/>'; }
  return out;
}
function mapTicksSVG(){
  var pr = mapProj(), out = '';
  for(var la = 22; la <= 38; la += 4){
    var q = pr.px(la, pr.lngMin);
    out += '<text class="map-tick" x="4" y="' + (q[1] + 3).toFixed(1) + '">' + la + '°N</text>';
  }
  for(var lo = 106; lo <= 126; lo += 4){
    var q2 = pr.px(pr.latMin, lo);
    out += '<text class="map-tick" x="' + (q2[0] + 2).toFixed(1) + '" y="316" text-anchor="middle" stroke="var(--map-sea)" stroke-width="2.4" paint-order="stroke">' + lo + '°E</text>';
  }
  return out;
}
function mapLandSVG(){
  var pr = mapProj();
  return MAP_LAND.map(function(poly){
    var pts = poly.map(function(p){ var q = pr.px(p[1], p[0]); return q[0].toFixed(1) + ',' + q[1].toFixed(1); }).join(' ');
    return '<polygon points="' + pts + '"/>';
  }).join('');
}

/* pins anchored at their real projected coordinate; pins that land within 22px of each other
   are spread on two rings around the cluster with leader lines (Seoul metro has 11 of 12). */
function layoutPins(){
  var pr = mapProj();
  MAP_PINS.forEach(function(p){ var q = pr.px(p.lat, p.lng); p._tx = q[0]; p._ty = q[1]; });
  var clusters = [];
  MAP_PINS.forEach(function(p){
    var hit = null;
    for(var i = 0; i < clusters.length; i++){
      var c = clusters[i], dx = p._tx - c.cx, dy = p._ty - c.cy;
      if(Math.sqrt(dx * dx + dy * dy) < 22){ hit = c; break; }
    }
    if(!hit){ hit = { cx: p._tx, cy: p._ty, items: [] }; clusters.push(hit); }
    hit.items.push(p);
  });
  clusters.forEach(function(c){
    var mx = 0, my = 0;
    c.items.forEach(function(p){ mx += p._tx; my += p._ty; });
    c.cx = mx / c.items.length; c.cy = my / c.items.length;
    var n = c.items.length;
    if(n === 1){ var p0 = c.items[0]; p0._x = p0._tx; p0._y = p0._ty; p0._fan = false; return; }
    var outerN = Math.ceil(n / 2), innerN = n - outerN, R1 = 64, R2 = 34;
    c.items.forEach(function(p, i){
      p._fan = true;
      var R, k, total, a0;
      if(i < outerN){ R = R1; k = i; total = outerN; a0 = -Math.PI / 2; }
      else { R = R2; k = i - outerN; total = innerN; a0 = -Math.PI / 2 + Math.PI / innerN; }
      var ang = a0 + k * 2 * Math.PI / total;
      p._x = Math.max(22, Math.min(398, c.cx + R * Math.cos(ang)));
      p._y = Math.max(22, Math.min(298, c.cy + R * Math.sin(ang)));
    });
  });
  MAP_PINS.forEach(function(p){ p.x = p._x; p.y = p._y; });
  return clusters;
}
function clusterCityLabel(c){
  var seen = {}, keys = [];
  c.items.forEach(function(p){ if(!seen[p.cityKey]){ seen[p.cityKey] = 1; keys.push(p.cityKey); } });
  var order = ['citySeoul', 'cityIncheon', 'cityGoyang', 'cityHanoi'];
  keys.sort(function(a, b){ return order.indexOf(a) - order.indexOf(b); });
  return keys.map(function(k){ return T(k); }).join(' · ');
}
function mapLeaderSVG(){
  var out = '';
  MAP_PINS.forEach(function(p){
    if(p._fan){
      out += '<line x1="' + p._x.toFixed(1) + '" y1="' + p._y.toFixed(1) + '" x2="' + p._tx.toFixed(1) + '" y2="' + p._ty.toFixed(1) + '"/>';
    }
  });
  return out;
}
function mapAnchorSVG(clusters){
  var out = '';
  clusters.forEach(function(c){
    out += '<circle class="map-anchor" cx="' + c.cx.toFixed(1) + '" cy="' + c.cy.toFixed(1) + '" r="' + (c.items.length > 1 ? 3.2 : 2.4) + '"/>';
  });
  return out;
}

/* ---------- helpers ---------- */
function artTile(mono, tint, size){
  var deco = '<svg class="art-deco" viewBox="0 0 64 64" aria-hidden="true"><circle cx="54" cy="8" r="24" fill="currentColor" opacity=".14"/><circle cx="10" cy="60" r="26" fill="currentColor" opacity=".10"/><path d="M-4 40 C 16 30 34 48 68 24" fill="none" stroke="currentColor" stroke-width="3" opacity=".14"/></svg>';
  return '<span class="art art-' + (size || 56) + ' tint-' + (tint || 'blue') + '" aria-hidden="true">' + deco + '<span class="art-m">' + esc(mono || 'FK') + '</span></span>';
}
function hostOf(url){
  try{ return new URL(url).hostname.replace(/^www\./, ''); }catch(e){ return ''; }
}
function pinById(id){
  for(var i = 0; i < MAP_PINS.length; i++){ if(MAP_PINS[i].id === id) return MAP_PINS[i]; }
  return null;
}


/* =========================================================================
   v2.2 module 07a — Schedule lifecycle: LIVE / UPCOMING / TBD / PAST + D-Day
   Prefers ./data/schedules_status.json (Track 1 generator: items[] with
   uid "iv:<id>" / "sch:<id>", status, dday, dday_label, event_start_kst).
   When that file is missing/unreachable the client classifies interviews +
   official schedules itself from event_at_kst against the KST clock.
   Sort: LIVE -> UPCOMING (nearest first) -> TBD -> PAST (latest first)
   ========================================================================= */
var SCHED = (function(){
  var FILE = { url: './data/schedules_status.json', loaded: false, generatedAt: null, counts: null, map: {} };
  var RANK = { LIVE: 0, UPCOMING: 1, TBD: 2, PAST: 3 };
  var LIVE_WINDOW_MS = 4 * 3600 * 1000;   /* client fallback: an event stays LIVE for 4h after its start */
  function normStatus(s){
    s = String(s == null ? '' : s).replace(/^\s+|\s+$/g, '').toUpperCase();
    if(s === 'LIVE' || s === 'UPCOMING' || s === 'TBD' || s === 'PAST') return s;
    if(s === 'SCHEDULED') return 'UPCOMING';
    if(s === 'ENDED' || s === 'DONE' || s === 'FINISHED') return 'PAST';
    if(s === 'TBA' || s === 'UNKNOWN') return 'TBD';
    return '';
  }
  function kstDayNum(ms){ var p = shiftParts(ms, 540); return p.y * 10000 + (p.mo + 1) * 100 + p.d; }
  function toMs(iso){
    if(iso == null || iso === '') return null;
    var s = String(iso);
    if(s.length <= 10){ var m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/); if(!m) return null; return kstToMs(+m[1], +m[2], +m[3], 0, 0); }
    var t = Date.parse(s); return isNaN(t) ? null : t;
  }
  function labelOf(status, dday){
    if(status === 'LIVE') return 'LIVE';
    if(status === 'PAST') return 'PAST';
    if(status === 'TBD') return 'TBD';
    if(dday == null) return 'TBD';
    return dday <= 0 ? 'D-Day' : ('D-' + dday);
  }
  function compute(iso, now){
    var ms = toMs(iso);
    if(ms == null) return { status: 'TBD', dday: null, label: 'TBD', ms: null };
    if(ms <= now && (now - ms) < LIVE_WINDOW_MS) return { status: 'LIVE', dday: 0, label: 'LIVE', ms: ms };
    var dd = kstDayNum(ms) - kstDayNum(now);
    if(ms <= now) return { status: 'PAST', dday: dd, label: 'PAST', ms: ms };
    return { status: 'UPCOMING', dday: dd, label: labelOf('UPCOMING', dd), ms: ms };
  }
  function fromFile(id, now){
    var e = FILE.map[id]; if(!e) return null;
    var st = normStatus(e.status); if(!st) return null;
    var comp = compute(e.event_start_kst, now);
    var dd = (typeof e.dday === 'number') ? e.dday : comp.dday;
    var lbl = (typeof e.dday_label === 'string' && /^(LIVE|PAST|TBD|D-?Day|D-\d+|D\+\d+)$/i.test(e.dday_label)) ? e.dday_label : labelOf(st, dd);
    return { status: st, dday: dd, label: lbl, ms: comp.ms, fromFile: true };
  }
  function statusFor(id, iso, now){
    return fromFile(id, now) || compute(iso, now);
  }
  function decorate(list, now){
    now = now || Date.now();
    list.forEach(function(it){ it._st = statusFor(it.id, it.at, now); });
    return list;
  }
  function compare(a, b){
    var sa = (a._st && a._st.status) || 'UPCOMING', sb = (b._st && b._st.status) || 'UPCOMING';
    var ra = RANK[sa] == null ? 9 : RANK[sa], rb = RANK[sb] == null ? 9 : RANK[sb];
    if(ra !== rb) return ra - rb;
    var ma = a._st ? a._st.ms : null, mb = b._st ? b._st.ms : null;
    if(ma == null && mb == null) return 0;
    if(ma == null) return 1;
    if(mb == null) return -1;
    if(sa === 'PAST') return mb - ma;   /* latest past first */
    return ma - mb;                     /* LIVE / UPCOMING: nearest first */
  }
  function sort(list){ list.sort(compare); return list; }
  function normalizeFile(d){
    FILE.map = {};
    if(!d || typeof d !== 'object') return false;
    FILE.generatedAt = d.generated_at || null;
    FILE.counts = d.counts || null;
    function add(e){
      if(!e || typeof e !== 'object') return;
      var id = e.source_id || e.id || e.item_id || e.dataset_id || (e.uid ? String(e.uid).split(':').pop() : '');
      var st = normStatus(e.status || e.state);
      if(!id || !st) return;
      var rec = {
        status: st,
        dday: (typeof e.dday === 'number') ? e.dday : null,
        dday_label: e.dday_label || null,
        event_start_kst: e.event_start_kst || e.event_at_kst || null
      };
      FILE.map[id] = rec;
      if(e.uid) FILE.map[String(e.uid)] = rec;
    }
    function collect(arr){
      if(Object.prototype.toString.call(arr) === '[object Array]') arr.forEach(add);
      else if(arr && typeof arr === 'object'){ for(var k in arr){ if(Object.prototype.hasOwnProperty.call(arr, k)) add(arr[k]); } }
    }
    collect(d.items); collect(d.interviews); collect(d.schedules); collect(d.statuses); collect(d.results);
    for(var k in FILE.map){ if(Object.prototype.hasOwnProperty.call(FILE.map, k)) return true; }
    return false;
  }
  function load(cb){
    if(typeof fetch !== 'function' || location.protocol === 'file:'){ if(cb) cb(false); return; }
    fetch(FILE.url, { cache: 'no-store' })
      .then(function(r){ if(!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function(d){ var ok = normalizeFile(d); FILE.loaded = ok; if(cb) cb(ok); })
      .catch(function(){ FILE.loaded = false; if(cb) cb(false); });
  }
  return { FILE: FILE, RANK: RANK, LIVE_WINDOW_MS: LIVE_WINDOW_MS, compute: compute, statusFor: statusFor, decorate: decorate, sort: sort, load: load, normalizeFile: normalizeFile, labelOf: labelOf, toMs: toMs };
})();

/* =========================================================================
   v2.2 module 09a — My Bias (interest groups stored locally, localStorage)
   ========================================================================= */
var BIAS = (function(){
  var KEY = 'fk_bias_v1', list = [];
  try{
    var raw = JSON.parse(localStorage.getItem(KEY) || '[]');
    if(Object.prototype.toString.call(raw) === '[object Array]'){
      raw.forEach(function(x){ if(x && x.k) list.push({ k: String(x.k), n: String(x.n || x.k) }); });
    }
  }catch(e){ list = []; }
  function save(){ try{ localStorage.setItem(KEY, JSON.stringify(list)); }catch(e){} }
  function hasCJK(s){ return /[\u3131-\uD7A3\u4e00-\u9fff\u3040-\u30ff]/.test(s); }
  function canon(name){
    var s = String(name == null ? '' : name).replace(/^\s+|\s+$/g, '');
    if(!s) return '';
    var pm = s.match(/[\(（]([^\)）]+)[\)）]/);
    var base = s.replace(/\s*[\(（][^\)）]*[\)）]\s*/g, ' ').replace(/^\s+|\s+$/g, '');
    var cand;
    if(!hasCJK(base)) cand = base;
    else if(pm && /[A-Za-z]/.test(pm[1]) && !hasCJK(pm[1])) cand = pm[1];
    else cand = base;
    return cand.toLowerCase().replace(/[^a-z0-9\u3131-\uD7A3\u4e00-\u9fff\u3040-\u30ff]+/g, ' ').replace(/^\s+|\s+$/g, '');
  }
  function idx(k){ for(var i = 0; i < list.length; i++){ if(list[i].k === k) return i; } return -1; }
  function has(k){ return !!k && idx(k) >= 0; }
  function count(){ return list.length; }
  function toggle(k, label){
    if(!k) return false;
    var i = idx(k);
    if(i >= 0){ list.splice(i, 1); save(); return false; }
    list.push({ k: k, n: String(label || k).slice(0, 80) }); save(); return true;
  }
  function clear(){ list = []; save(); }
  return { KEY: KEY, canon: canon, has: has, toggle: toggle, count: count, clear: clear, items: function(){ return list.slice(); }, keys: function(){ return list.map(function(x){ return x.k; }); } };
})();

/* =========================================================================
   v2.2 module 07b — status badges + My Bias buttons + live controls
   ========================================================================= */
function statusBadgeHTML(st){
  if(!st) return '';
  var cls = 'st-' + String(st.status || 'upcoming').toLowerCase();
  var aria = st.status === 'LIVE' ? T('stLiveAria') : st.status === 'PAST' ? T('stPastAria') : st.status === 'TBD' ? T('stTbdAria') : T('stUpcomingAria').replace('{label}', st.label || '');
  return '<span class="badge stbadge ' + cls + '" title="' + esc(aria) + '" aria-label="' + esc(aria) + '">' + esc(st.label || '') + '</span>';
}
function biasBtnHTML(name, label){
  var k = BIAS.canon(name); if(!k) return '';
  var on = BIAS.has(k), disp = label || name;
  var aria = (on ? T('biasRemove') : T('biasAdd')).replace('{name}', disp);
  return '<button type="button" class="bias-btn' + (on ? ' on' : '') + '" data-bias-key="' + esc(k) + '" data-bias-label="' + esc(name) + '" aria-pressed="' + (on ? 'true' : 'false') + '" aria-label="' + esc(aria) + '" title="' + esc(aria) + '">' + IC.heart + '</button>';
}
function sheetBiasHTML(p){
  var gv = p && p.entity && p.entity.group && p.entity.group.v;
  if(!gv) return '';
  return '<div class="sheet-bias">' + biasBtnHTML(gv, gv) + '<span>' + esc(T('myBias')) + ' · ' + esc(gv) + '</span></div>';
}
function renderLiveControls(){
  var el = $('#liveCtl'); if(!el) return;
  el.innerHTML =
    '<button type="button" class="fchip toggle-chip" data-toggle-past aria-pressed="' + (state.hidePast ? 'true' : 'false') + '"><span>' + esc(T('hidePast')) + '</span></button>' +
    '<button type="button" class="fchip fchip-bias" data-bias-only aria-pressed="' + (state.biasOnly ? 'true' : 'false') + '">' + IC.heart + '<span>' + esc(T('myBias')) + '</span> <i>' + BIAS.count() + '</i></button>';
}

/* =========================================================================
   v2.2 module 06a — RSS translation lookup + share helpers
   translations[lang] may be an object {title, summary, provider, status,
   is_original} (Track 1 schema) or a plain string — both are handled.
   ========================================================================= */
function rssTr(it, lang){
  var tr = it && it.translations;
  if(!tr || typeof tr !== 'object') return null;
  var v = tr[lang];
  if(!v) return null;
  if(typeof v === 'string'){ var s = v.replace(/^\s+|\s+$/g, ''); return s ? { title: s, summary: '', is_original: false } : null; }
  if(typeof v === 'object'){
    var t = String(v.title || v.headline || '').replace(/^\s+|\s+$/g, '');
    var sm = String(v.summary || v.description || '').replace(/^\s+|\s+$/g, '');
    if(!t && !sm) return null;
    return { title: t, summary: sm, status: v.status || null, provider: v.provider || null, is_original: !!v.is_original };
  }
  return null;
}
function rssView(it, idx){
  var lang = state.lang;
  var srcLang = String(it.original_lang || it.source_lang || 'ko').toLowerCase();
  var srcKey = srcLang === 'en' ? 'en' : 'ko';
  var original = String(it.original_title || it.raw_title || '');
  var origSum = String(it.raw_summary || '');
  var tr = (lang !== srcKey) ? rssTr(it, lang) : null;
  var translated = !!(tr && tr.title && tr.title !== original && !tr.is_original);
  /* translations[lang].is_original === true → this language IS the original text ("Original" badge) */
  var anyTr = tr || rssTr(it, srcKey);
  var originalEntry = !translated && !!(anyTr && (anyTr.is_original === true || (anyTr.title && anyTr.title === original)));
  var showOrig = !!state.rssOrig[idx];
  var useTr = translated && !showOrig;
  return {
    srcKey: srcKey, translated: translated, originalEntry: originalEntry, showingOrig: !useTr,
    title: useTr ? tr.title : original,
    summary: useTr ? (tr.summary || origSum) : origSum,
    titleLang: useTr ? lang : srcKey,
    sumLang: (useTr && tr.summary) ? lang : srcKey
  };
}
function legacyCopy(text){
  try{
    var ta = document.createElement('textarea');
    ta.value = text; ta.setAttribute('readonly', '');
    ta.style.position = 'fixed'; ta.style.top = '-1000px'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    var ok = false;
    try{ ok = document.execCommand('copy'); }catch(e){ ok = false; }
    document.body.removeChild(ta);
    return ok;
  }catch(e){ return false; }
}
function copyLink(url, idx){
  if(!url) return;
  var done = function(){ toast(T('linkCopied')); FKAN.log('share_click', { kind: 'copy', idx: Number(idx) || 0 }); };
  var fail = function(){ toast(T('linkCopyFail')); };
  try{
    if(navigator.clipboard && navigator.clipboard.writeText){
      navigator.clipboard.writeText(url).then(done).catch(function(){ if(legacyCopy(url)) done(); else fail(); });
      return;
    }
  }catch(e){}
  if(legacyCopy(url)) done(); else fail();
}

/* ---------- render: live RSS feed (./data/live_feed.json fetch-first → embedded snapshot fallback) ---------- */
function renderRss(){
  var el = $('#rssSection'); if(!el) return;
  var lang = state.lang, zone = zoneById(state.tz);
  var meta = LIVE_RSS.meta || {}, items = LIVE_RSS.items || [];
  var titleTxt = T('rssTitle').replace('{date}', meta.run_date_kst || '').replace('{n}', String(items.length));
  var statsTxt = T('rssStats')
    .replace('{feeds}', meta.feeds_ok + '/' + meta.feeds_configured)
    .replace('{parsed}', meta.items_parsed)
    .replace('{matched}', meta.items_keyword_matched)
    .replace('{shown}', meta.items_output)
    .replace('{dedupe}', meta.duplicates_removed_by_title);
  var gp = shiftParts(Date.parse(meta.generated_at || ''), zone.off);
  var snapTxt = T('rssSnap') + ' ' + fmtDateFull(gp, lang) + ' ' + fmtTime(gp, lang) + ' ' + zone.id;

  var html = '<div class="sec-head">' +
      '<span class="rss-badge"><i class="livedot"></i><span>' + esc(T('rssBadge')) + '</span></span>' +
      '<h3 class="sec-title">' + esc(titleTxt) + '</h3>' +
      '<p class="sec-sub">' + esc(statsTxt) + '</p>' +
      '<p class="sec-sub"><bdi>' + esc(snapTxt) + '</bdi></p>' +
    '</div>' +
    '<p class="note">' + esc(T('rssNote')) + '</p>' +
    '<div class="rss-list">';

  items.forEach(function(it, i){
    var ms = Date.parse(it.source_posted_at);
    var lp = shiftParts(ms, zone.off);
    var whenTxt = fmtDateShort(lp, lang) + ' ' + fmtTime(lp, lang) + ' · ' + zone.id;
    var catKey = it.topic_category === 'comeback' ? 'c_comeback' : it.topic_category === 'award' ? 'rssCatAward' : 'rssCatOther';
    var sl = String(it.source_lang || 'ko').toLowerCase();
    var host = hostOf(it.source_url);
    var rumor = it.is_rumor === true;
    var v = rssView(it, i);
    var titleAttr = v.titleLang === 'ko' ? 'ko' : (LANG_ATTR[v.titleLang] || v.titleLang || 'en');
    var sumAttr = v.sumLang === 'ko' ? 'ko' : (LANG_ATTR[v.sumLang] || v.sumLang || 'en');
    var xHref = 'https://twitter.com/intent/tweet?text=' + encodeURIComponent(v.title + ' — FirstK') + '&url=' + encodeURIComponent(it.source_url);
    html += '<article class="rss-item" data-rss-idx="' + i + '" data-translated="' + (v.translated ? '1' : '0') + '">' +
      '<div class="rss-meta">' +
        '<span class="badge rsssrc">' + esc(it.source_name) + '</span>' +
        '<span class="badge rsslang' + (v.originalEntry ? ' origbadge' : '') + '" lang="' + (sl === 'ko' ? 'ko' : 'en') + '">' + esc(v.originalEntry ? (T('originalLabel') + ' · ' + sl.toUpperCase()) : sl.toUpperCase()) + '</span>' +
        (v.translated ? '<span class="badge rsslang trbadge" title="' + esc(T('translatedNote')) + '">' + esc(T('translated')) + ' · ' + esc(LANG_CODE[lang] || String(lang).toUpperCase()) + '</span>' : '') +
        '<span class="badge rsscat">' + esc(T(catKey)) + '</span>' +
        (rumor ? '<span class="badge warn rssunconf">' + IC.alert + '<span>' + esc(T('rssUnconfirmed')) + '</span></span>' : '') +
      '</div>' +
      '<h4 class="rss-title' + (v.translated && !v.showingOrig ? ' is-tr' : '') + '" dir="auto" lang="' + esc(titleAttr) + '">' + esc(v.title) + '</h4>' +
      (v.summary ? '<p class="rss-sum" dir="auto" lang="' + esc(sumAttr) + '">' + esc(v.summary) + '</p>' : '') +
      (v.translated ? '<div class="rss-trrow"><button type="button" class="tr-toggle" data-rss-orig="' + i + '" aria-pressed="' + (v.showingOrig ? 'true' : 'false') + '">' + (v.showingOrig ? esc(T('showTranslation')) : esc(T('showOriginal'))) + '</button></div>' : '') +
      '<div class="rss-foot">' +
        '<bdi class="rss-time">' + esc(whenTxt) + '</bdi>' +
        '<a class="rss-link" href="' + esc(it.source_url) + '" target="_blank" rel="noopener">' + IC.link + '<span>' + esc(T('rssOpen')) + ' · ' + esc(host) + '</span>' + IC.ext + '</a>' +
      '</div>' +
      '<div class="rss-actions">' +
        '<button type="button" class="share-mini" data-copy-url="' + esc(it.source_url) + '" data-copy-idx="' + i + '">' + IC.link + '<span>' + esc(T('shareCopy')) + '</span></button>' +
        '<a class="share-mini share-x" data-x-idx="' + i + '" href="' + esc(xHref) + '" target="_blank" rel="noopener">' + esc(T('shareOnX')) + '</a>' +
      '</div>' +
    '</article>';
  });
  html += '</div>' +
    '<div class="rss-feedrow"><a class="rss-feed-link" href="./feed.xml" type="application/rss+xml">' + IC.rss + '<span>' + esc(T('rssFeedLink')) + '</span></a></div>';
  el.innerHTML = html;
}

/* header line: "RSS updated <date> · N items" (follows the selected time zone) */
function renderRssUpd(){
  var el = $('#rssUpd'); if(!el) return;
  var meta = LIVE_RSS.meta || {};
  var ms = Date.parse(meta.generated_at || '');
  if(isNaN(ms)){ el.innerHTML = ''; return; }
  var zone = zoneById(state.tz), lang = state.lang, lp = shiftParts(ms, zone.off);
  var when = fmtDateFull(lp, lang) + ' ' + fmtTime(lp, lang) + ' ' + zone.id;
  var txt = T('rssUpdated').replace('{date}', when).replace('{n}', String((LIVE_RSS.items || []).length));
  el.innerHTML = '<i class="livedot" aria-hidden="true"></i><bdi>' + esc(txt) + '</bdi>';
}

/* ---------- render: interviews · live (real official data) ---------- */
function localOr(v, lang){ return (v && (v[lang] || v.en)) || ''; }
function ivFmtLabel(it){
  if(it.fmt === 'article') return T('ivFmtArticle');
  if(it.fmt === 'tv') return T('ivFmtTv');
  if(it.fmt === 'radio') return T('ivFmtRadio');
  if(it.fmt === 'video') return T('ivFmtVideo');
  if(it.fmt === 'showcase') return T('ivFmtShowcase');
  return T('ivFmtLive');
}
function ivGroupBadge(t){
  if(t === 'boy') return T('gb_short');
  if(t === 'girl') return T('gg_short');
  if(t === 'solo') return T('gs_short');
  return T('gm_short');
}
function ivTimeMs(iso){
  if(!iso) return null;
  if(String(iso).length <= 10) return kstToMs(+iso.slice(0,4), +iso.slice(5,7), +iso.slice(8,10), 0, 0);
  return Date.parse(iso);
}
function ivWhenHTML(it, zone, lang){
  if(!it.at){
    return '<div class="iv-when one"><div class="iv-wcol"><span class="iv-wk">' + esc(T('ivWhen')) + '</span><span class="iv-wv"><bdi lang="ko" dir="auto">' + esc(it.dateNote || '') + '</bdi></span></div></div>';
  }
  var dateOnly = String(it.at).length <= 10;
  var ms = ivTimeMs(it.at);
  var kp = shiftParts(ms, 540), lp = shiftParts(ms, zone.off);
  var kTxt = fmtDateFull(kp, lang) + (dateOnly ? '' : ' ' + fmtTime(kp, lang));
  var lTxt = fmtDateFull(lp, lang) + (dateOnly ? '' : ' ' + fmtTime(lp, lang));
  if(zone.off === 540){
    return '<div class="iv-when one"><div class="iv-wcol"><span class="iv-wk">KST</span><span class="iv-wv"><bdi>' + esc(kTxt) + '</bdi></span></div></div>';
  }
  return '<div class="iv-when">' +
    '<div class="iv-wcol"><span class="iv-wk">KST</span><span class="iv-wv"><bdi>' + esc(kTxt) + '</bdi></span></div>' +
    '<span class="iv-arrow flip">' + IC.arrow + '</span>' +
    '<div class="iv-wcol"><span class="iv-wk">' + esc(zone.id + ' · ' + T('localCol')) + '</span><span class="iv-wv blue"><bdi>' + esc(lTxt) + '</bdi></span></div>' +
    '</div>';
}
function ivCardHTML(it, now, zone, lang){
  var ms = ivTimeMs(it.at);
  var upcoming = it.status === 'upcoming' && (ms == null || ms > now);
  var platLbl = T('plat_' + it.platform);
  var pts = (it.points && (it.points[lang] || it.points.en)) || [];
  var host = hostOf(it.url);
  var lenLbl = it.mins != null ? T('ivLenMin').replace('{n}', String(it.mins)) : (it.pages != null ? T('ivPages').replace('{n}', String(it.pages)) : '');
  var outletTxt = (typeof it.outlet === 'string') ? it.outlet : localOr(it.outlet, lang);
  var titleTxt = (it.title && (it.title[lang] || it.title.en)) || it.id;
  return '<article class="iv-card" data-iv="' + it.id + '" data-status="' + esc((it._st && it._st.status) || '') + '" data-iv-group="' + it.groupType + '" data-iv-plat="' + it.platform + '">' +
    '<div class="iv-top">' + artTile(it.mono, it.tint, 56) +
      '<div class="iv-head">' +
        '<div class="iv-meta"><span class="plat">' + esc(platLbl) + '</span><span class="gtype">' + esc(ivGroupBadge(it.groupType)) + '</span>' +
          statusBadgeHTML(it._st) + '</div>' +
        '<h3 class="iv-title">' + esc(titleTxt) + '</h3>' +
        '<div class="iv-group"><b>' + esc(localOr(it.group, lang)) + '</b>' + biasBtnHTML(localOr(it.group, 'en'), localOr(it.group, lang)) + '</div>' +
        '<div class="iv-outlet">' + esc(outletTxt) + '</div>' +
      '</div>' +
    '</div>' +
    ivWhenHTML(it, zone, lang) +
    (it.at && it.dateNote ? '<p class="iv-note" lang="ko" dir="auto">' + esc(it.dateNote) + '</p>' : '') +
    '<div class="iv-chips">' + (lenLbl ? '<span class="iv-chip">' + esc(lenLbl) + '</span>' : '') +
      '<span class="iv-chip">' + esc(ivFmtLabel(it)) + '</span><span class="iv-chip">' + esc(platLbl) + '</span></div>' +
    '<div class="iv-key"><div class="iv-key-h">' + esc(T('ivKey')) + '</div><ul class="iv-pts">' +
      pts.map(function(p){ return '<li>' + esc(p) + '</li>'; }).join('') +
    '</ul></div>' +
    '<a class="iv-link" href="' + esc(it.url) + '" target="_blank" rel="noopener">' + IC.link + '<span>' + esc(T('ivOpen')) + ' · ' + esc(host) + '</span>' + IC.ext + '</a>' +
  '</article>';
}
function liveDecorated(){
  var now = Date.now();
  var list = INTERVIEWS.slice();
  SCHED.decorate(list, now);
  SCHED.sort(list);
  return list;
}
function renderLive(){
  var host = $('#liveList'); if(!host) return;
  var lang = state.lang, zone = zoneById(state.tz), now = Date.now();
  renderLiveControls();
  var all = liveDecorated();
  var allPlats = ['iglive','ytlive','weverse','tv','radio','showcase','magazine'];
  var present = allPlats.filter(function(p){ return all.some(function(it){ return it.platform === p; }); });
  var plats = ['all'].concat(present);
  if(plats.indexOf(state.livePlat) < 0) state.livePlat = 'all';
  var byGender = all.filter(function(it){
    if(state.gender !== 'all' && it.groupType !== state.gender) return false;
    if(state.biasOnly && !BIAS.has(BIAS.canon(localOr(it.group, 'en')))) return false;
    return true;
  });
  var byStatus = byGender.filter(function(it){ return !(state.hidePast && it._st && it._st.status === 'PAST'); });
  var counts = { all: byStatus.length };
  present.forEach(function(p){ counts[p] = byStatus.filter(function(it){ return it.platform === p; }).length; });
  var platRow = $('#livePlatRow');
  if(platRow){
    platRow.innerHTML = plats.map(function(p){
      var lbl = p === 'all' ? T('platAll') : T('plat_' + p);
      return '<button type="button" class="fchip" data-liveplat="' + p + '" aria-pressed="' + (state.livePlat === p) + '">' + esc(lbl) + ' <i>' + counts[p] + '</i></button>';
    }).join('');
  }
  var list = byStatus.filter(function(it){ return state.livePlat === 'all' || it.platform === state.livePlat; });
  host.innerHTML = list.length ? list.map(function(it){ return ivCardHTML(it, now, zone, lang); }).join('') : '<p class="empty">' + esc(state.biasOnly ? (BIAS.count() ? T('ivEmpty') : T('biasEmpty')) : T('ivEmpty')) + '</p>';
}

/* ---------- render: official schedule map (real public-venue coordinates) ---------- */
function pinGroupLabel(p){ return localOr(p.group, state.lang); }
function pinEventLabel(p){ return localOr(p.eventName, state.lang) || p.id; }
function mapTimeBlock(iso, zone, lang){
  if(!iso) return '';
  var dateOnly = String(iso).length <= 10;
  var ms = dateOnly ? kstToMs(+iso.slice(0,4), +iso.slice(5,7), +iso.slice(8,10), 0, 0) : Date.parse(iso);
  if(isNaN(ms)) return '';
  var kp = shiftParts(ms, 540), lp = shiftParts(ms, zone.off);
  var kTxt = fmtDateFull(kp, lang) + (dateOnly ? '' : ' ' + fmtTime(kp, lang));
  var lTxt = fmtDateFull(lp, lang) + (dateOnly ? '' : ' ' + fmtTime(lp, lang));
  if(zone.off === 540) return '<span class="pin-st"><b>KST</b><bdi>' + esc(kTxt) + '</bdi></span>';
  return '<span class="pin-st"><b>KST</b><bdi>' + esc(kTxt) + '</bdi></span>' +
         '<span class="pin-st"><b>' + esc(zone.id) + '</b><bdi>' + esc(lTxt) + '</bdi></span>';
}
function pinTypeBadge(t){
  if(t === 'boy') return T('g_boy');
  if(t === 'girl') return T('g_girl');
  if(t === 'solo') return T('g_solo');
  return T('g_mixed');
}
function renderMap(){
  var pinsEl = $('#mapPins'); if(!pinsEl) return;
  var lang = state.lang, zone = zoneById(state.tz);
  SCHED.decorate(MAP_PINS, Date.now());
  SCHED.sort(MAP_PINS);
  var clusters = layoutPins();
  var grid = $('#mapGrid'), land = $('#mapLand'), ticks = $('#mapTicks'), leaders = $('#mapLeaders'), anchors = $('#mapAnchors');
  if(grid) grid.innerHTML = mapGridSVG();
  if(land) land.innerHTML = mapLandSVG();
  if(ticks) ticks.innerHTML = mapTicksSVG();
  if(leaders) leaders.innerHTML = mapLeaderSVG();
  if(anchors) anchors.innerHTML = mapAnchorSVG(clusters);

  var html = '';
  MAP_PINS.forEach(function(pin, i){
    var xp = (pin.x / 420 * 100).toFixed(3), yp = (pin.y / 320 * 100).toFixed(3);
    var sel = state.pinId === pin.id;
    var venue = localOr(pin.venue, lang);
    var pst = pin._st || {};
    html += '<button type="button" class="pin g-' + pin.groupType + (pst.status === 'PAST' ? ' pin-past' : '') + '" data-pin="' + pin.id + '" data-status="' + esc(pst.status || '') + '" aria-pressed="' + (sel ? 'true' : 'false') + '" aria-label="' + esc(pinEventLabel(pin) + ' · ' + venue + (pst.label ? ' · ' + pst.label : '')) + '" style="left:' + xp + '%;top:' + yp + '%"><span class="pin-dot">' + (i + 1) + '</span></button>';
  });
  clusters.forEach(function(c){
    var lbl = clusterCityLabel(c);
    if(!lbl) return;
    if(c.items.length > 1){
      html += '<span class="maplabel city c-right" style="left:' + ((c.cx - 70) / 420 * 100).toFixed(2) + '%;top:' + (c.cy / 320 * 100).toFixed(2) + '%">' + esc(lbl) + '</span>';
    } else {
      var p0 = c.items[0];
      html += '<span class="maplabel city" style="left:' + ((p0._x + 22) / 420 * 100).toFixed(2) + '%;top:' + (p0._y / 320 * 100).toFixed(2) + '%;transform:translate(0,-50%)">' + esc(lbl) + '</span>';
    }
  });
  pinsEl.innerHTML = html;

  var dEl = $('#mapDetail'); if(!dEl) return;
  var pin = pinById(state.pinId);
  if(!pin){
    dEl.innerHTML = '<div class="map-empty">' + esc(T('mapNoPin')) + '</div>';
    return;
  }
  var cms = Date.parse(pin.checkedAt);
  var ckp = shiftParts(cms, 540), clp = shiftParts(cms, zone.off);
  var checkBlock;
  if(zone.off === 540){
    checkBlock = '<div class="pin-check one"><div class="pin-checkcol"><span class="pin-ck">KST</span><span class="pin-cv"><bdi>' + esc(fmtDateFull(ckp, lang) + ' ' + fmtTime(ckp, lang)) + '</bdi></span></div></div>';
  } else {
    checkBlock = '<div class="pin-check">' +
      '<div class="pin-checkcol"><span class="pin-ck">KST</span><span class="pin-cv"><bdi>' + esc(fmtDateFull(ckp, lang) + ' ' + fmtTime(ckp, lang)) + '</bdi></span></div>' +
      '<span class="iv-arrow flip">' + IC.arrow + '</span>' +
      '<div class="pin-checkcol"><span class="pin-ck">' + esc(zone.id + ' · ' + T('localCol')) + '</span><span class="pin-cv blue"><bdi>' + esc(fmtDateFull(clp, lang) + ' ' + fmtTime(clp, lang)) + '</bdi></span></div>' +
      '</div>';
  }
  dEl.innerHTML = '<article class="pin-card" data-pin-card="' + pin.id + '" data-status="' + esc((pin._st && pin._st.status) || '') + '">' +
    '<div class="pin-head">' + artTile(pin.mono, pin.tint, 56) +
      '<div class="pin-headmain">' +
        '<div class="pin-meta"><span class="gtype">' + esc(pinTypeBadge(pin.groupType)) + '</span><span class="badge temp">' + esc(T('et_' + pin.eventType)) + '</span><span class="badge official">' + esc(T('mapOfficialTag')) + '</span>' + statusBadgeHTML(pin._st) + '</div>' +
        '<h3 class="pin-title">' + esc(pinEventLabel(pin)) + '</h3>' +
        '<div class="pin-group">' + esc(pinGroupLabel(pin)) + biasBtnHTML(localOr(pin.group, 'en'), pinGroupLabel(pin)) + '</div>' +
        '<div class="pin-venue"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s7-5.6 7-11a7 7 0 1 0-14 0c0 5.4 7 11 7 11z"/><circle cx="12" cy="10" r="2.4"/></svg><span>' + esc(localOr(pin.venue, lang) + ' · ' + T(pin.cityKey)) + '</span></div>' +
      '</div>' +
    '</div>' +
    '<div class="pin-rows">' +
      '<div class="pin-row"><div class="pin-row-k">' + esc(T('mapChecked')) + '</div>' + checkBlock + '</div>' +
      '<div class="pin-row"><div class="pin-row-k">' + esc(T('mapNext')) + '</div>' +
        (pin.at ? '<div class="pin-sched"><div class="pin-scheditem">' + mapTimeBlock(pin.at, zone, lang) + '</div></div>' : '') +
        (pin.dateNote ? '<div class="pin-sl" lang="ko" dir="auto">' + esc(pin.dateNote) + '</div>' : '') +
      '</div>' +
      '<div class="pin-row"><div class="pin-row-k">' + esc(T('mapSource')) + '</div><div class="pin-srcname"><bdi>' + esc(localOr(pin.source.name, lang)) + '</bdi></div>' +
        '<a class="pin-srclink" href="' + esc(pin.source.url) + '" target="_blank" rel="noopener">' + IC.link + '<span>' + esc(T('mapOpenSource')) + ' · ' + esc(hostOf(pin.source.url)) + '</span>' + IC.ext + '</a></div>' +
    '</div>' +
  '</article>';
}

/* ---------- render: More tab (Alerts + Checklist) ---------- */
function renderMore(){
  var tab = state.moreTab === 'checklist' ? 'checklist' : 'alerts';
  var a = $('#moreAlerts'), c = $('#moreChecklist');
  if(a) a.hidden = tab !== 'alerts';
  if(c) c.hidden = tab !== 'checklist';
  $$('#moreSeg [data-more-tab]').forEach(function(b){
    b.setAttribute('aria-pressed', b.getAttribute('data-more-tab') === tab ? 'true' : 'false');
  });
}

/* ---------- toast ---------- */
var toastTimer = null;
function toast(msg){
  var t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  if(toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(function(){ t.classList.remove('show'); }, 2800);
}

/* ---------- render all / tabs ---------- */
function setTab(tab){
  state.tab = tab;
  try{ sessionStorage.setItem(LS.tab, tab); }catch(e){}
  $$('.panel').forEach(function(p){ p.hidden = (p.id !== 'p-' + tab); });
  $$('.tb').forEach(function(b){ b.setAttribute('aria-selected', b.getAttribute('data-tab') === tab ? 'true' : 'false'); });
  window.scrollTo(0, 0);
}
function renderAll(){
  applyLangAttrs();
  applyI18n();
  document.title = SITE_NAME + ' — ' + T('docTitle');
  renderLangSeg();
  renderTzRow();
  renderGenderSeg();
  renderTicker();
  renderNextUp();
  renderRss();
  renderRssUpd();
  renderFilters();
  renderFeed();
  renderLive();
  renderMap();
  renderQueue();
  renderAlerts();
  renderChecklist();
  renderMore();
  if(state.openId){
    var p = getPost(state.openId);
    if(p) renderSheet(p); else closeSheet();
  }
  setTab(state.tab);
}

/* ---------- ticking clock ---------- */
function tick(){
  var now = Date.now();
  tickKst(now);
  if(state.hero){
    if(!state.hero.past && state.hero.ms <= now){ renderNextUp(); renderFeed(); }
    else if(!state.hero.past){
      var c = cdParts(state.hero.ms, now);
      var dEl = $('#nuDays'), hEl = $('#nuHms');
      if(c && dEl && hEl){ dEl.textContent = 'D-' + c.days; hEl.textContent = pad2(c.h) + ':' + pad2(c.mi) + ':' + pad2(c.s); }
    }
  }
  $$('[data-cd]').forEach(function(e){
    var p = getPost(e.getAttribute('data-cd')); if(!p) return;
    var nt = p.verified ? nextTime(p, now) : null;
    var txt = nt ? cdCompact(nt.ms, now) : T('ended');
    if(e.textContent !== txt) e.textContent = txt;
  });
}

/* ---------- events ---------- */
document.addEventListener('click', function(e){
  var t = e.target;
  if(!t || !t.closest) return;
  var el;
  if((el = t.closest('[data-lang]'))){ state.lang = el.getAttribute('data-lang'); saveLS(LS.lang, state.lang); FKAN.log('lang_switch', { lang: state.lang }); renderAll(); return; }
  if((el = t.closest('[data-tz]'))){ state.tz = el.getAttribute('data-tz'); saveLS(LS.tz, state.tz); renderAll(); return; }
  if((el = t.closest('[data-filter]'))){ state.filter = el.getAttribute('data-filter'); renderFilters(); renderFeed(); return; }
  if((el = t.closest('[data-gender]'))){ state.gender = el.getAttribute('data-gender'); renderGenderSeg(); renderFilters(); renderFeed(); renderLive(); return; }
  if((el = t.closest('[data-open-post]'))){ openSheet(el.getAttribute('data-open-post')); return; }
  if((el = t.closest('[data-liveplat]'))){ state.livePlat = el.getAttribute('data-liveplat'); renderLive(); return; }
  if((el = t.closest('[data-pin]'))){ state.pinId = el.getAttribute('data-pin'); renderMap(); return; }
  if((el = t.closest('[data-more-tab]'))){ state.moreTab = el.getAttribute('data-more-tab'); try{ sessionStorage.setItem(LS.more, state.moreTab); }catch(e2){} renderMore(); return; }
  if((el = t.closest('.tb'))){ var tbTab = el.getAttribute('data-tab'); setTab(tbTab); FKAN.log('tab_switch', { tab: tbTab }); return; }
  if(el = t.closest('#overlay')){ closeSheet(); return; }
  if(el = t.closest('#sheetClose')){ closeSheet(); return; }
  /* v2.2 — hide past, My Bias, RSS translation toggle, share, analytics */
  if((el = t.closest('[data-toggle-past]'))){ state.hidePast = !state.hidePast; saveLS(LS.hidePast, state.hidePast ? '1' : '0'); renderLive(); return; }
  if((el = t.closest('[data-bias-only]'))){ state.biasOnly = !state.biasOnly; FKAN.log('bias_filter', { on: state.biasOnly ? 1 : 0, n: BIAS.count() }); renderFilters(); renderFeed(); renderLive(); return; }
  if((el = t.closest('[data-bias-key]'))){
    var bk = el.getAttribute('data-bias-key'), bl = el.getAttribute('data-bias-label') || bk;
    BIAS.toggle(bk, bl);
    FKAN.log('bias_filter', { on: state.biasOnly ? 1 : 0, n: BIAS.count(), toggle: 1 });
    renderFilters(); renderFeed(); renderLive(); renderMap();
    if(state.openId){ var op = getPost(state.openId); if(op) renderSheet(op); }
    return;
  }
  if((el = t.closest('[data-rss-orig]'))){ var ri = +el.getAttribute('data-rss-orig'); state.rssOrig[ri] = !state.rssOrig[ri]; renderRss(); return; }
  if((el = t.closest('[data-copy-url]'))){ copyLink(el.getAttribute('data-copy-url'), el.getAttribute('data-copy-idx')); return; }
  if((el = t.closest('.share-x'))){ FKAN.log('share_click', { kind: 'x', idx: Number(el.getAttribute('data-x-idx')) || 0 }); return; }
  /* queue */
  if((el = t.closest('[data-preset]'))){
    var pid = el.getAttribute('data-preset');
    for(var i=0;i<PRESETS.length;i++){ if(PRESETS[i].id === pid){ $('#qText').value = PRESETS[i].text; } }
    Q.draftLang = state.lang; Q.startedAt = Date.now();
    analyzeQueue(); return;
  }
  if(el = t.closest('#qClear')){ $('#qText').value = ''; analyzeQueue(); return; }
  if((el = t.closest('[data-qcat]'))){ Q.cat = el.getAttribute('data-qcat'); renderQueueAnalysis(); return; }
  if((el = t.closest('[data-qcheck]'))){
    var key = el.getAttribute('data-qcheck'); Q.checks[key] = !Q.checks[key]; renderQueueAnalysis(); return;
  }
  if((el = t.closest('[data-dlang]'))){ Q.draftLang = el.getAttribute('data-dlang'); renderQueueAnalysis(); return; }
  if((el = t.closest('[data-del-time]'))){
    var di = +el.getAttribute('data-del-time'); Q.times.splice(di, 1); Q.checks.time = false; renderQueueAnalysis(); return;
  }
  if(el = t.closest('#mAdd')){
    var mv = $('#mTime') ? $('#mTime').value : '';
    if(mv){
      var mm = mv.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
      if(mm){ var ms = kstToMs(+mm[1], +mm[2], +mm[3], +mm[4], +mm[5]); Q.times.push({ ms:ms, kind:'time' }); Q.times.sort(function(a,b){ return a.ms - b.ms; }); Q.checks.time = false; renderQueueAnalysis(); }
    }
    return;
  }
  if(el = t.closest('#qPublish')){ publishTemp(); return; }
  /* alerts */
  if((el = t.closest('[data-alang]'))){ state.alertLang = el.getAttribute('data-alang'); saveLS(LS.alertLang, state.alertLang); renderAlerts(); return; }
  if((el = t.closest('[data-agroup]'))){ state.alertGroup = el.getAttribute('data-agroup'); saveLS(LS.group, state.alertGroup); renderAlerts(); return; }
  if((el = t.closest('[data-acat]'))){ var cid = el.getAttribute('data-acat'); state.alertCats[cid] = !state.alertCats[cid]; saveLS(LS.catP + cid, state.alertCats[cid] ? '1' : '0'); renderAlerts(); return; }
  if((el = t.closest('[data-ach]'))){ var ch = el.getAttribute('data-ach'); state.alertCh[ch] = !state.alertCh[ch]; saveLS(LS.chP + ch, state.alertCh[ch] ? '1' : '0'); renderAlerts(); return; }
  if(el = t.closest('#testSend')){ toast(T('testToast')); return; }
  /* checklist */
  if((el = t.closest('[data-chk]'))){ var id = el.getAttribute('data-chk'); state.chk[id] = !state.chk[id]; saveLS(LS.chkP + id, state.chk[id] ? '1' : '0'); renderChecklist(); return; }
  if((el = t.closest('[data-cf]'))){ state.chkFilter = el.getAttribute('data-cf'); renderChecklist(); return; }
  /* sheet report + temp delete */
  if(el = t.closest('#shareBtn')){ var sp = getPost(state.openId); if(sp) buildShare(sp); return; }
  if(el = t.closest('#reportToggle')){
    sheetUI.formOpen = !sheetUI.formOpen;
    var f = $('#reportForm');
    if(f) f.hidden = !sheetUI.formOpen;
    el.setAttribute('aria-expanded', sheetUI.formOpen ? 'true' : 'false');
    if(sheetUI.formOpen){ var mo = $('#repMemo'); if(mo && mo.focus) mo.focus(); }
    return;
  }
  if((el = t.closest('[data-rtype]'))){
    sheetUI.type = el.getAttribute('data-rtype');
    $$('#reportForm [data-rtype]').forEach(function(b){ b.setAttribute('aria-pressed', b.getAttribute('data-rtype') === sheetUI.type ? 'true' : 'false'); });
    var sb = $('#repSubmit'); if(sb) sb.disabled = !sheetUI.type;
    return;
  }
  if(el = t.closest('#delTemp')){
    var p = getPost(state.openId);
    if(p && p.temp){
      try{ localStorage.removeItem(p._key || (LS.tmpP + p.id)); }catch(e2){}
      state.temps = state.temps.filter(function(x){ return x.id !== p.id; });
      closeSheet();
      renderAll();
      toast(T('deletedToast'));
    }
    return;
  }
});

document.addEventListener('input', function(e){
  if(e.target && e.target.id === 'repMemo'){ sheetUI.memo = e.target.value; }
});

document.addEventListener('submit', function(e){
  if(e.target && e.target.id === 'reportForm'){
    e.preventDefault();
    var p = getPost(state.openId);
    if(!p || !sheetUI.type) return;
    var memo = ($('#repMemo') && $('#repMemo').value) || '';
    var ts = Date.now();
    var rec = { postId:p.id, serial:p.serial, type:sheetUI.type, memo:memo, at:ts, lang:state.lang, loc:state.lang };
    saveLS(LS.repP + p.id + '_' + ts, JSON.stringify(rec));
    sheetUI = { formOpen:false, type:null, memo:'' };
    renderSheet(p);
    renderChecklist();
    toast(T('repToast'));
  }
});

window.addEventListener('keydown', function(e){
  if(e.key === 'Escape' && state.openId){ closeSheet(); }
});

/* queue textarea */
$('#qText').addEventListener('input', function(){
  if(Q._deb) clearTimeout(Q._deb);
  Q._deb = setTimeout(analyzeQueue, 120);
});

window.addEventListener('resize', function(){ /* layout is CSS-driven */ });

/* ---------- boot (runs after assets/i18n.json has loaded) ---------- */
function bootApp(){
  $('#logo').innerHTML = esc(SITE_NAME.slice(0, -1)) + '<span class="logo-k">' + esc(SITE_NAME.slice(-1)) + '</span>';
  renderAll();
  setInterval(tick, 1000);
  FKAN.log('page_view', { lang: state.lang, tab: state.tab, tz: state.tz });
  liveData();
  window.FIRSTK_READY = true;
  try{ document.documentElement.setAttribute('data-fk-ready', '1'); window.dispatchEvent(new CustomEvent('firstk:ready')); }catch(e){}
}
FKAN.hook();
FKAN.initRemote();
loadI18n(function(ok){
  if(!ok){
    var bm = document.getElementById('bootMsg');
    if(bm){ bm.hidden = false; bm.textContent = 'FirstK could not load the translation dictionary (assets/i18n.json). Please refresh.'; }
    return;
  }
  bootApp();
});

/* ---------- live data layer: fetch ./data/*.json first, quietly keep the embedded copies on any failure ---------- */
function liveData(){
  if(typeof fetch !== 'function' || location.protocol === 'file:') return;   // file:// preview / mini-app → embedded data stays
  var opts = { cache: 'no-store' };

  /* 1) RSS live feed → project to LIVE_RSS {meta, items} (contract: collector/LIVE_FEED_CONTRACT.md) */
  fetch('./data/live_feed.json', opts)
    .then(function(r){ if(!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
    .then(function(d){
      var st = d.stats || {};
      var items = (d.items || []).filter(function(it){ return it && it.source_url && it.source_posted_at; });
      if(!items.length) throw new Error('empty feed');
      LIVE_RSS = {
        meta: {
          run_date_kst: d.run_date_kst, generated_at: d.generated_at,
          feeds_configured: st.feeds_configured, feeds_ok: st.feeds_ok,
          items_parsed: st.items_parsed, items_keyword_matched: st.items_keyword_matched,
          items_output: st.items_output, duplicates_removed_by_title: st.duplicates_removed_by_title
        },
        items: items.map(function(it){
          return {
            source_name: it.source_name, source_lang: it.source_lang, source_url: it.source_url,
            source_posted_at: it.source_posted_at, raw_title: it.raw_title, raw_summary: it.raw_summary || '',
            category: it.category, topic_category: it.topic_category, is_rumor: !!it.is_rumor,
            original_title: it.original_title || it.raw_title, original_lang: it.original_lang || it.source_lang,
            translation_status: it.translation_status || null,
            translations: (it.translations && typeof it.translations === 'object') ? it.translations : null
          };
        })
      };
      renderRss();
      renderRssUpd();
    })
    .catch(function(){ /* offline / 404 / bad JSON → embedded snapshot stays */ });

  /* 2) real official interviews & live (11) — facts refreshed, 7-language fields kept by id */
  fetch('./data/interviews_live_real.json', opts)
    .then(function(r){ if(!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
    .then(function(d){
      var list = (d.items || []).map(buildIv).filter(Boolean);
      if(!list.length) throw new Error('empty interviews');
      INTERVIEWS = list;
      renderLive();
    })
    .catch(function(){});

  /* 3) real official schedules (12) — real public-venue coordinates */
  fetch('./data/official_schedules_real.json', opts)
    .then(function(r){ if(!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
    .then(function(d){
      var list = (d.items || []).map(buildPin).filter(Boolean).sort(pinTimeSort);
      if(!list.length) throw new Error('empty schedules');
      MAP_PINS = list;
      MAP_PROJ = null;
      renderMap();
    })
    .catch(function(){});

  /* 4) v2.2 schedule lifecycle snapshot (LIVE/UPCOMING/TBD/PAST + D-Day) — preferred when present; the client computes it otherwise */
  SCHED.load(function(ok){
    if(!ok) return;
    renderLive();
    renderMap();
  });
}

/* ---------- Service Worker (relative paths → works at / and /firstk/) ---------- */
if('serviceWorker' in navigator){
  window.addEventListener('load', function(){
    navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(function(){});
  });
}
