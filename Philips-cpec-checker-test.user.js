// ==UserScript==
// @name         Philips-TV: сверка характеристик (Samsung / LG / TCL / Philips)
// @namespace    philips-tv.spec-checker
// @version      3.4.7
// @description  v3.4.1: диагностические фрагменты Next.js Flight логируются независимо от числа найденных полей; v3.4.0: добавлен разбор HTML/текста, сериализованного в Next.js Flight, и диагностические фрагменты; v3.3.5: исправлена проверка разрешённых региональных доменов, добавлены карточки Philips acc.philips.ua/ie и расширен разбор таблиц характеристик; v3.3.4: добавлены региональные официальные домены Philips и точные URL 75MLED810/12; v3.3.3: добавлено распознавание телевизоров Philips серии PQS (например, 75PQS9001 и 65PQS9001); сохранена защита от редиректа на каталог вместо карточки.
// @author       internal
// @match        https://philips-tv.ru/*
// @match        https://www.philips-tv.ru/*
// @connect      www.samsung.com
// @connect      samsung.com
// @connect      www.lg.com
// @connect      lg.com
// @connect      www.tcl.com
// @connect      tcl.com
// @connect      www.philips.co.uk
// @connect      philips.co.uk
// @connect      www.philips.com
// @connect      philips.com
// @connect      www.philips.bg
// @connect      philips.bg
// @connect      acc.philips.ua
// @connect      philips.ua
// @connect      www.philips.ua
// @connect      acc.philips.ie
// @connect      philips.ie
// @connect      r.jina.ai
// @connect      api.allorigins.win
// @connect      api.codetabs.com
// @connect      corsproxy.io
// @connect      html.duckduckgo.com
// @connect      lite.duckduckgo.com
// @connect      www.bing.com
// @grant        GM_xmlhttpRequest
// @grant        GM_addStyle
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_deleteValue
// @grant        GM_listValues
// @grant        GM_registerMenuCommand
// @grant        GM_setClipboard
// @run-at       document-idle
// ==/UserScript==
(function () {
'use strict';
const VER = '3.4.7';
const FETCH_MS = 22000, OVERALL_MS = 200000, CACHE_TTL = 12 * 3600 * 1000;
const READER = u => 'https://r.jina.ai/' + u;
const RELAYS = [
u => 'https://api.allorigins.win/raw?url=' + encodeURIComponent(u),
u => 'https://corsproxy.io/?' + encodeURIComponent(u),
u => 'https://api.codetabs.com/v1/proxy?quest=' + encodeURIComponent(u)
];
let useReader = GM_getValue('pt_reader', true);
let showTr = GM_getValue('pt_tr', true);
const LOG = [];
const log = m => { LOG.push('[' + new Date().toLocaleTimeString() + '] ' + String(m)); if (LOG.length > 300) LOG.shift(); };
function diagHtml(html) {
const t=String(html||'');
const mt=t.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
const title=mt ? mt[1].replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim().slice(0,160) : '';
const counts={};
['specification-section-item','specification-section-','technical-spec','specification','<table','<tr','<dt','application/ld+json','__next_f','TURBOPACK','Panel resolution','Native refresh rate','Technical Specifications'].forEach(k=>{counts[k]=t.split(k).length-1;});
const hints=t.split(/\r?\n/).filter(x=>/specification|technicalSpec|TPV_TVP|75MLED810|resolution|refresh rate/i.test(x)).slice(0,10).map(x=>x.replace(/\s+/g,' ').slice(0,200));
return {bytes:t.length,title,counts,hints};
}
function diagnosticReport(){return ['PHILIPS TV CHECKER DIAGNOSTICS','Page: '+location.href,'Time: '+new Date().toISOString(),'Version: '+VER,'Reader: '+useReader,'','LOG:',...LOG].join('\n');}

/* ==================== УТИЛИТЫ ==================== */
const clean = s => String(s == null ? '' : s).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
const norm = s => clean(s).toLowerCase().replace(/ё/g, 'е').replace(/[™®«»"']/g, '').replace(/х/g, 'x').trim();
const nums = s => { const m = String(s == null ? '' : s).replace(/,/g, '.').match(/\d+(?:\.\d+)?/g); return m ? m.map(Number) : []; };
const num1 = s => { const a = nums(s); return a.length ? a[0] : null; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const YES = /^(да|есть|yes|в комплекте|включено|встроен|встроена|поддерживается|\+|●|true)(\s|,|\.|$)/i;
const NO = /^(нет|no|отсутствует|не поддерживается|—|-|false|n\/a)(\s|,|\.|$)/i;
const isYes = s => YES.test(clean(s));
const isNo = s => NO.test(clean(s));
function textOf(el) {
if (!el) return '';
const c = el.cloneNode(true);
c.querySelectorAll('script,style,svg,img,sup,.pt-inline,.pt-marks').forEach(n => n.remove());
c.querySelectorAll('br').forEach(b => b.replaceWith(' '));
return clean(c.textContent);
}
function brText(el) {
if (!el) return '';
const segs = []; let cur = [];
el.childNodes.forEach(n => { if (n.nodeName === 'BR') { segs.push(cur.join('')); cur = []; } else cur.push(n.textContent); });
segs.push(cur.join(''));
return segs.map(clean).filter(Boolean).join('; ');
}
function stemRu(w) { return w.replace(/(ами|ями|ого|его|ому|ему|ыми|ими|ой|ей|ая|яя|ое|ее|ые|ие|ый|ий|ов|ев|ом|ем|ам|ям|ах|ях|у|ю|а|я|ы|и|е|о|ь|й)$/, ''); }
function tokens(s) { return norm(s).split(/[^а-яеa-z0-9]+/).filter(t => t.length > 2).map(stemRu); }
function itemSimilar(a, b) {
const na = norm(a), nb = norm(b);
if (!na || !nb) return false;
if (na === nb || na.includes(nb) || nb.includes(na)) return true;
const A = tokens(a), B = tokens(b);
if (!A.length || !B.length) return false;
const hit = A.filter(t => B.some(u => u === t || u.startsWith(t) || t.startsWith(u))).length;
return hit >= Math.min(A.length, B.length);
}
function copyText(s) { try { GM_setClipboard(String(s == null ? '' : s), 'text'); } catch (e) { navigator.clipboard && navigator.clipboard.writeText(String(s == null ? '' : s)); } }

/* ==================== ТЕХ-ТЕРМИНЫ ==================== */
const TERM_ALIASES = [
[/motion xcelerator|плавное движени|motion pro|oled motion|auto motion plus|motion booster|улучшение плавности|motion enhancer|идеальное естественное движение|MEMC|FRC/i, 'motion'],
[/\bearc\b|\barc\b|канал возврата|return ch|audio return/i, 'arc'],
[/\ballm\b|низкой задержки|auto low latency|автовключение игрового/i, 'allm'],
[/\bvrr\b|переменн\w* частот|variable refresh/i, 'vrr'],
[/\bqms\b|quick media/i, 'qms'],
[/\bqft\b|быстрая транспортировка/i, 'qft'],
[/freesync/i, 'freesync'],
[/g-?sync/i, 'gsync'],
[/\bhdcp\b/i, 'hdcp'],
[/4k|3840|2160|ultra ?hd|\buhd\b/i, '4k'],
[/8k|7680|4320/i, '8k'],
[/full ?hd|1920 ?x ?1080|\bfhd\b/i, 'fhd'],
[/dolby vision/i, 'dolbyvision'],
[/dolby atmos/i, 'atmos'],
[/dolby digital/i, 'dolbydigital'],
[/hdr10\+|hdr 10\+/i, 'hdr10plus'],
[/\bhdr10\b/i, 'hdr10'],
[/\bhlg\b/i, 'hlg'],
[/\bairplay\b/i, 'airplay'],
[/google cast|chromecast/i, 'cast'],
[/miracast|screen mirroring|дублирование экрана|mobile to tv|со смартфона на тв|screen share/i, 'mirror'],
[/sound mirroring|трансляция звука|вывод тв звука/i, 'soundmirror'],
[/tap view|просмотр в одно касание/i, 'tapview'],
[/wireless tv on|беспроводное включение/i, 'wifion'],
[/wi-?fi direct/i, 'wifidirect'],
[/bluetooth low energy|\bble\b/i, 'ble'],
[/\bots\b|следующий за объектом|object tracking/i, 'ots'],
[/q-?symphony|wow orchestra|sound sync/i, 'symphony'],
[/multi ?view|мультивью/i, 'multiview'],
[/\bpvr\b|записи программ|timeshift/i, 'pvr'],
[/\bepg\b|телегид|programme guide/i, 'epg'],
[/телетекст|teletext|ttxt/i, 'teletext'],
[/\bhevc\b|h\.?265/i, 'hevc'],
[/\bav1\b/i, 'av1'],
[/\bvp9\b/i, 'vp9'],
[/\bmkv\b/i, 'mkv'],
[/\bavi\b/i, 'avi'],
[/\bmp3\b/i, 'mp3'],
[/\bflac\b/i, 'flac'],
[/\bwav\b/i, 'wav'],
[/\baac\b/i, 'aac'],
[/\bsrt\b/i, 'srt'],
[/\bssa\b/i, 'ssa'],
[/\bass\b/i, 'ass'],
[/\bsub\b/i, 'sub'],
[/\bsmi\b/i, 'smi'],
[/\btxt\b/i, 'txt'],
[/\bjpeg\b|\bjpg\b/i, 'jpeg'],
[/\bpng\b/i, 'png'],
[/\bbmp\b/i, 'bmp'],
[/\bgif\b/i, 'gif'],
[/\bheif\b/i, 'heif'],
[/game ?bar|игровая панель|game dashboard|game optimizer|оптимизатор игр/i, 'gamebar'],
[/hgig/i, 'hgig'],
[/minecraft/i, 'minecraft'],
[/-supreme uhd dimming|микро затемнение|микрозатемнение|micro dimming|uhd dimming|local dimming|pixel dimming|precision dimming|премиальное микрозатемнение/i, 'dimming'],
[/real depth enhancer|усилитель контрастности|усилитель глубины|micro контраст/i, 'depth'],
[/color booster|усилитель цвета|quantum dot|квантов\w* точ|100% цветовой|color expert/i, 'color'],
[/upscal|масштабировани/i, 'upscale'],
[/filmmaker|режиссер/i, 'filmmaker'],
[/eyecomfort|eye comfort/i, 'eye'],
[/calman|калибров|calibrat/i, 'calib'],
[/tizen/i, 'tizen'],
[/webos/i, 'webos'],
[/google tv|android tv/i, 'googletv'],
[/titan os|титан ос/i, 'titan'],
[/\bdvb-t2\b|\bt2\b/i, 'dvbt2'],
[/\bdvb-c\b/i, 'dvbc'],
[/\bdvb-s2?\b/i, 'dvbs'],
[/ci\+|ci плюс|common interface/i, 'ciplus'],
[/\bhbbtv\b/i, 'hbbtv'],
[/magic remote/i, 'magic'],
[/smartthings|matter hub|умный дом|smart home/i, 'smartthings'],
[/zigbee|thread/i, 'zigbee'],
[/slimfit cam/i, 'slimfit'],
[/one connect|zero connect/i, 'oneconnect'],
[/без зазора|no gap|slim fit wall/i, 'nogap'],
[/full motion slim/i, 'fms'],
[/y20 studio|опциональных подставок/i, 'studio'],
[/датчик освещенности|ambient light|light sensor|eco sensor/i, 'lightsensor'],
[/автовыключение|auto power off/i, 'autooff'],
[/экономичн\w* режим|eco mode|энергосбереж|автоэкономии/i, 'eco'],
[/генеративные обои/i, 'genwall'],
[/music wall/i, 'musicwall'],
[/360 video/i, '360video'],
[/караоке|karaoke/i, 'karaoke'],
[/режим футбол|soccer|football mode/i, 'soccer'],
[/магазин искусства|art store/i, 'artstore'],
[/режим «картина»|art mode/i, 'artmode'],
[/датчик движения|motion sensor/i, 'motionsensor'],
[/матовый|glare free|безбликовый|anti.?reflect/i, 'glarefree'],
[/\bipv6\b/i, 'ipv6'],
[/connect ?share/i, 'connectshare'],
[/rs-?232/i, 'rs232'],
[/клавиатур|keyboard|мышь|mouse|контроллер/i, 'hid'],
[/голосовой гид|voice guide/i, 'voiceguide'],
[/субтитр|closed caption|subtitle/i, 'subs'],
[/высокий контраст|high contrast/i, 'hicontrast'],
[/инверсия цвет|color inversion/i, 'invert'],
[/оттенки серого|grayscale/i, 'gray'],
[/адаптивная громкость|adaptive sound|avl/i, 'adaptive'],
[/усилен\w* голоса|active voice|clear voice|\bava\b|усиление вокала|диалоги/i, 'voice'],
[/360 аудио|360 audio/i, '360audio'],
[/multiroom/i, 'multiroom'],
[/ночной режим|night mode/i, 'night'],
[/\bdts\b/i, 'dts'],
[/голосовой помощник|voice assistant|alexa|bixby|google ассистент/i, 'assistant'],
[/hands-?free|громкой связи/i, 'handsfree'],
[/ai picture pro/i, 'aipicture'],
[/динамическое отображение тонов|tone mapping/i, 'tonemap'],
[/жанр контента|genre/i, 'genre'],
[/ai object remastering|восстановление объекта/i, 'remaster'],
[/hdr ремастеринг|hdr remaster/i, 'hdrremaster'],
[/lg shield/i, 'shield'],
[/ai чатбот|chatbot/i, 'chatbot'],
[/apple home/i, 'applehome'],
[/usb-камер/i, 'usbcam'],
[/always ready|мультимедиа.*галерея/i, 'alwaysready'],
[/ai voice id|распознавание голоса/i, 'voiceid'],
[/игровой портал|gaming portal/i, 'gameportal'],
[/game master/i, 'gamemaster']
];
function tagsOf(s) { const t = norm(s), out = new Set(); TERM_ALIASES.forEach(([re, tag]) => { if (re.test(t)) out.add(tag); }); return out; }
function tagMatch(a, b) { const A = tagsOf(a); if (!A.size) return false; const B = tagsOf(b); for (const t of A) if (B.has(t)) return true; return false; }

/* ==================== ПЕРЕВОД ==================== */
const TR = [['yes','да'],['no','нет'],['diagonal screen size (inch)','диагональ экрана'],['display resolution','разрешение экрана'],['panel resolution','разрешение панели'],['panel technology','тип панели'],['picture enhancement','улучшение изображения'],['picture engine','процессор изображения'],['processor','процессор'],['hdr support','поддержка HDR'],['brightness','яркость'],['contrast ratio','контрастность'],['viewing angle','угол обзора'],['refresh rate','частота обновления'],['ambient light sensor','датчик освещенности'],['filmmaker mode','режиссёрский режим'],['output power (rms)','выходная мощность'],['speaker configuration','конфигурация динамиков'],['operating system','операционная система'],['web browser','веб-браузер'],['voice assistant','голосовой помощник'],['number of hdmi connections','количество HDMI'],['number of usb ports','количество USB'],['digital tv reception','цифровой ТВ-приём'],['common interface','разъём CI'],['electronic programme guide','электронный телегид'],['power consumption','потребляемая мощность'],['standby power consumption','энергопотребление в режиме ожидания'],['energy efficiency class','класс энергоэффективности'],['dimensions','габариты'],['weight','вес'],['vesa wall mount compatible','крепление VESA'],['included accessories','комплектация'],['remote control','пульт ДУ'],['power cable','сетевой кабель'],['warranty','гарантия'],['colour','цвет'],['color','цвет'],['bezel','рамка'],['black','чёрный'],['white','белый'],['silver','серебристый'],['graphite','графит'],['titanium','титан'],['inch','дюйм'],['inches','дюймы'],['cm','см'],['mm','мм'],['kg','кг'],['watt','Вт'],['hz','Гц']];
const TRS = TR.slice().sort((a, b) => b[0].length - a[0].length);
const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function trText(s) {
const t = clean(s); if (!t) return '';
let out = t;
for (const [f, to] of TRS) { if (f.length < 2) continue; out = out.replace(new RegExp(/^[a-z0-9 ()+\/-]+$/.test(f) ? '\\b' + escRe(f) + '\\b' : escRe(f), 'gi'), to); }
return out.toLowerCase() === t.toLowerCase() ? '' : out.trim();
}

/* ==================== НАШ ФРОНТ ==================== */
const SKIP = /^(ean13|глав склад|новинка|sale|ym|seo|маржа|аксессуары|к этой модели|похожие модели|фотографии|видео|документация|описание|иконки|лейблы|бренд|модель|_unid|стоимость доставки|склад|я\.маркет|поисковой индекс|артикул|видеообложка|мрц|оценка|полный обзор|популярные|основные преимущества|символьный код|сортировка|активность|линейка|интерьерная серия|гарантия|страна производства|год модели)/i;
function parseOurs(doc) {
const specs = {}, grouped = {};
const add = (n, v, g) => {
n = clean(n).replace(/:$/, ''); v = clean(v);
if (!n || !v) return;
if (!(n in specs)) specs[n] = v;
if (g) { (grouped[g] = grouped[g] || {}); if (!(n in grouped[g])) grouped[g][n] = v; }
};
doc.querySelectorAll('.props-list__item').forEach(li => {
const ps = li.querySelectorAll('.props-list__item-value');
if (ps.length < 2) return;
const acc = li.closest('.accordeons__item, .accordeon');
const g = acc ? clean(textOf(acc.querySelector('.accordeon__title'))) : 'Прочее';
add(textOf(ps[0]), brText(ps[1]) || textOf(ps[1]), g || 'Прочее');
});
doc.querySelectorAll('.characteristics__row, .spec-row').forEach(row => {
const n = row.querySelector('.characteristics__name, .spec-name, .name');
const v = row.querySelector('.characteristics__property, .spec-value, .value');
if (!n || !v) return;
const lis = v.querySelectorAll('li');
add(textOf(n), lis.length ? [...lis].map(li => clean(textOf(li))).join('; ') : textOf(v));
});
return { title: clean(textOf(doc.querySelector('h1'))) || clean(doc.title), specs, grouped };
}
function detectBrand(specs, title, url) {
const bf = Object.keys(specs).find(k => /^бренд$|^производитель$|^марка$/i.test(k));
const explicit = bf ? norm(specs[bf]) : '';
const source = [String(url || ''), String(title || '')].join(' ').toLowerCase();
const identify = value => {
if (/^(samsung|самсунг)$/.test(value)) return 'samsung';
if (/^(lg|эльджи|элджи)$/.test(value)) return 'lg';
if (/^tcl$/.test(value)) return 'tcl';
if (/^(philips|филипс)$/.test(value)) return 'philips';
return null;
};
if (explicit) {
const b = identify(explicit);
if (b) return b;
}
const fromUrl = identify((String(url || '').match(/(?:^|[/.])([a-z]+)(?:[/.]|$)/i) || [])[1]?.toLowerCase() || '');
if (fromUrl) return fromUrl;
const modelSignals = [
['samsung', MODEL_RE.samsung], ['lg', MODEL_RE.lg], ['tcl', MODEL_RE.tcl], ['philips', MODEL_RE.philips]
].filter(([, re]) => re.test(source));
if (modelSignals.length === 1) return modelSignals[0][0];
const matches = [
['samsung', /samsung|самсунг/i], ['lg', /(?:^|[^a-z])lg(?:[^a-z]|$)|элджи/i],
['tcl', /(?:^|[^a-z])tcl(?:[^a-z]|$)/i], ['philips', /philips|филипс/i]
].filter(([, re]) => re.test(String(title || '')));
return matches.length === 1 ? matches[0][0] : null;
}
const MODEL_RE = {
samsung: /\b((?:QE|UE|GU|TQ|GQ|UA|LS|QN)\d{2}[A-Z0-9]{4,14})\b/i,
lg: /\b((?:OLED\d{2}|QNED\d{2}|\d{2}(?:OLED|QNED|NANO|UR|UQ|UP|UM|UN|SM|SK|SJ|ART|W|G|M|C|B|N|L))[A-Z0-9]{2,12})\b/i,
tcl: /\b(\d{2}[CPVXSAQM]\d{3,4}[A-Z0-9]{0,6})\b/i,
philips: /\b(\d{2}(?:PUS|PQS|PML|OLED|PHD|PUT|PMS|MLED|HFL|THE)\d{3,5}(?:\/\d{2})?)\b/i
};
function extractModel(brand, title, url, specs) {
const cands = [specs['Модель'] || '', specs['Артикул'] || '', specs['Я.Маркет: модель'] || '', title, decodeURIComponent(url || '')];
for (const c of cands) { if (c && MODEL_RE[brand]) { const m = String(c).match(MODEL_RE[brand]); if (m) return m[1].toUpperCase(); } }
for (const c of cands) { const m = String(c || '').match(/\b([A-Z]{2,6}\d{2,6}[A-Z0-9\/]{2,14})\b/); if (m) return m[1].toUpperCase(); }
return '';
}
function modelVariants(brand, m) {
if (!m || !brand || !MODEL_RE[brand]) return [];
const out = [m];
if (brand === 'lg') { const core = m.replace(/[0-9]?[A-Z]{2,3}$/, ''); if (core.length >= 6 && core !== m) out.push(core); }
if (brand === 'samsung' && !/XRU$|UXRU$|AUXRU$|UXPY$|AUXPY$/.test(m)) out.push(m + 'XRU');
if (brand === 'philips' && !/\//.test(m)) out.push(m + '/12');
return [...new Set(out)];
}

/* ==================== ТРАНСПОРТ ==================== */
function gmFetch(url, ms, hdr) {
ms = ms || FETCH_MS;
return new Promise(res => {
let done = false; const fin = v => { if (!done) { done = true; res(v); } };
try {
GM_xmlhttpRequest({ method: 'GET', url, timeout: ms, headers: Object.assign({ Accept: 'text/html,text/plain,*/*;q=0.8', 'Accept-Language': 'ru,en;q=0.9' }, hdr || {}),
onload: r => fin({ status: r.status, text: r.responseText || '', finalUrl: r.finalUrl || url }),
onerror: () => fin({ status: 0, text: '' }), ontimeout: () => fin({ status: -1, text: '' }) });
} catch (e) { fin({ status: 0, text: '' }); }
setTimeout(() => fin({ status: -1, text: '' }), ms + 2500);
});
}
const cGet = k => { try { const o = JSON.parse(GM_getValue('pt3_' + k, 'null')); if (!o) return null; if (Date.now() - o.t > CACHE_TTL) return null; return o.d; } catch (e) { return null; } };
const cSet = (k, d) => { try { GM_setValue('pt3_' + k, JSON.stringify({ t: Date.now(), d })); } catch (e) {} };
function philipsNotFoundHtml(html) {
const t = String(html || '');
const title = (t.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i) || [,''])[1];
return /web\.pages\.notfound\.title|page not found|404 not found/i.test(title) || /web\.pages\.notfound\.title/i.test(t.slice(0, 30000));
}
async function getPage(url, deep, waitSel) {
const ck = 'raw:v2:' + url + (waitSel ? '#w' : '');
const hit = cGet(ck); if (hit) return hit;
const one = async (u, tag, ms, hdr) => {
const r = await gmFetch(u, ms, hdr);
if (/philips/i.test(url) || /philips/i.test(u)) { log('[HTTP '+tag+'] status='+r.status+' bytes='+(r.text||'').length+' requested='+u.slice(0,180)+' final='+(r.finalUrl||'—')); if(r.text){const d=diagHtml(r.text);log('[HTML '+tag+'] title="'+d.title+'" selectors='+JSON.stringify(d.counts));d.hints.slice(0,5).forEach(h=>log('[HTML hint] '+h));} }
if (r.status === 200 && r.text && r.text.length > 400 && /philips/i.test(url) && philipsNotFoundHtml(r.text)) { log('[HTML REJECT] Philips returned a not-found page with HTTP 200: '+u.slice(0,150)); return { nf: 1 }; }
if (r.status === 200 && r.text && r.text.length > 400) return { html: r.text, url: r.finalUrl || url, via: tag };
if (r.status === 404) return { nf: 1 };
return null;
};
let v = await one(url, 'direct', 16000);
if (v && !v.nf) { log('✓ direct ' + url.slice(0, 78)); cSet(ck, v); return v; }
if (!v || !v.nf) {
for (let i = 0; i < RELAYS.length; i++) {
v = await one(RELAYS[i](url), 'relay' + (i + 1), 28000);
if (v && !v.nf) { log('✓ relay' + (i + 1) + ' ' + url.slice(0, 70)); cSet(ck, v); return v; }
if (v && v.nf) break;
}
}
if (deep && useReader) {
const hdr = { 'X-Return-Format': 'html', 'X-Timeout': '25' };
if (waitSel) hdr['X-Wait-For-Selector'] = waitSel;
v = await one(READER(url), 'reader', 55000, hdr);
if (v && !v.nf) { log('✓ reader ' + url.slice(0, 70)); cSet(ck, v); return v; }
}
log('✗ ' + url.slice(0, 92));
return { err: 1 };
}
function decodeUrls(s) { return String(s || '').replace(/%3A/gi, ':').replace(/%2F/gi, '/').replace(/%2E/gi, '.').replace(/&amp;/g, '&'); }
function linksWith(host, needle, text) {
const dec = decodeUrls(text);
const nl = needle.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const re = new RegExp('https?:\\/\\/(?:www\\.)?' + host.replace(/\./g, '\\.') + '\\/[A-Za-z0-9\\-_\\/\\.]*' + nl + '[A-Za-z0-9\\-_\\/\\.]*', 'gi');
const out = []; let m;
while ((m = re.exec(dec))) { const u = m[0].replace(/[)"'<>,\\]+$/g, ''); if (u && !out.includes(u)) out.push(u); }
return out;
}

/* ==================== БРЕНДЫ ==================== */
const SAM_CATS = ['/ru/tvs/all-tvs/', '/ru/tvs/oled-tv/', '/ru/tvs/neo-qled/', '/ru/tvs/qled-tv/', '/ru/tvs/crystal-uhd/', '/ru/tvs/mini-led/', '/ru/lifestyle-tvs/the-frame/', '/ru/lifestyle-tvs/the-serif/', '/ru/lifestyle-tvs/the-sero/', '/ru/lifestyle-tvs/the-terrace/'];
function samsungGuess(model) {
const m = model.toUpperCase();
const g = m.match(/^(QE|UE|GU|TQ|GQ|UA|LS)(\d{2})([A-Z0-9]+)$/);
if (!g) return [];
const size = g[2], rest = g[3], fam = rest.slice(0, 4).toLowerCase();
const full = /XRU$|UXRU$|AUXRU$|UXPY$|AUXPY$/.test(m) ? m.toLowerCase() : m.toLowerCase() + 'xru';
const cats = /^LS/.test(m) ? ['/ru/lifestyle-tvs/the-frame/', '/ru/lifestyle-tvs/the-serif/', '/ru/lifestyle-tvs/the-sero/']
: /^QN/.test(m) ? ['/ru/tvs/neo-qled/', '/ru/tvs/mini-led/']
: /S\d/.test(rest) ? ['/ru/tvs/oled-tv/'] : ['/ru/tvs/qled-tv/', '/ru/tvs/crystal-uhd/', '/ru/tvs/neo-qled/'];
const out = [];
cats.forEach(c => { out.push('https://www.samsung.com' + c + fam + '-' + size + '-inch-' + full + '/'); out.push('https://www.samsung.com' + c + fam + '-' + size + '-inch-' + m.toLowerCase() + '/'); });
return out;
}
const BRAND_CFG = {
samsung: { title: 'Samsung', host: 'www.samsung.com', origin: 'https://www.samsung.com',
search: m => ['https://www.samsung.com/ru/aisearch/?searchvalue=' + encodeURIComponent(m), 'https://www.samsung.com/ru/search/?searchvalue=' + encodeURIComponent(m)],
cats: SAM_CATS.map(p => 'https://www.samsung.com' + p), guess: samsungGuess, minSpecs: 12, waitSel: '.pdd32-product-spec__content-item', parse: parseSamsung },
lg: { title: 'LG', host: 'www.lg.com', origin: 'https://www.lg.com',
search: m => ['https://www.lg.com/ru/search?search=' + encodeURIComponent(m), 'https://www.lg.com/ru/search/search-support?search=' + encodeURIComponent(m), 'https://www.lg.com/ru/search.html?search=' + encodeURIComponent(m)],
cats: ['https://www.lg.com/ru/televisions/', 'https://www.lg.com/ru/tvs/', 'https://www.lg.com/ru/business/hotel-tv/', 'https://www.lg.com/ru/business/', 'https://www.lg.com/ru/televisions/all-tvs/'],
guess: m => { const l = m.toLowerCase(); return ['https://www.lg.com/ru/televisions/lg-' + l, 'https://www.lg.com/ru/televisions/lg-' + l + '/', 'https://www.lg.com/ru/tvs/lg-' + l, 'https://www.lg.com/ru/business/hotel-tv/lg-' + l, 'https://www.lg.com/ru/business/hotel-tv/lg-' + l + '/', 'https://www.lg.com/ru/business/lg-' + l, 'https://www.lg.com/ru/televisions/' + l]; }, minSpecs: 12, waitSel: '.tech-spacs dl', parse: parseLG },
tcl: { title: 'TCL', host: 'www.tcl.com', origin: 'https://www.tcl.com',
search: m => ['https://www.tcl.com/ru/ru/search?query=' + encodeURIComponent(m)],
cats: ['https://www.tcl.com/ru/ru/tvs', 'https://www.tcl.com/ru/ru/products/tv'],
guess: m => { const s = (m.match(/\d{2}([CPVXSAQM]\d{3,4})/i) || [])[1] || m; return ['https://www.tcl.com/ru/ru/tvs/' + s.toLowerCase(), 'https://www.tcl.com/ru/ru/tvs/' + m.toLowerCase()]; }, minSpecs: 8, waitSel: '.feature-item', parse: parseTCL },
philips: { title: 'Philips', host: 'www.philips.co.uk', origin: 'https://www.philips.co.uk',
search: m => ['https://www.philips.co.uk/c-w/search?q=' + encodeURIComponent(m), 'https://www.philips.co.uk/search?q=' + encodeURIComponent(m)],
cats: ['https://www.philips.co.uk/c-m-so/televisions', 'https://www.philips.co.uk/c-m-so/oled-tv', 'https://www.philips.co.uk/c-m-so/ambilight-tv'],
guess: m => { const u = m.replace('/', '_'); return ['https://www.philips.co.uk/c-p/' + u + '/', 'https://www.philips.co.uk/c-p/' + u.toLowerCase() + '/', 'https://www.philips.co.uk/c-p/' + u + '_12/', 'https://www.philips.co.uk/c-p/' + u + '_12', 'https://www.philips.co.uk/c-p/' + u + '/specifications']; }, minSpecs: 20, waitSel: '[data-testid^="specification-section-item"]', parse: parsePhilips }
};

/* ==================== ПАРСЕРЫ ОФ. ==================== */
function jsonPairs(o, into, d) {
d = d || 0; if (d > 9 || !o) return;
if (Array.isArray(o)) { o.forEach(x => jsonPairs(x, into, d + 1)); return; }
if (typeof o !== 'object') return;
const n = o.name || o.label || o.title || o.key || o.attributeName;
const v = o.value || o.val || o.text || o.attributeValue;
if (typeof n === 'string' && v != null && typeof v !== 'object') { const k = clean(n); if (k && !(k in into)) into[k] = clean(String(v)); }
Object.values(o).forEach(x => jsonPairs(x, into, d + 1));
}
function parseJsonFragments(text, into) {
const t=String(text||''); let start=-1, depth=0, quoted=false, escaped=false;
for(let i=0;i<t.length;i++){
const c=t[i];
if(quoted){if(escaped) escaped=false; else if(c==='\\') escaped=true; else if(c==='"') quoted=false; continue;}
if(c==='"'){quoted=true;continue;}
if(c==='{'){if(depth===0)start=i;depth++;}
else if(c==='}'&&depth>0){depth--;if(depth===0&&start>=0){const part=t.slice(start,i+1);if(part.length<1000000){try{jsonPairs(JSON.parse(part),into);}catch(e){}}start=-1;}}
}
}
function visibleDocText(doc) {
if(!doc||!doc.body)return '';
const body=doc.body.cloneNode(true);
body.querySelectorAll('script,style,noscript,svg,template').forEach(n=>n.remove());
return body.innerText||body.textContent||'';
}
function philipsFlightResolve(ref, rows, depth) {
depth = depth || 0;
if (depth > 12 || typeof ref !== 'string' || ref[0] !== '$' || /^\$(?:undefined|NaN|Infinity|-0|L)/.test(ref)) return ref;
const m = /^\$([0-9a-f]+)(?::(.*))?$/i.exec(ref);
if (!m) return ref;
let value = rows[m[1].toLowerCase()];
if (value === undefined) return ref;
if (m[2]) for (const part of m[2].split(':')) {
if (typeof value === 'string' && value[0] === '$' && !/^\$L/.test(value)) value = philipsFlightResolve(value, rows, depth + 1);
if (value == null) return undefined;
// React Flight element tuples are ["$", type, key, props]; ":props" addresses tuple slot 3.
if (part === 'props' && Array.isArray(value) && value[0] === '$') value = value[3];
else if (Array.isArray(value) && /^\d+$/.test(part)) value = value[Number(part)];
else value = value[part];
}
if (typeof value === 'string' && value[0] === '$' && !/^\$L/.test(value)) return philipsFlightResolve(value, rows, depth + 1);
return value;
}
function philipsExpandFlight(value, rows, depth) {
depth = depth || 0;
if (depth > 18 || value == null) return value;
if (typeof value === 'string') {
const resolved = philipsFlightResolve(value, rows, 0);
return resolved === value ? value : philipsExpandFlight(resolved, rows, depth + 1);
}
if (Array.isArray(value)) return value.map(x => philipsExpandFlight(x, rows, depth + 1));
if (typeof value === 'object') {
const out = {};
Object.keys(value).forEach(k => { out[k] = philipsExpandFlight(value[k], rows, depth + 1); });
return out;
}
return value;
}
function philipsCollectFlightSpecs(root, into) {
let added = 0;
const seen = new Set();
const scalar = x => x == null ? '' : (typeof x === 'string' || typeof x === 'number' || typeof x === 'boolean') ? clean(String(x)) : Array.isArray(x) && x.every(y => y == null || ['string','number','boolean'].includes(typeof y)) ? clean(x.filter(y => y != null).join('; ')) : '';
const walk = (node, depth) => {
if (!node || typeof node !== 'object' || depth > 22 || seen.has(node)) return;
seen.add(node);
if (Array.isArray(node)) { node.forEach(x => walk(x, depth + 1)); return; }
for (const [k,val] of Object.entries(node)) {
if (OFF_SET.has(norm(k))) { const v = scalar(val); if (v && !(k in into)) { into[k] = v; added++; } }
}
const nameKeys = ['name','label','title','key','attributeName','specificationName','featureName'];
const valueKeys = ['value','val','text','attributeValue','specificationValue','featureValue','displayValue','values'];
let name = '';
for (const k of nameKeys) { const v = scalar(node[k]); if (v && OFF_SET.has(norm(v))) { name = v; break; } }
if (name) for (const k of valueKeys) { const v = scalar(node[k]); if (v && !(name in into)) { into[name] = v; added++; break; } }
Object.values(node).forEach(x => walk(x, depth + 1));
};
walk(root, 0);
return {added};
}
function grabNextFlight(doc, into) {
let chunks = 0, decodedBytes = 0, useful = 0;
const flightRows = {}, flightPayloads = [];
doc.querySelectorAll('script:not([src])').forEach(sc => {
const t = sc.textContent || '';
if (!/__next_f|TURBOPACK/.test(t)) return;
const re = /self\.__next_f\.push\(\[1,"((?:\\.|[^"\\])*)"\]\)/g;
let m;
while ((m = re.exec(t))) {
let payload = '';
try { payload = JSON.parse('"' + m[1] + '"'); } catch (e) { continue; }
chunks++; decodedBytes += payload.length; flightPayloads.push(payload);
const before = Object.keys(into).length;
// Parse Flight row boundaries before decoding the outer string: decoded row values may contain real newlines.
m[1].split(/(?<!\\)\\n/).forEach(encodedLine => {
const rm = /^([0-9a-f]+):(.*)$/i.exec(encodedLine);
if (!rm) return;
try {
const rowText = JSON.parse('"'+rm[2]+'"');
flightRows[rm[1].toLowerCase()] = JSON.parse(rowText);
} catch (e) {}
});
parseJsonFragments(payload, into);
const recovered = payload.replace(/\\u003c/gi,'<').replace(/\\u003e/gi,'>').replace(/\\u0026/gi,'&').replace(/\\u0022/gi,'"').replace(/\\u0027/gi,"'");
if (/<(?:html|body|main|section|div|table|dl|p|span)\b/i.test(recovered)) {
try {
const fd = new DOMParser().parseFromString(recovered, 'text/html');
const fp = parsePhilips(fd);
Object.keys(fp).forEach(k => { if (!(k in into)) into[k] = fp[k]; });
} catch (e) {}
}
const pairs = recovered.matchAll(/"([^"\\]{2,120})"\s*:\s*"([^"\\]{1,500})"/g);
for (const p of pairs) {
const k = clean(p[1]), v = clean(p[2]);
if (k && v && /spec|resolution|refresh|display|picture|audio|hdmi|usb|ambilight|power|weight|dimension|screen|tuner|connect|sound|energy|panel|video|processor/i.test(k) && !(k in into)) into[k] = v;
}
if (/specification|technicalSpec|technical-spec|Panel resolution|Native refresh rate|Picture\/Display|Tuner\/Reception/i.test(payload)) useful++;
if (/specification|technicalSpec|technical-spec|Panel resolution|Native refresh rate|Picture\/Display|Tuner\/Reception/i.test(payload)) {
const terms = [/technical[- ]specification/ig,/specification/ig,/Panel resolution/ig,/Native refresh rate/ig,/Picture\/Display/ig,/Tuner\/Reception/ig,/Ambilight/ig,/HDMI/ig];
const snippets = [];
for (const re2 of terms) { const mm = re2.exec(recovered); if (mm) { const at = mm.index; snippets.push(recovered.slice(Math.max(0,at-420),Math.min(recovered.length,at+1100)).replace(/\s+/g,' ')); } }
const rows = recovered.match(/.{0,180}(?:technicalSpec|technical-spec|specification|Panel resolution|Native refresh rate).{0,420}/ig) || [];
log('[FLIGHT SAMPLE] fieldsAdded=' + (Object.keys(into).length-before) + ' samples=' + snippets.length + ' rows=' + rows.length + ' ' + snippets.slice(0,5).join(' || ').slice(0,5200));
}
}
});
let refCount = 0, resolvedCount = 0, flightAdded = 0, refSamples = [];
for (const payload of flightPayloads) {
const refs = payload.match(/"[^"]+"\s*:\s*"(\$[0-9a-f]+(?::[A-Za-z0-9_$-]+)*)"/ig) || [];
for (const raw of refs) {
const rm = /"(?:[^"]+)"\s*:\s*"(\$[0-9a-f]+(?::[A-Za-z0-9_$-]+)*)"/i.exec(raw);
if (!rm) continue;
const ref = rm[1]; refCount++;
const resolved = philipsFlightResolve(ref, flightRows, 0);
if (resolved !== ref && resolved !== undefined) {
resolvedCount++;
if (refSamples.length < 5) refSamples.push(ref + ' => ' + (Array.isArray(resolved) ? 'array['+resolved.length+']' : typeof resolved === 'object' ? 'object{'+Object.keys(resolved).slice(0,12).join(',')+'}' : String(resolved).slice(0,100)));
flightAdded += philipsCollectFlightSpecs(philipsExpandFlight(resolved, flightRows, 0), into).added;
}
}
}
const row42 = flightRows['42'];
let specProbe = 'row42='+(!row42?'missing':Array.isArray(row42)?'array['+row42.length+']':'type='+typeof row42);
const part4 = Array.isArray(row42) ? row42[4] : undefined;
specProbe += ' part4='+(!part4?'empty':Array.isArray(part4)?'array['+part4.length+']':typeof part4==='object'?'object{'+Object.keys(part4).slice(0,12).join(',')+'}':String(part4).slice(0,140));
try {
const probe = philipsFlightResolve('$42:4:props:content:specification', flightRows, 0);
specProbe += ' spec='+(!probe?'empty':Array.isArray(probe)?'array['+probe.length+']':typeof probe==='object'?'object{'+Object.keys(probe).slice(0,20).join(',')+'}':String(probe).slice(0,120));
} catch(e) { specProbe += ' error='+String(e).slice(0,160); }
log('[FLIGHT SPEC REF] rows=' + Object.keys(flightRows).length + ' refs=' + refCount + ' resolved=' + resolvedCount + ' added=' + flightAdded + ' ' + specProbe + ' ' + refSamples.join(' || '));
return {chunks,decodedBytes,useful,rows:Object.keys(flightRows).length,refs:refCount,resolved:resolvedCount,fields:Object.keys(into).length};
}
function grabJson(doc, into) {
doc.querySelectorAll('script[type="application/ld+json"]').forEach(sc => { try { jsonPairs(JSON.parse(sc.textContent || 'null'), into); } catch (e) {} });
doc.querySelectorAll('script:not([src])').forEach(sc => {
const t = sc.textContent || '';
if (t.length < 300 || t.length > 5000000) return;
if (!/specification|technicalSpec|TPV_TVP|"features"|"attributes"|"specs"/i.test(t)) return;
parseJsonFragments(t,into);
});
}
function parseSamsung(doc) {
const s = {};
doc.querySelectorAll('.pdd32-product-spec__item').forEach(it => {
const g = clean(textOf(it.querySelector('.pdd32-product-spec__toggle-cta')));
it.querySelectorAll('li.pdd32-product-spec__content-item').forEach(li => {
const t = li.querySelector('.pdd32-product-spec__content-item-title');
const ds = li.querySelectorAll('.pdd32-product-spec__content-item-desc');
const v = [...ds].map(d => clean(textOf(d))).filter(Boolean).join('; ');
const n = t ? clean(textOf(t)) : g;
if (n && v && !(n in s)) s[n] = v;
});
});
doc.querySelectorAll('li[class*="pdd43-master-compare__feature-item--1"]').forEach(li => {
const n = clean(textOf(li.querySelector('[class*="feature-title-text"]')));
const v = clean(textOf(li.querySelector('[class*="feature-value"]')));
if (n && v && !(n in s)) s[n] = v;
});
return s;
}
function parseLG(doc) {
const s = {};
doc.querySelectorAll('.tech-spacs dl, dl').forEach(dl => {
const dt = dl.querySelector('dt'), dd = dl.querySelector('dd');
if (dt && dd) { const n = clean(textOf(dt)), v = clean(textOf(dd)); if (n && v && !(n in s)) s[n] = v; }
});
doc.querySelectorAll('table tr').forEach(tr => {
const c = tr.querySelectorAll('th,td');
if (c.length >= 2) { const n = clean(textOf(c[0])), v = clean(textOf(c[c.length - 1])); if (n && v && n.length < 90 && !(n in s)) s[n] = v; }
});
return s;
}
function parseTCL(doc) {
const s = {};
doc.querySelectorAll('.feature-item').forEach(it => {
const n = clean(textOf(it.querySelector('.feature-item-name')));
const v = clean(textOf(it.querySelector('.feature-item-value')));
if (n && v && !(n in s)) s[n] = v;
});
doc.querySelectorAll('[class*="spec"] [class*="item"], [class*="param"]').forEach(it => {
const n = it.querySelector('[class*="name"],[class*="title"],dt,th');
const v = it.querySelector('[class*="value"],[class*="desc"],dd,td');
if (n && v) { const a = clean(textOf(n)), b = clean(textOf(v)); if (a && b && a !== b && a.length < 90 && !(a in s)) s[a] = b; }
});
doc.querySelectorAll('table tr').forEach(tr => {
const c = tr.querySelectorAll('th,td');
if (c.length >= 2) { const n = clean(textOf(c[0])), v = clean(textOf(c[c.length - 1])); if (n && v && n.length < 90 && !(n in s)) s[n] = v; }
});
return s;
}
function parsePhilips(doc) {
const s = {};
doc.querySelectorAll('p[data-testid^="specification-section-item"]').forEach(p => {
const n = clean(textOf(p));
const box = p.nextElementSibling;
const v = box ? clean(textOf(box)) : '';
if (n && v && n !== v && !(n in s)) s[n] = v;
});
if (Object.keys(s).length < 8) {
doc.querySelectorAll('[data-testid^="specification-section-"]').forEach(sec => {
if (/-header$/.test(sec.getAttribute('data-testid') || '')) return;
const ps = [...sec.querySelectorAll('p')].map(p => clean(textOf(p))).filter(Boolean);
for (let i = 0; i < ps.length - 1; i++) {
const n = ps[i], v = ps[i + 1];
if (n && v && n !== v && n.length < 90 && !(n in s)) { s[n] = v; i++; }
}
});
}
doc.querySelectorAll('dt').forEach(dt => {
const dd = dt.nextElementSibling;
if (dd && dd.tagName === 'DD') { const n = clean(textOf(dt)), v = clean(textOf(dd)); if (n && v && !(n in s)) s[n] = v; }
});
// Philips regional pages may render specifications as ordinary tables or label/value blocks.
doc.querySelectorAll('table tr').forEach(tr => {
const cells = [...tr.querySelectorAll('th,td')].map(x => clean(textOf(x))).filter(Boolean);
if (cells.length >= 2) { const n = cells[0], v = cells.slice(1).join('; '); if (n.length < 120 && v && n !== v && !(n in s)) s[n] = v; }
});
doc.querySelectorAll('[class*="specification"], [class*="technical-spec"], [class*="specification-item"], [data-testid*="specification"]').forEach(el => {
const parts = [...el.querySelectorAll('p,span,div,dt,dd,th,td')].map(x => clean(textOf(x))).filter(Boolean);
if (parts.length >= 2) { const n = parts[0], v = parts.slice(1).join('; '); if (n.length < 120 && v && n !== v && !(n in s)) s[n] = v; }
});
return s;
}
const OFF_NAMES = ['размер экрана','диагональ экрана','диагональ экрана (дюймы)','диагональ экрана (в метрической системе)','разрешение','разрешение экрана','разрешение панели','частота обновления экрана','частота обновления','собственная частота обновления','переменная частота обновления','технология dlg','антибликовое покрытие','тип продукта','тип экрана','отображать','цветовой диапазон','управление подсветкой изображения','микро затемнение','микрозатемнение','процессор изображения','система обработки изображений','масштабирование изображения','hdr (расширенный динамический диапазон)','тип hdr','hdr 10+','hdr ремастеринг','ии hdr-ремастеринг','контрастность','угол обзора','усилитель контрастности','улучшение плавности передачи движения','улучшение динамического изображения','умная калибровка','авто калибровка','ии улучшение изображения','улучшение изображения','усилитель цвета','режим режиссер','filmmaker mode™','режим eyecomfort','динамическое отображение тонов','жанр контента (ии)','ai picture pro','qft (быстрая транспортировка кадров)','dolby atmos','звук, следующий за объектом','samsung q-symphony','вых. мощность звука (ср.кв.значение)','выходная мощность','выходная мощность (среднеквадратичная)','тип динамика','система динамиков','аудио','конфигурация динамиков','технология усиления голоса','алгоритм обработки голоса (clear voice pro)','функция адаптивная громкость','режим 360 аудио','управление звуком с ии','кодек','аудио кодек','направленность динамиков','одновременный аудио-выход','операционная система','операционная система (ос)','ос','веб-браузер','поддержка функции multi view','функция «мультивью» (multi view, два вида контента на экране)','поддержка apple airplay','работает с apple airplay','общий доступ к хранилищу','генеративные обои','karaoke микрофон','google cast','режим футбол','приложения для smarttv*','размер памяти (флэш-память)*','интерактивное телевидение','голосовой помощник*','панель управления игрой','поддержка tts','автовключение игрового режима (allm)','allm (режим низкой задержки)','улучшение изображения в играх','улучшение видимости темных сцен','игры с поддержкой переменной частоты обновления (vrr)','vrr (переменная смена кадров)','окружающий звук','ультраширокий обзор в игровом режиме','игровая панель','режим отображения карты мира для minecraft','технология freesync amd','freesync совместимость (amd)','g-sync совместимость (nvidia)','g-sync','оптимизация визуальных эффектов в hdr-играх','автоматический выбор ии настроек для игр','оптимизатор игр с ии','режим hgig','время отклика','цифровое телевещание','цифровое телевидение','аналоговый тюнер','аналоговый тв-прием','разъем для карточки ci','передача данных (data broadcasting)','поддержка приложения tv key','телетекст','телетекст (ttxt)','поддержка hevc','индикация уровня сигнала','электронный телегид','поддержка функции записи программ (pvr)','управление ip адресом','выбор языка','hdmi','hdmi-вход','количество hdmi-подключений','usb','usb-вход','количество usb-накопителей','порт ethernet (lan)','ethernet-вход','цифровой аудиовыход (оптический)','передача цифрового звука (spdif)','антенный вход (наземное/кабельное тв)','вход для антены/кабеля (rf)','сервисный разъем ( rs-232c )','ci слот','ci-слот','wi-fi','беспроводное соединение','поддержка bluetooth','bluetooth','anynet плюс (hdmi-cec)','simplink (hdmi cec)','easylink (hdmi-cec)','hdmi с каналом возврата звука','обратный звуковой канал (hdmi)','hdmi arc','функции hdmi 2.1','функции hdmi','внешний модуль для подключений','устройство беспроводной передачи данных (zero connect box)','дизайн','тип рамки','цвет передней панели','цвета телевидения','тип подставки','дизайн стенда','цвет подставки','режим «картина»','магазин искусства','датчик движения (в режиме «картина»)','блок питания','сетевое питание','питание','энергопотребление (макс.)','класс энергоэффективности','энергетический класс для sdr','энергопотребление (в режиме ожидания)','потребление в режиме ожидания (вт)','потребление энергии в режиме ожидания','потребляемая мощность (типичное значение)','годовое энергопотребление (eu стандарт)','автовыключение питания','функция автоэкономии энергопотребления','функции энергосбережения','датчик освещенности','размеры в упаковке (шxвxг)','размер в упаковке (шxвxг)','упаковочная коробка (ш x в x г)','размеры с подставкой (шxвxг)','размер с подставкой (шxвxг)','телевизор с подставкой (ш x в x г)','размер без подставки (шxвxг)','телевизор без подставки (ш x в x г)','подставка (основная) (шxг)','спецификации vesa','крепление стандарта vesa (шxв)','совместимость с настенным креплением','вес в упаковке','вес, включая упаковку.','вес с подставкой','вес телевизора с подставкой','вес без подставки','вес телевизора без подставки','поддержка крепления без зазора','поддержка опциональных подставок (y20 studio)','поддержка дополнительных рамок (the frame)','инструкция пользователя','совместимость с тонким настенным кронштейном full motion slim (y22)','сетевой кабель','поддержка slimfit cam','модуль zigbee / thread','функции ambilight','версия с подсветкой ambilight','форматы воспроизведения видео','форматы воспроизведения музыки','поддержка форматов субтитров','форматы воспроизведения изображений','улучшение звука','характеристики наушников','звуковой движок','hdmi макс. значение input rate','разрешение - частота обновления'];
const OFF_SET = new Set(OFF_NAMES.map(norm));
function parseReader(text) {
const s = {};
const raw = String(text || '').replace(/\r/g, '');
raw.split('\n').forEach(line => {
if (!/\|/.test(line) || /TURBOPACK|__next_f|globalThis|self\.|function\s*\(|webpack|sourceMappingURL/i.test(line)) return;
const c = line.split('|').map(x => clean(x.replace(/\*\*/g, ''))).filter(Boolean);
if (c.length >= 2 && c[0].length < 90 && !/^[-: ]+$/.test(c[0]) && !(c[0] in s) && (OFF_SET.has(norm(c[0])) || (c[0].length > 2 && c[0].length < 65 && !/[{};=<>()[\]]/.test(c[0])))) s[c[0]] = c.slice(1).join('; ');
});
const lines = raw.split('\n').map(l => clean(l.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/^[#>*\-\s]+/, '').replace(/\*\*/g, ''))).filter(Boolean);
for (let i = 0; i < lines.length; i++) {
const n = norm(lines[i]);
if (!OFF_SET.has(n) || lines[i].length > 90) continue;
for (let j = i + 1; j < Math.min(i + 4, lines.length); j++) {
const cand = lines[j];
if (OFF_SET.has(norm(cand))) break;
if (/^(image|img|!\[|http)/i.test(cand) || cand.length > 400) continue;
if (!(lines[i] in s)) s[lines[i]] = cand;
break;
}
}
return s;
}
async function extractSpecs(brand, page, url) {
const cfg = BRAND_CFG[brand];
let specs = {};
if(brand==='philips') log('[PARSE INPUT] via='+(page.via||'?')+' url='+(page.url||url)+' bytes='+(page.html||'').length);
const isHtml = /<html|<!doctype|<div|<p[\s>]/i.test(page.html.slice(0, 5000));
if (isHtml) {
const doc = new DOMParser().parseFromString(page.html, 'text/html');
specs = cfg.parse(doc);
const domCount=Object.keys(specs).length;
grabJson(doc, specs);
if(brand==='philips'){const nd=grabNextFlight(doc,specs);log('[NEXT FLIGHT] '+JSON.stringify(nd));}
if(brand==='philips'){const d=diagHtml(page.html);log('[PARSE DOM] DOM='+domCount+' after embedded JSON/Next='+Object.keys(specs).length+' title="'+d.title+'" selectors='+JSON.stringify(d.counts));}
if (brand === 'tcl' && Object.keys(specs).length < 8) {
const api = doc.querySelector('#product-spec-component[data-api]');
const p = api && api.getAttribute('data-api');
if (p) { const r = await gmFetch('https://www.tcl.com' + p, 20000); if (r.status === 200 && r.text) { try { jsonPairs(JSON.parse(r.text), specs); log('✓ TCL data-api'); } catch (e) {} } }
}
if (Object.keys(specs).length < cfg.minSpecs) {
const before=Object.keys(specs).length;
const rd = parseReader(visibleDocText(doc));
Object.keys(rd).forEach(k => { if (!(k in specs)) specs[k] = rd[k]; });
if(brand==='philips') log('[PARSE TEXT FALLBACK] before='+before+' found='+Object.keys(rd).length+' after='+Object.keys(specs).length+' fields='+Object.keys(rd).slice(0,15).join(' | '));
}
} else specs = parseReader(page.html);
if (Object.keys(specs).length < cfg.minSpecs && useReader && page.via !== 'reader') {
log('мало полей (' + Object.keys(specs).length + ') → reader+wait');
const hdr = { 'X-Return-Format': 'html', 'X-Timeout': '28' };
if (cfg.waitSel) hdr['X-Wait-For-Selector'] = cfg.waitSel;
const rr = await gmFetch(READER(url), 60000, hdr);
if(brand==='philips'){log('[READER HTTP] status='+rr.status+' bytes='+(rr.text||'').length);if(rr.text){const d=diagHtml(rr.text);log('[READER HTML] title="'+d.title+'" selectors='+JSON.stringify(d.counts));d.hints.forEach(h=>log('[READER hint] '+h));}}
if (rr.status === 200 && rr.text) {
let add = {};
if (/<html|<div|<p[\s>]/i.test(rr.text.slice(0, 4000))) { const d2 = new DOMParser().parseFromString(rr.text, 'text/html'); add = cfg.parse(d2); grabJson(d2, add); if(brand==='philips'){const nd2=grabNextFlight(d2,add);log('[READER NEXT FLIGHT] '+JSON.stringify(nd2));} }
const rd = parseReader((/<html|<body/i.test(rr.text) ? visibleDocText(new DOMParser().parseFromString(rr.text,'text/html')) : rr.text));
Object.keys(rd).forEach(k => { if (!(k in add)) add[k] = rd[k]; });
Object.keys(add).forEach(k => { if (!(k in specs)) specs[k] = add[k]; });
log('reader дал +' + Object.keys(add).length + '; итог=' + Object.keys(specs).length + '; поля=' + Object.keys(add).slice(0,30).join(' | '));
}
}
if (brand === 'philips' && Object.keys(specs).length < cfg.minSpecs) {
const alt = url.replace(/\/?$/, '') + '/specifications';
log('Philips: пробую /specifications');
const p2 = await getPage(alt, true, cfg.waitSel);
log('[ALT SPEC] url='+alt+' via='+(p2.via||'—')+' err='+!!p2.err+' 404='+!!p2.nf+' bytes='+(p2.html||'').length);
if (p2.html) {
const d3 = new DOMParser().parseFromString(p2.html, 'text/html');
const a3 = parsePhilips(d3); grabJson(d3, a3);
Object.keys(a3).forEach(k => { if (!(k in specs)) specs[k] = a3[k]; });
log('[ALT SPEC PARSE] fields='+Object.keys(a3).length+' '+Object.keys(a3).slice(0,25).join(' | ')+'; total='+Object.keys(specs).length);
} else log('[ALT SPEC] no HTML returned');
}
log('[PARSE FINAL] total='+Object.keys(specs).length+' fields='+Object.keys(specs).slice(0,60).join(' | '));
return specs;
}

/* ==================== ПОИСК КАРТОЧКИ ==================== */
function philipsBaseModel(model) {
return String(model || '').trim().replace(/\/(?:12|10|11|13|16)$/i, '').replace(/[^a-z0-9]/gi, '').toLowerCase();
}
function philipsProductUrl(url, model) {
try {
const u = new URL(url);
const host = u.hostname.toLowerCase().replace(/^www\./, '');
if (!['philips.co.uk','philips.com','philips.bg','philips.ua','acc.philips.ua','philips.ie','acc.philips.ie'].includes(host)) return false;
const path = decodeURIComponent(u.pathname || '').toLowerCase();
return /^\/(?:[a-z]{2}\/)?c-p\//.test(path) && path.replace(/[^a-z0-9]/g, '').includes(philipsBaseModel(model));
} catch (e) { return false; }
}
function philipsHtmlIdentifiesModel(html, model) {
const base = philipsBaseModel(model);
if (!base) return false;
const t = String(html || '');
const parts = [];
const title = t.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
if (title) parts.push(title[1]);
const h1 = t.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i);
if (h1) parts.push(h1[1]);
const og = t.match(/<meta\b[^>]*property=["']og:title["'][^>]*content=["']([^"']+)/i);
if (og) parts.push(og[1]);
return parts.join(' ').toLowerCase().replace(/&amp;/g, '&').replace(/[^a-z0-9]/g, '').includes(base);
}
function philipsCanonical(html) {
const t = String(html || '');
const m = t.match(/<link\b[^>]*rel=["']canonical["'][^>]*href=["']([^"']+)/i) ||
t.match(/<meta\b[^>]*property=["']og:url["'][^>]*content=["']([^"']+)/i) ||
t.match(/<link\b[^>]*href=["']([^"']+)["'][^>]*rel=["']canonical["']/i);
if (!m) return '';
return m[1].replace(/&amp;/g, '&').replace(/\\u0026/g, '&');
}
function philipsProductLinks(html, model) {
const base = philipsBaseModel(model);
if (!base) return [];
const text = decodeUrls(String(html || '')).replace(/&amp;/g, '&');
const found = [];
const re = /https?:\/\/(?:www\.)?(?:philips\.(?:co\.uk|com|bg|ua|ie)|acc\.philips\.(?:ua|ie))\/[^\s"'<>)]*|(?:https?:)?\/\/(?:www\.)?(?:philips\.(?:co\.uk|com|bg|ua)|acc\.philips\.ua)\/[^\s"'<>)]*|\/c-p\/[A-Za-z0-9_./%-]+/gi;
let m;
while ((m = re.exec(text))) {
let u = m[0].replace(/[),;]+$/g, '');
if (u.startsWith('//')) u = 'https:' + u;
if (u.startsWith('/')) u = 'https://www.philips.co.uk' + u;
try { u = new URL(u).href; } catch (e) { continue; }
if (philipsProductUrl(u, model) && !found.includes(u)) found.push(u);
}
return found;
}
async function verifyPhilipsCandidate(candidate, model, step) {
if (!philipsProductUrl(candidate, model)) return null;
const p = await getPage(candidate, true, BRAND_CFG.philips.waitSel);
if (!p.html) return null;
const canonical = philipsCanonical(p.html);
const finalUrl = p.url && !/^https?:\/\/r\.jina\.ai/i.test(p.url) ? p.url : '';
const target = canonical || (finalUrl && philipsProductUrl(finalUrl, model) ? finalUrl : '');
const hay = (decodeUrls(p.html) + ' ' + candidate + ' ' + target).toLowerCase().replace(/[^a-z0-9]/g, '');
if (!hay.includes(philipsBaseModel(model))) return null;
if (target && philipsProductUrl(target, model)) return target;
if (finalUrl && !philipsProductUrl(finalUrl, model)) {
if (step) step('Philips перенаправил карточку в каталог — проверяю исходную товарную ссылку через Reader');
const rr = await gmFetch(READER(candidate), 55000, { 'X-Return-Format': 'html', 'X-Timeout': '28', 'X-Wait-For-Selector': BRAND_CFG.philips.waitSel });
if (rr.status === 200 && rr.text) {
const canon2 = philipsCanonical(rr.text);
if (canon2 && philipsProductUrl(canon2, model)) return canon2;
const body = decodeUrls(rr.text).toLowerCase().replace(/[^a-z0-9]/g, '');
if (philipsHtmlIdentifiesModel(rr.text, model) && /\/c-p\//i.test(rr.text)) return candidate;
}
return null;
}
if (!finalUrl && /\/c-p\//i.test(p.html)) return candidate;
return null;
}
async function findCard(brand, model, onStep) {
if (!brand || !BRAND_CFG[brand] || !model || clean(model).length < 5) { log('Поиск отменён: бренд или модель не определены'); return null; }
const cfg = BRAND_CFG[brand];
const ck = 'url:v3:' + brand + ':' + model;
const hit = cGet(ck);
if (hit && (brand !== 'philips' || philipsProductUrl(hit, model))) return hit;
const step = m => { log(m); if (onStep) onStep(m); };
if (brand === 'philips') {
const base = philipsBaseModel(model);
const candidates = [];
// Точные официальные карточки Philips для 75MLED810/12.
if (base === '75mled810') candidates.push(
'https://acc.philips.ua/ru/c-p/75MLED810_12/qd-miniled-4k-tv',
'https://www.philips.bg/c-p/75MLED810_12/qd-miniled-4k-tv',
'https://acc.philips.ie/c-p/75MLED810_12/qd-miniled-4k-tv',
'https://www.philips.ie/c-p/75MLED810_12/qd-miniled-4k-tv',
'https://www.philips.co.uk/c-p/75MLED810_12/-'
);
if (base === '55oled910') candidates.push('https://www.philips.co.uk/c-p/55OLED910_12/oled-4k-ambilight-tv');
for (const mv of modelVariants(brand, model)) {
const u = mv.replace('/', '_');
candidates.push(
'https://www.philips.co.uk/c-p/' + u + '/',
'https://www.philips.co.uk/c-p/' + u.toLowerCase() + '/',
'https://www.philips.co.uk/c-p/' + u + '_12/',
'https://www.philips.co.uk/c-p/' + u + '_12',
'https://www.philips.com/c-p/' + u + '/',
'https://www.philips.com/c-p/' + u + '_12/'
);
}
for (const u of [...new Set(candidates)]) {
step('Philips: проверяю точную карточку ' + u.replace(/^https?:\/\//, '').slice(0, 76));
const found = await verifyPhilipsCandidate(u, model, step);
if (found) { cSet(ck, found); return found; }
}
const queries = [...new Set([model, base, base + ' TV', base + ' Philips'])];
for (const q of queries) {
for (const u of [
'https://www.philips.co.uk/c-w/search?q=' + encodeURIComponent(q),
'https://www.philips.co.uk/search?q=' + encodeURIComponent(q),
'https://html.duckduckgo.com/html/?q=' + encodeURIComponent('site:philips.co.uk/c-p/ ' + q),
'https://www.bing.com/search?q=' + encodeURIComponent('site:philips.co.uk/c-p/ ' + q)
]) {
step('Philips: ищу точную карточку по запросу ' + q);
let page = await getPage(u, true, null);
if (!page.html) continue;
const links = philipsProductLinks(page.html, model);
for (const link of links) {
const found = await verifyPhilipsCandidate(link, model, step);
if (found) { cSet(ck, found); return found; }
}
if (useReader) {
const rr = await gmFetch(READER(u), 45000, { 'X-Return-Format': 'html' });
if (rr.status === 200 && rr.text) {
for (const link of philipsProductLinks(rr.text, model)) {
const found = await verifyPhilipsCandidate(link, model, step);
if (found) { cSet(ck, found); return found; }
}
}
}
}
}
step('Philips: точная карточка не подтверждена; каталог не выдаю за модель');
return null;
}
for (const mv of modelVariants(brand, model)) {
const core = mv.toLowerCase().replace(/[^a-z0-9]/g, '');
for (const u of (cfg.guess ? cfg.guess(mv) : [])) {
step('URL: ' + u.replace(/^https?:\/\//, '').slice(0, 74));
const r = await getPage(u, false, cfg.waitSel);
const htmlCore = r.html ? decodeUrls(r.html).toLowerCase().replace(/[^a-z0-9]/g, '') : '';
if (r.html && core.length >= 6 && htmlCore.includes(core)) { cSet(ck, r.url || u); return r.url || u; }
}
}
for (const mv of modelVariants(brand, model)) {
for (const u of cfg.search(mv)) {
step('Поиск: ' + u.replace(/^https?:\/\//, '').slice(0, 74));
const r = await getPage(u, true, null);
if (r.html) { const l = linksWith(cfg.host, mv.toLowerCase().replace('/', '_'), r.html).concat(linksWith(cfg.host, mv.toLowerCase(), r.html)); if (l.length) { cSet(ck, l[0]); return l[0]; } }
}
}
for (const p of cfg.cats) {
const u = cfg.origin + p;
step('Категория: ' + p);
const r = await getPage(u, true, null);
if (r.html) { for (const mv of modelVariants(brand, model)) { const l = linksWith(cfg.host, mv.toLowerCase(), r.html); if (l.length) { cSet(ck, l[0]); return l[0]; } } }
}
const qs = ['site:' + cfg.host + ' ' + model, cfg.title + ' ' + model + ' характеристики', cfg.title + ' ' + model];
for (const q of qs) {
for (const u of ['https://html.duckduckgo.com/html/?q=' + encodeURIComponent(q), 'https://lite.duckduckgo.com/lite/?q=' + encodeURIComponent(q), 'https://www.bing.com/search?q=' + encodeURIComponent(q)]) {
step('Индекс: ' + q.slice(0, 40));
let r = await gmFetch(u, 14000);
if (!(r.status === 200 && r.text)) { for (const R of RELAYS) { r = await gmFetch(R(u), 26000); if (r.status === 200 && r.text) break; } }
if (r.text) { for (const mv of modelVariants(brand, model)) { const l = linksWith(cfg.host, mv.toLowerCase(), r.text); if (l.length) { cSet(ck, l[0]); return l[0]; } } }
if (useReader) {
const rr = await gmFetch(READER(u), 45000, { 'X-Return-Format': 'markdown' });
if (rr.status === 200 && rr.text) { for (const mv of modelVariants(brand, model)) { const l = linksWith(cfg.host, mv.toLowerCase(), rr.text); if (l.length) { cSet(ck, l[0]); return l[0]; } } }
}
}
}
return null;
}
function philipsValidSpecCount(specs) {
  let n = 0;
  for (const [k, v] of Object.entries(specs || {})) {
    const key = norm(k);
    const val = clean(v);
    if (OFF_SET.has(key) && val && norm(val) !== key && val.length < 1200) n++;
  }
  return n;
}
async function loadOfficial(brand, model, manualUrl, onStep) {
if (!brand || !BRAND_CFG[brand]) return { ok: false, why: 'не удалось надёжно определить бренд' };
if (!manualUrl && (!model || clean(model).length < 5)) return { ok: false, why: 'модель не определена — поиск остановлен, чтобы не выбрать чужой телевизор' };
const ck = (brand === 'philips' ? 'off:v4:' : 'off:v3:') + brand + ':' + (manualUrl || model);
const hit = cGet(ck);
if (hit && (brand !== 'philips' || philipsProductUrl(hit.url, model))) {
  if (brand === 'philips') {
    const valid = philipsValidSpecCount(hit.specs);
    const entries = Object.entries(hit.specs || {}).slice(0, 30).map(([k,v]) => k+'='+String(v).slice(0,180));
    log('[CACHE CHECK] key='+ck+' url='+(hit.url||'')+' fields='+Object.keys(hit.specs||{}).length+' validSpecs='+valid+' sample='+entries.join(' || ').slice(0,5200));
    if (valid >= 4) return Object.assign({}, hit, { _cacheHit: true, _cacheKey: ck });
    log('[CACHE REJECT] cached Philips result contains only '+valid+' valid technical fields; refetching');
    try { GM_deleteValue('pt3_'+ck); } catch (e) {}
  } else return hit;
}
let url = manualUrl;
if (!url) url = await findCard(brand, model, onStep);
if (!url) return { ok: false, why: 'карточка не найдена — вставьте ссылку вручную' };
if (onStep) onStep('Читаю характеристики…');
if(brand==='philips') log('[LOAD] official URL='+url);
let page = await getPage(url, true, BRAND_CFG[brand].waitSel);
if (!page.html) return { ok: false, why: 'страница не загрузилась', url };
if (brand === 'philips') {
const canonical = philipsCanonical(page.html);
const finalUrl = page.url || url;
if ((canonical && !philipsProductUrl(canonical, model)) || (!canonical && finalUrl && !/^https?:\/\/(?:www\.)?(?:philips\.(?:co\.uk|com|bg|ua|ie)|acc\.philips\.(?:ua|ie))\/(?:[a-z]{2}\/)?c-p\//i.test(finalUrl))) {
if (onStep) onStep('Philips перенаправил запрос на каталог; пробую получить исходную карточку отдельно…');
const rr = await gmFetch(READER(url), 55000, { 'X-Return-Format': 'html', 'X-Timeout': '28', 'X-Wait-For-Selector': BRAND_CFG.philips.waitSel });
if (rr.status === 200 && rr.text) {
const canon2 = philipsCanonical(rr.text);
if ((canon2 && philipsProductUrl(canon2, model)) || (!canon2 && philipsHtmlIdentifiesModel(rr.text, model) && /\/c-p\//i.test(rr.text))) {
page = { html: rr.text, url: canon2 || url, via: 'reader' };
}
}
if (!page.html || ((philipsCanonical(page.html) && !philipsProductUrl(philipsCanonical(page.html), model)) || (!philipsCanonical(page.html) && !philipsProductUrl(page.url, model)))) {
return { ok: false, why: 'Philips перенаправляет на каталог вместо карточки; модель не объявляется отсутствующей, но характеристики с официальной страницы получить не удалось', url };
}
}
}
const allowedHosts = [BRAND_CFG[brand].host.replace(/^www\\./, '')];
if (brand === 'philips') allowedHosts.push('philips.com', 'philips.bg', 'philips.ua', 'acc.philips.ua', 'philips.ie', 'acc.philips.ie');
try { const actualHost = new URL(page.url || url).hostname.replace(/^www\\./, ''); if (!allowedHosts.some(h => actualHost === h || actualHost.endsWith('.' + h))) return { ok: false, why: 'ссылка ведёт не на официальный сайт выбранного бренда', url }; } catch (e) { return { ok: false, why: 'некорректная ссылка на официальную карточку', url }; }
const specs = await extractSpecs(brand, page, url);
if(brand==='philips') log('[LOAD RESULT] fields='+Object.keys(specs).length+' '+Object.keys(specs).slice(0,60).join(' | '));
if (model) { const modelCore = model.toLowerCase().replace(/[^a-z0-9]/g, ''); const pageHay = (decodeUrls(page.html) + ' ' + (page.url || url)).toLowerCase().replace(/[^a-z0-9]/g, ''); if (modelCore.length >= 6 && !pageHay.includes(modelCore)) return { ok: false, why: 'модель на официальной странице не совпадает с моделью товара', url }; }
const validPhilips = brand === 'philips' ? philipsValidSpecCount(specs) : Object.keys(specs).length;
if (validPhilips < 4) return { ok: false, why: brand === 'philips' ? 'характеристики Philips не распознаны: найдено '+validPhilips+' достоверных технических полей из '+Object.keys(specs).length+' всего' : 'характеристики не распознаны (' + Object.keys(specs).length + ')', url };
const data = { ok: true, url: page.url || url, brand, specs, _cacheHit: false, _source: page.via || 'direct', _cacheKey: ck };
cSet(ck, data);
return data;
}

/* ==================== СОПОСТАВЛЕНИЕ (v3.2.0: расширено) ==================== */
const RULES = [
[/диагональ|размер экрана/, [/размер экрана/, /диагональ/, /diagonal/i]],
[/разрешение экрана/, [/^разрешение$/, /^разрешение экрана/, /разрешение панели/, /display resolution/i, /panel resolution/i]],
[/встроенная частота обновления/, [/частота обновления экрана/, /^частота обновления/, /собственная частота обновления/]],
[/переменная частота обновления/, [/переменная частота обновления/, /vrr/i, /variable refresh/i]],
[/технология dlg/, [/технология dlg/i]],
[/тип экрана|тип матрицы|тип панели/, [/тип продукт/, /^тип экрана$/, /^отображать$/, /используемая панельная технология/, /panel technology/i]],
[/цветовой диапазон|цветовая гамма|100% двойной цветовой охват/, [/цветовой диапазон/, /усилитель цвета/, /color gamut/i, /цветовой охват/]],
[/тип подсветки/, [/тип подсветки/, /backlight/i]],
[/управление подсветкой|микрозатемнение/, [/управление подсветкой/, /микро ?затемнение/, /dimming/i]],
[/антибликов|безбликов|матовый/, [/антибликовое покрытие/, /glare/i]],
[/процессор/, [/процессор изображения/, /система обработки изображений/, /^процессор/]],
[/масштабирование изображения/, [/масштабирование изображения/, /upscal/i]],
[/поддержка hdr|^hdr$/, [/hdr \(расширенный/, /^тип hdr$/, /^hdr$/]],
[/dolby vision/, [/dolby vision/i]],
[/яркость/, [/яркость/, /brightness/i]],
[/контрастность|micro контрастность/, [/^контрастность/, /contrast/i]],
[/угол обзора/, [/угол обзора/]],
[/улучшение изображения/, [/ии улучшение изображения/, /^улучшение изображения/]],
[/улучшение динамического изображения|идеальное естественное движение/, [/улучшение плавности передачи движения/, /улучшение динамического изображения/, /motion/i]],
[/режиссерский режим|режим режиссер/, [/режим режиссер/, /filmmaker/i]],
[/умная калибровка|авто калибровка/, [/умная калибровка/, /авто калибровка/]],
[/eyecomfort/, [/eyecomfort/i]],
[/динамическое отображение тонов/, [/динамическое отображение тонов/, /tone mapping/i]],
[/жанр контента/, [/жанр контента/i]],
[/ai picture pro/, [/ai picture pro/i]],
[/qft/, [/qft/i]],
[/qms|quick media switching|hdmi quick switch/, [/qms/i, /quick media switching/i, /quick switch/i]],
[/цвет рамки/, [/цвет передней панели/, /цвета телевидения/]],
[/цвет подставки/, [/цвет подставки/]],
[/безрамочный/, [/тип рамки/]],
[/тип подставки|дизайн стенда/, [/тип подставки/, /дизайн стенда/]],
[/операционная система|^ос$/, [/операционная система/, /^ос$/]],
[/веб-браузер/, [/веб-браузер/]],
[/голосовой помощник/, [/голосовой помощник/]],
[/управление умным домом|smartthings/, [/smartthings/i, /умный дом/i]],
[/airplay/, [/airplay/i]],
[/мультивью|multi view/, [/multi ?view/i, /мультивью/i]],
[/общий доступ к хранилищу/, [/общий доступ к хранилищу/]],
[/совместимость с другими устройствами/, [/совместимость с другими устройствами/]],
[/генеративные обои/, [/генеративные обои/i]],
[/караоке/, [/karaoke/i]],
[/google cast/, [/google cast/i]],
[/режим футбол/, [/режим футбол/i]],
[/приложения для смарт|магазин приложений/, [/приложения для smart/i]],
[/объем памяти|размер памяти/, [/размер памяти/i, /объем памяти/i]],
[/интерактивное телевидение/, [/интерактивное телевидение/]],
[/поддержка tts/, [/поддержка tts/i]],
[/игровая панель|панель управления игрой/, [/игровая панель/, /панель управления игрой/]],
[/allm|автовключение игрового/, [/allm/i, /автовключение игрового/i]],
[/freesync/, [/freesync/i]],
[/g-sync/, [/g-sync/i]],
[/hgig/, [/hgig/i]],
[/время отклика/, [/время отклика/i]],
[/оптимизация игры|оптимизатор игр/, [/оптимизатор игр/i, /оптимизации игры/i]],
[/улучшение изображения в играх/, [/улучшение изображения в играх/]],
[/темных сцен|тёмных сцен/, [/темных сцен/i]],
[/окружающий звук/, [/окружающий звук/]],
[/ультраширокий обзор/, [/ультраширокий обзор/]],
[/minecraft/, [/minecraft/i]],
[/hdr-играх/, [/hdr-играх/i]],
[/автоматический выбор ии настроек/, [/автоматический выбор ии/i]],
[/цифровое телевидение|диджитал/, [/цифровое телевещание/, /цифровое телевидение/]],
[/аналоговый тюнер|аналоговый тв/, [/аналоговый тюнер/, /аналоговый тв-прием/i]],
[/разъем для карточки ci|разъём для карточки ci/, [/разъем для карточки ci/i]],
[/передача данных.*broadcast/, [/data broadcast/i]],
[/tv key/, [/tv key/i]],
[/телетекст/, [/телетекст/i]],
[/поддержка hevc/, [/hevc/i]],
[/индикация уровня сигнала/, [/индикация уровня сигнала/]],
[/электронный телегид|epg/, [/электронный телегид/]],
[/записи программ|pvr|timeshift/, [/pvr/i]],
[/управление ip/, [/управление ip/i]],
[/выбор языка/, [/выбор языка/i]],
[/количество разъемов hdmi|количество разъёмов hdmi/, [/^hdmi$/, /hdmi-вход/, /количество hdmi/i]],
[/количество usb/, [/^usb$/, /usb-вход/, /количество usb/i]],
[/характеристики hdmi|функции hdmi|hdmi макс.*input rate/, [/hdmi макс/i, /функции hdmi/, /разрешение - частота обновления/i]],
[/hdmi с каналом возврата|обратный звуковой канал|return ch|hdmi arc/, [/hdmi с каналом возврата/i, /обратный звуковой канал/i, /hdmi arc/i, /функции hdmi 2\.1/i]],
[/hdcp/, [/hdcp/i]],
[/anynet|simplink|easylink|hdmi.?cec/, [/anynet/i, /simplink/i, /easylink/i]],
[/порт ethernet|ethernet/, [/порт ethernet/i, /ethernet-вход/i]],
[/цифровой аудиовыход|spdif|оптический/, [/цифровой аудиовыход/i, /передача цифрового звука/i]],
[/антенный вход|вход rf/, [/антенный вход/i, /вход для антены/i]],
[/сервисный разъем|rs-?232/, [/rs-232/i]],
[/ci-слот|ci слот/, [/^ci слот$/, /^ci-слот$/]],
[/^wi-?fi$|вай-фай|беспроводная передача данных/, [/^wi-?fi$/, /беспроводное соединение/i]],
[/bluetooth/, [/поддержка bluetooth/, /^bluetooth$/]],
[/внешний модуль|one connect|zero connect/, [/внешний модуль/i, /zero connect/i]],
[/конфигурация аудиосистемы|тип динамика|система динамиков|^динамики$|^аудио$/, [/тип динамика/, /система динамиков/, /^аудио$/, /конфигурация динамиков/i]],
[/мощность аудиосистемы|мощность звука|выходная мощность/, [/вых\. мощность звука/, /^выходная мощность/]],
[/направленность динамиков/, [/направленность динамиков/]],
[/вуфер|низкочастотный динамик/, [/низкочастотный динамик/i, /вуфер/i]],
[/center spk|главный динамик/, [/главный динамик/i, /center spk/i]],
[/кодек/, [/аудио кодек/, /^кодек$/]],
[/одновременный аудио-выход/, [/одновременный аудио-выход/]],
[/multiroom|синхронизация звука/, [/multiroom/i, /синхронизация звука/i]],
[/dolby atmos|^dolby$/, [/dolby atmos/i]],
[/звук.*следующий за объектом|\bots\b/, [/звук, следующий за объектом/i]],
[/q-symphony/, [/q-symphony/i]],
[/адаптивная громкость/, [/адаптивная громкость/i]],
[/усиления голоса|обработки голоса|active voice|ava|clear voice/, [/технология усиления голоса/i, /алгоритм обработки голоса/i]],
[/360 аудио/, [/360 аудио/i]],
[/управление звуком с ии|адаптивное управление звуком|эквалайзер|режим аудио ии|звуковой движок/, [/управление звуком с ии/i, /звуковой движок/i]],
[/улучшение звука|мастер звука|ночной режим|четкие диалоги/, [/улучшение звука/i]],
[/наушники/, [/характеристики наушников/i]],
[/класс энергоэффективности|класс энергопотребления|энергетический класс|класс энергии/, [/класс энергоэффективности/, /энергетический класс для sdr/, /класс энергии для hdr/i]],
[/энергопотребление.*ожидания|потребление в режиме ожидания|потребление энергии в режиме ожидания/, [/энергопотребление \(в режиме ожидания\)/, /потребление в режиме ожидания/, /потребление энергии в режиме ожидания/i]],
[/потребляемая мощность|энергопотребление.*макс/, [/энергопотребление \(макс\)/, /потребляемая мощность \(типичное/, /^питание$/, /сетевое питание/i]],
[/потребляемая мощность sdr|потребляемая мощность.*hdr/, [/потребляемая мощность sdr/i, /потребляемая мощность в режиме hdr/i]],
[/выключенном режиме|выключенном состоянии/, [/выключенном режиме/i, /off mode/i]],
[/режим ожидания в сети/, [/режим ожидания в сети/i]],
[/годовое энергопотребление/, [/годовое энергопотребление/i]],
[/датчик освещенности/, [/датчик освещенности/]],
[/экономичный режим|автоэкономии|функции энергосбережения|^эко$/, [/функция автоэкономии/i, /функции энергосбережения/i]],
[/автовыключение питания|таймер автоотключения/, [/автовыключение питания/i]],
[/^режим монитор$|^режим персональный$|домашний кинотеатр|режим «кино»/, [/режим изображения/i, /режим просмотра/i]],
[/габариты.*упаковк|размеры.*упаковк|упаковочная коробка/, [/размеры в упаковке/, /размер в упаковке/, /упаковочная коробка/i]],
[/габариты.*с подставкой|размеры.*с подставкой|телевизор с подставкой/, [/размеры с подставкой/, /размер с подставкой/, /телевизор с подставкой/i]],
[/габариты.*без подставки|размер.*без подставки|телевизор без подставки/, [/размер без подставки/, /телевизор без подставки/i]],
[/vesa|настенного крепления/, [/спецификации vesa/i, /крепление стандарта vesa/, /совместимость с настенным креплением/i]],
[/вес без подставки/, [/вес без подставки/, /вес телевизора без подставки/i]],
[/вес с подставкой/, [/вес с подставкой/, /вес телевизора с подставкой/i]],
[/вес в упаковке|вес, включая упаковку/, [/вес в упаковке/, /вес, включая упаковку/i]],
[/комплектация|в комплект входят/, [/в комплект входят аксессуары/i, /комплектация/i]],
[/крепления без зазора/, [/крепления без зазора/i]],
[/опциональных подставок/, [/опциональных подставок/i]],
[/дополнительных рамок/, [/дополнительных рамок/i]],
[/full motion slim|тонким.*кронштейном/, [/full motion slim/i]],
[/slimfit cam/, [/slimfit cam/i]],
[/zigbee|thread/, [/zigbee/i]],
[/форматы воспроизведения видео/, [/форматы воспроизведения видео/i]],
[/форматы воспроизведения музыки/, [/форматы воспроизведения музыки/i]],
[/форматов субтитров/, [/форматов субтитров/i]],
[/форматы воспроизведения изображений/, [/форматы воспроизведения изображений/i]],
[/субтитры/, [/поддержка субтитров/i]],
[/функции ambilight/, [/функции ambilight/i]],
[/версия ambilight|версия с подсветкой/, [/версия с подсветкой ambilight/i]],
[/режим «картина»/, [/режим «картина»/i]],
[/магазин искусства/, [/магазин искусства/i]],
[/датчик движения/, [/датчик движения/i]],
[/высокий контраст/, [/высокий контраст/]],
[/оттенки серого/, [/оттенки серого/i]],
[/инверсия цветов/, [/инверсия цвет/i]],
[/голосовой гид|голосовое описание/, [/голосовой гид/i]],
[/доступ к специальным возможностям/, [/доступ к специальным возможностям/i]],
[/пульт.*magic remote/, [/magic remote/i, /тип пульта/i]],
[/connect ?share/, [/connect ?share/i]],
[/клавиатур|мышь|контроллер/, [/клавиатур/i, /keyboard/i]],
[/ipv6/, [/ipv6/i]],
[/устройствами других производителей/, [/других производителей/i]],
[/smart control/, [/smart control/i]],
[/hfr|увеличенная частота кадров/, [/hfr/i, /частота кадров/i]],
[/hdr-ремастеринг|ии hdr-ремастеринг/, [/hdr ремастеринг/i, /ии hdr-ремастеринг/i]],
[/быстрое переключение между источниками/, [/быстрое переключение между источниками/i]],
[/режимы изображений/, [/режимы изображений/i]],
[/miracast|screen ?share|дублирование экрана/, [/screen mirroring/i, /miracast/i, /дублирование/i]],
[/звук тв в мобильное|вывод тв звука/, [/вывод тв звука/i, /sound mirroring/i]],
[/блок питания|сетевое питание/, [/блок питания/, /сетевое питание/i]]
];
function pickOfficial(ourName, off) {
const n = norm(ourName), keys = Object.keys(off);
for (const [ore, offs] of RULES) {
if (!ore.test(n)) continue;
for (const re of offs) { const hit = keys.find(k => re.test(norm(k))); if (hit) return { key: hit, val: off[hit] }; }
}
const ex = keys.find(k => norm(k) === n); if (ex) return { key: ex, val: off[ex] };
let best = null, bs = 0; const A = tokens(ourName);
keys.forEach(k => {
const kn = norm(k); let s = 0;
if (kn.includes(n) || n.includes(kn)) s = 60;
else { const B = tokens(k); s = A.filter(t => B.some(u => u === t || u.startsWith(t) || t.startsWith(u))).length * 12; }
if (tagMatch(ourName, k)) s += 25;
if (s > bs) { bs = s; best = k; }
});
return best && bs >= 30 ? { key: best, val: off[best] } : null;
}
function kindOf(name, val) {
const n = norm(name);
if (/разрешение/.test(n) && nums(val).length >= 2) return 'res';
if (/габарит|размеры|ш\s*[xх]\s*в/.test(n)) return 'dims';
if (/диагональ|размер экрана/.test(n)) return 'diag';
if (/вес/.test(n)) return 'num';
if (/высота|ширина|глубина/.test(n)) return 'len';
if (/мощность|энергопотребление|потребление/.test(n)) return 'power';
if (/количество|частота|яркость|угол|объем|объём|шт/.test(n)) return 'num';
return 'text';
}
function valuesMatch(name, oursVal, offVal) {
const a = clean(oursVal), b = clean(offVal);
if (!a || !b) return null;
if (isYes(a) && isYes(b)) return true;
if (isNo(a) && isNo(b)) return true;
if ((isYes(a) && isNo(b)) || (isNo(a) && isYes(b))) return false;
const k = kindOf(name, a);
if (k === 'res') {
const A = nums(a).filter(x => x >= 480), B = nums(b).filter(x => x >= 480);
if (A.length >= 2 && B.length >= 2) return A.every(x => B.some(y => Math.abs(x - y) <= 2));
}
if (k === 'dims') {
const A = nums(a).map(x => x >= 300 ? x / 10 : x), B = nums(b).map(x => x >= 300 ? x / 10 : x);
if (A.length < 3 || B.length < 3) return null;
return A.slice(0, 3).every((x, i) => Math.abs(x - B[i]) <= 2);
}
if (k === 'diag') {
const A = nums(a), B = nums(b);
if (!A.length || !B.length) return null;
return A.some(x => B.some(y => Math.abs(x - y) <= 1 || Math.abs(x * 2.54 - y) <= 3 || Math.abs(x - y * 2.54) <= 3));
}
if (k === 'power') {
const x = num1(a), y = num1(b);
if (x == null || y == null) return null;
if (x < 50 && y >= 100) return Math.abs(x * 1000 - y) <= Math.max(20, y * .05);
if (y < 50 && x >= 100) return Math.abs(x - y * 1000) <= Math.max(20, x * .05);
return Math.abs(x - y) <= Math.max(1, Math.max(x, y) * .05);
}
if (k === 'num' || k === 'len') {
const A = nums(a), B = nums(b);
if (A.length && B.length) return A.some(x => B.some(y => Math.abs(x - y) <= (k === 'len' ? 2 : .5)));
}
if (tagMatch(a, b)) return true;
const na = norm(a), nb = norm(b), tb = norm(trText(b) || b);
if (na === nb || na === tb) return true;
if ((na.includes(nb) || nb.includes(na)) && Math.min(na.length, nb.length) >= 4) return true;
if (itemSimilar(a, b) || itemSimilar(a, trText(b) || b)) return true;
return false;
}
function compareField(name, val, off, entries) {
const parts = String(val).split(/;\s*|\n/).map(clean).filter(x => x.length > 1);
if (parts.length > 1) {
const marks = parts.map(t => {
const ok = entries.some(e => tagMatch(t, e.text) || itemSimilar(t, e.text) || (norm(t).length > 3 && e.text.includes(norm(t))));
return { text: t, ok };
});
const passed = marks.filter(m => m.ok).length;
const hitKeys = entries.filter(e => marks.some(m => m.ok && (tagMatch(m.text, e.text) || itemSimilar(m.text, e.text) || e.text.includes(norm(m.text))))).slice(0, 6).map(e => e.key);
return { name, ours: val, offKey: hitKeys.join(' + '), off: hitKeys.map(k => k + ': ' + off[k]).join('\n'), status: passed === marks.length ? 'ok' : passed ? 'partial' : 'diff', notes: ['пункты сверены по всем полям оф. сайта'], items: marks };
}
const hit = pickOfficial(name, off);
if (!hit) return { name, ours: val, offKey: '', off: '', status: 'only_ours', notes: ['оф. сайт не публикует подходящее поле'], items: null };
const notes = ['оф. поле: ' + hit.key];
const r = valuesMatch(name, val, hit.val);
if (r === null) {
const offHas = !isNo(hit.val) && clean(hit.val) !== '';
return { name, ours: val, offKey: hit.key, off: hit.val, status: (!isNo(val)) === offHas ? 'ok' : 'diff', notes: notes.concat(['сравнение по наличию признака']), items: null };
}
return { name, ours: val, offKey: hit.key, off: hit.val, status: r ? 'ok' : 'diff', notes, items: null };
}
function buildRows(ours, off) {
const entries = Object.entries(off).map(([key, val]) => ({ key, val, text: norm(key + ' ' + val) }));
const rows = [];
Object.keys(ours).forEach(n => {
if (SKIP.test(n)) return;
if (/^[A-ZА-ЯЁ0-9 \/&\-]{8,}$/.test(n)) return;
rows.push(compareField(n, ours[n], off, entries));
});
return rows;
}

/* ==================== UI ==================== */
GM_addStyle(`
#pt-root{position:fixed;inset:0;z-index:2147483640;pointer-events:none;color:#dff4f6;font-family:'Segoe UI',system-ui,Arial,sans-serif;font-size:13px;line-height:1.45}
:where(#pt-root *){box-sizing:border-box;margin:0;padding:0;font-family:inherit;line-height:inherit}
#pt-toggle{pointer-events:auto;position:fixed;right:18px;bottom:18px;display:flex;align-items:center;gap:10px;background:linear-gradient(135deg,#0d2530,#0a1e26);border:1px solid #1b4152;color:#dff4f6;padding:11px 18px;border-radius:999px;cursor:pointer;font-size:13px;font-weight:700;box-shadow:0 8px 28px rgba(0,0,0,.5)}
#pt-toggle .led{width:9px;height:9px;border-radius:50%;background:#4d7482}
#pt-toggle.ok .led{background:#3ddc84}#pt-toggle.diff .led{background:#ff5d5d}#pt-toggle.miss .led{background:#ffb020}#pt-toggle.wait .led{background:#ffb020;animation:ptp 1s infinite}
@keyframes ptp{50%{opacity:.3}}
#pt-panel{pointer-events:auto;position:fixed;right:16px;bottom:70px;width:min(790px,calc(100vw - 24px));max-height:min(88vh,880px);display:none;flex-direction:column;background:linear-gradient(180deg,#0a1e26,#06141a);border:1px solid #1b4152;border-radius:18px;overflow:hidden;box-shadow:0 30px 80px rgba(0,0,0,.6)}
#pt-panel.open{display:flex}
#pt-head{display:flex;align-items:center;gap:9px;padding:13px 15px;border-bottom:1px solid #1b4152;flex-wrap:wrap;background:linear-gradient(90deg,rgba(0,194,199,.14),transparent 70%)}
#pt-head .logo{width:32px;height:32px;border-radius:9px;background:linear-gradient(135deg,#00c2c7,#007a8a);display:flex;align-items:center;justify-content:center;font-weight:900;color:#04222b;font-size:12px}
#pt-head b{font-size:13px;letter-spacing:.05em;text-transform:uppercase}
#pt-head .ver{font-size:10px;color:#7fa8b3;border:1px solid #1b4152;padding:3px 8px;border-radius:999px}
#pt-head .st{margin-left:auto;font-size:11px;font-weight:700;padding:5px 11px;border-radius:999px;border:1px solid #1b4152;color:#7fa8b3}
#pt-head .st.ok{color:#3ddc84;border-color:#3ddc84}#pt-head .st.diff{color:#ff5d5d;border-color:#ff5d5d}#pt-head .st.miss{color:#ffb020;border-color:#ffb020}
.pt-hbtn{background:#0d2530;border:1px solid #1b4152;color:#7fa8b3;border-radius:999px;padding:6px 12px;font-size:11px;font-weight:700;cursor:pointer}
.pt-hbtn.on{color:#04222b;background:#00c2c7;border-color:#00c2c7}
#pt-close{background:#0d2530;border:1px solid #1b4152;color:#7fa8b3;width:32px;height:32px;border-radius:9px;cursor:pointer;font-size:14px}
#pt-body{overflow-y:auto;padding:16px;flex:1}
#pt-body::-webkit-scrollbar,.pt-scroll::-webkit-scrollbar{width:10px}
#pt-body::-webkit-scrollbar-track,.pt-scroll::-webkit-scrollbar-track{background:#06141a}
#pt-body::-webkit-scrollbar-thumb,.pt-scroll::-webkit-scrollbar-thumb{background:linear-gradient(#00c2c7,#007a8a);border-radius:99px;border:2px solid #06141a}
.pt-meta{font-size:11.5px;color:#7fa8b3;margin-bottom:10px}.pt-meta b{color:#dff4f6}
.pt-meta a{color:#38e1ff;text-decoration:none}
.pt-chips{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:12px}
.pt-chip{display:inline-flex;gap:6px;font-size:11px;font-weight:700;padding:7px 13px;border-radius:999px;background:#0d2530;border:1px solid #1b4152;color:#9fc3cd}
.pt-chip.diff{background:rgba(255,93,93,.14);border-color:rgba(255,93,93,.55);color:#ff9d9d}
.pt-chip.ok{background:rgba(61,220,132,.12);border-color:rgba(61,220,132,.5);color:#8ce8b4}
.pt-chip.partial{background:rgba(255,176,32,.12);border-color:rgba(255,176,32,.5);color:#ffd58a}
.pt-src{border:1px solid #1b4152;border-radius:14px;overflow:hidden;margin-bottom:14px;background:rgba(6,20,26,.5)}
.pt-src-head{background:linear-gradient(90deg,#11303c,#0d2530);padding:12px 15px;font-size:12px;font-weight:700;display:flex;justify-content:space-between;gap:10px;align-items:center;border-bottom:1px solid #1b4152;cursor:pointer}
.pt-src-head a{color:#38e1ff;font-size:10.5px;text-decoration:none;padding:4px 9px;border:1px solid rgba(56,225,255,.3);border-radius:999px}
.pt-table{width:100%;border-collapse:collapse;font-size:11.5px}
.pt-table th{background:#0d2530;color:#7fa8b3;text-align:left;padding:9px 12px;font-size:10px;text-transform:uppercase}
.pt-table td{padding:10px 12px;border-top:1px solid #11303c;vertical-align:top;word-break:break-word}
.pt-table tr.diff td{background:rgba(255,93,93,.07)}.pt-table tr.partial td{background:rgba(255,176,32,.06)}
.pt-table td.f{color:#fff;font-weight:600;width:26%}
.pt-off-tr{display:block;white-space:pre-line}.pt-off-orig{display:block;color:#5f8794;font-size:10px;margin-top:4px;font-style:italic}
.pt-show{background:#0d2530;border:1px solid #1b4152;border-radius:9px;padding:6px 10px;cursor:pointer;font-size:12px}
.pt-show.diff{color:#ff5d5d;border-color:rgba(255,93,93,.5)}.pt-show.partial{color:#ffb020;border-color:rgba(255,176,32,.5)}.pt-show.ok{color:#3ddc84;border-color:rgba(61,220,132,.5)}
.pt-empty{padding:20px 16px;text-align:center;color:#8ce8b4;font-size:12px}
.pt-warn{background:rgba(255,176,32,.1);border:1px solid rgba(255,176,32,.4);border-radius:10px;padding:12px 14px;font-size:11.5px;color:#ffd58a;margin-bottom:12px}
.pt-log{font-family:ui-monospace,Consolas,monospace;font-size:10px;color:#5f8794;white-space:pre-line;padding:10px 14px;max-height:220px;overflow:auto}
.pt-btn{display:inline-flex;gap:7px;background:linear-gradient(135deg,#00c2c7,#0090a0);color:#04222b;border:0;border-radius:10px;padding:10px 17px;font-size:12px;font-weight:800;cursor:pointer}
.pt-btn.ghost{background:#0d2530;color:#dff4f6;border:1px solid #1b4152}
.pt-actions{display:flex;gap:9px;flex-wrap:wrap;margin-top:10px}
.pt-urlrow{display:flex;gap:8px;margin-bottom:12px}
.pt-urlrow input{flex:1;background:#06141a;border:1px solid #1b4152;color:#dff4f6;border-radius:9px;padding:8px 10px;font-size:11.5px}
.pt-pop{position:fixed;z-index:2147483647;width:min(470px,calc(100vw - 24px));background:#0d2530;border:1px solid #1b4152;border-radius:14px;box-shadow:0 16px 40px rgba(0,0,0,.55);padding:16px;font-size:12px;max-height:84vh;overflow-y:auto;color:#9fc3cd}
.pt-pop b{color:#dff4f6}
.pt-pop .lbl{color:#7fa8b3;font-size:10px;text-transform:uppercase;margin-top:11px;font-weight:700}
.pt-pop .val{margin-top:5px;padding:9px 11px;background:#06141a;border-radius:8px;border-left:3px solid #4d7482;word-break:break-word;white-space:pre-line;color:#dff4f6}
.pt-pop .val.off{border-left-color:#00c2c7}.pt-pop .val.tr{border-left-color:#38e1ff}
.pt-pop .verdict{margin-top:13px;padding:11px 12px;border-radius:10px;font-size:11.5px}
.pt-pop .verdict.ok{background:rgba(61,220,132,.12);color:#8ce8b4}.pt-pop .verdict.diff{background:rgba(255,93,93,.12);color:#ff9d9d}
.pt-pop .verdict.partial{background:rgba(255,176,32,.12);color:#ffd58a}.pt-pop .verdict.only_ours{background:rgba(127,168,179,.1);color:#9fc3cd}
.pt-pop .note{color:#7fa8b3;font-size:10.5px;margin-top:6px}
.pt-pop .act{display:flex;gap:7px;margin-top:14px;flex-wrap:wrap}
.pt-pop button{font-size:11px;padding:7px 12px;border-radius:8px;border:1px solid #1b4152;background:#00c2c7;color:#04222b;cursor:pointer;font-weight:700}
.pt-pop button.sec{background:#06141a;color:#dff4f6}
.pt-li{margin:3px 0;padding:5px 8px;border-radius:5px;font-size:11.5px;font-weight:600}
.pt-li-ok{background:rgba(61,220,132,.18);color:#b6f2d2;border-left:3px solid #3ddc84}
.pt-li-diff{background:rgba(255,93,93,.18);color:#ffc4c4;border-left:3px solid #ff5d5d}
.pt-inline{display:inline-flex;align-items:center;gap:5px;margin-left:8px;padding:3px 10px;border-radius:999px;font-size:10px;font-weight:700;cursor:pointer;border:1px solid;vertical-align:middle;background:#fff}
.pt-st-ok{color:#15803d;border-color:#bbf7d0;background:#f0fdf4}
.pt-st-diff{color:#b91c1c;border-color:#fecaca;background:#fef2f2}
.pt-st-partial{color:#b45309;border-color:#fde68a;background:#fffbeb}
/* v3.2.0: строки значения перекрашиваются ВНУТРИ ячейки — сетка сайта не ломается */
.pt-row-ok .props-list__item-value:last-child,.pt-row-ok td:last-child{background:rgba(21,128,61,.07)!important;box-shadow:inset 3px 0 0 #22c55e}
.pt-row-diff .props-list__item-value:last-child,.pt-row-diff td:last-child{background:rgba(185,28,28,.07)!important;box-shadow:inset 3px 0 0 #ef4444}
.pt-row-partial .props-list__item-value:last-child,.pt-row-partial td:last-child{background:rgba(180,83,9,.07)!important;box-shadow:inset 3px 0 0 #f59e0b}
.pt-line{display:block;margin:2px 0;padding:3px 8px;border-radius:6px;font-size:12px;font-weight:600;line-height:1.35}
.pt-line-ok{background:#e6f6ec!important;color:#0b5c33!important;border-left:3px solid #16a34a}
.pt-line-diff{background:#fbdcdc!important;color:#8f1410!important;border-left:3px solid #dc2626}
.pt-cell-ok{background:rgba(21,128,61,.07)!important;box-shadow:inset 3px 0 0 #22c55e}
.pt-cell-diff{background:rgba(185,28,28,.07)!important;box-shadow:inset 3px 0 0 #ef4444}
.pt-cell-partial{background:rgba(180,83,9,.07)!important;box-shadow:inset 3px 0 0 #f59e0b}
#pt-toast{pointer-events:auto;position:fixed;left:50%;bottom:26px;transform:translateX(-50%) translateY(16px);background:#0d2530;border:1px solid #00c2c7;color:#dff4f6;padding:12px 20px;border-radius:12px;font-size:13px;font-weight:600;opacity:0;visibility:hidden;transition:.25s;z-index:2147483647}
#pt-toast.show{opacity:1;visibility:visible;transform:translateX(-50%)}
`);
const root = document.createElement('div');
root.id = 'pt-root';
root.innerHTML = '<button id="pt-toggle"><span class="led"></span><span id="pt-ttxt">Сверка TV v' + VER + '</span></button>' +
'<div id="pt-panel"><div id="pt-head"><div class="logo">TV</div><b>Philips-TV&nbsp;Сверка</b><span class="ver">v' + VER + '</span>' +
'<button id="pt-run" class="pt-hbtn on">Запустить</button><button id="pt-tr" class="pt-hbtn">Перевод</button><button id="pt-reader" class="pt-hbtn">Reader</button>' +
'<span class="st" id="pt-st">idle</span><button id="pt-close">✕</button></div><div id="pt-body"></div></div><div id="pt-toast"></div>';
document.body.appendChild(root);
const $ = id => document.getElementById(id);
const body = $('pt-body');
let last = null, pops = [], toastT = null, manualUrl = GM_getValue('pt_manual_url', '');
$('pt-tr').classList.toggle('on', showTr);
$('pt-reader').classList.toggle('on', useReader);
$('pt-run').onclick = () => { last = null; LOG.length = 0; runNow(); };
$('pt-toggle').onclick = () => $('pt-panel').classList.toggle('open');
$('pt-close').onclick = () => $('pt-panel').classList.remove('open');
$('pt-tr').onclick = () => { showTr = !showTr; GM_setValue('pt_tr', showTr); $('pt-tr').classList.toggle('on', showTr); if (last) render(); };
$('pt-reader').onclick = () => { useReader = !useReader; GM_setValue('pt_reader', useReader); $('pt-reader').classList.toggle('on', useReader); toast(useReader ? 'Reader включён' : 'Reader выключен'); };
function toast(m) { const t = $('pt-toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 3000); }
function setSt(c, t) { $('pt-st').className = 'st ' + c; $('pt-st').textContent = t; $('pt-toggle').className = c; $('pt-ttxt').textContent = t; }
function setBody(h) { body.innerHTML = h; }
function closePop() { document.querySelectorAll('.pt-pop').forEach(n => n.remove()); }
const stTitle = s => s === 'diff' ? 'Расхождение' : s === 'ok' ? 'Совпадает' : s === 'partial' ? 'Частичное совпадение' : 'Только у нас';
const stIcon = s => s === 'diff' ? '❌' : s === 'ok' ? '✔️' : s === 'partial' ? '⚠️' : '❕';
function marksHtml(items) { return (items || []).map(m => '<div class="pt-li ' + (m.ok ? 'pt-li-ok' : 'pt-li-diff') + '">' + (m.ok ? '✅' : '❌') + ' ' + esc(m.text) + '</div>').join(''); }
function makeInline(rec) {
const b = document.createElement('button'); b.type = 'button';
b.className = 'pt-inline pt-st-' + (rec.status === 'only_ours' ? 'partial' : rec.status);
b.textContent = stIcon(rec.status) + ' оф.'; b.title = stTitle(rec.status);
b.onclick = e => { e.preventDefault(); e.stopPropagation(); showPop(b, rec); };
return b;
}
function showPop(anchor, rec) {
closePop();
const p = document.createElement('div'); p.className = 'pt-pop pt-scroll';
const orig = rec.off || '—', tr = trText(orig);
let hint = '';
if (rec.status === 'diff') hint = '<br>На оф. сайте: <b>' + esc(tr || orig) + '</b>';
else if (rec.status === 'partial') hint = '<br>Часть пунктов не подтверждена оф. сайтом.';
else if (rec.status === 'only_ours') hint = '<br>Оф. сайт не публикует это поле.';
p.innerHTML = '<b>' + esc(rec.name) + '</b>' + (rec.offKey ? ' <span style="color:#7fa8b3;font-size:10px">↔ ' + esc(rec.offKey) + '</span>' : '') +
'<div class="lbl">У нас</div><div class="val">' + (rec.items ? marksHtml(rec.items) : esc(rec.ours || '—')) + '</div>' +
'<div class="lbl">Оф. — оригинал</div><div class="val off">' + esc(orig) + '</div>' +
(tr ? '<div class="lbl">Оф. — перевод</div><div class="val tr">' + esc(tr) + '</div>' : '') +
'<div class="verdict ' + rec.status + '"><b>' + stTitle(rec.status) + '</b>' + hint + '</div>' +
(rec.notes || []).map(n => '<div class="note">' + esc(n) + '</div>').join('') +
'<div class="act"><button class="cp">Копировать оригинал</button>' + (tr ? '<button class="cptr">Копировать перевод</button>' : '') + '<button class="sec cl">Закрыть</button></div>';
document.body.appendChild(p);
const r = anchor.getBoundingClientRect();
let left = r.left, top = r.bottom + 8;
if (top + 360 > innerHeight) top = Math.max(10, r.top - 370);
if (left + 480 > innerWidth) left = innerWidth - 490;
p.style.left = Math.max(10, left) + 'px'; p.style.top = Math.max(10, top) + 'px';
p.querySelector('.cp').onclick = () => { copyText(orig); p.querySelector('.cp').textContent = 'Скопировано ✓'; };
const ct = p.querySelector('.cptr'); if (ct) ct.onclick = () => { copyText(tr); ct.textContent = 'Скопировано ✓'; };
p.querySelector('.cl').onclick = closePop;
}
document.addEventListener('click', e => { if (!e.target.closest('.pt-pop,.pt-show,.pt-inline')) closePop(); });
window.addEventListener('keydown', e => { if (e.key === 'Escape') closePop(); });
function offCell(rec) {
const orig = rec.off || '—', tr = trText(orig);
return showTr && tr && tr !== orig ? '<span class="pt-off-tr">' + esc(tr) + '</span><span class="pt-off-orig">' + esc(orig) + '</span>' : '<span class="pt-off-tr">' + esc(orig) + '</span>';
}
function tableHtml(rows, all) {
const list = all ? rows : rows.filter(r => r.status !== 'ok');
if (!list.length) return '<div class="pt-empty">Расхождений не найдено ✔</div>';
return '<table class="pt-table"><thead><tr><th>Поле</th><th>У нас</th><th>Оф. сайт</th><th></th></tr></thead><tbody>' +
list.map(r => { const i = pops.length; pops.push(r);
return '<tr class="' + r.status + '"><td class="f">' + esc(r.name) + '</td><td>' + (r.items ? marksHtml(r.items) : esc(r.ours || '—')) + '</td><td>' + offCell(r) + '</td><td><button class="pt-show ' + r.status + '" data-pop="' + i + '">' + stIcon(r.status) + '</button></td></tr>'; }).join('') + '</tbody></table>';
}
function chips(rows) {
const d = rows.filter(r => r.status === 'diff').length, p = rows.filter(r => r.status === 'partial').length,
o = rows.filter(r => r.status === 'ok').length, n = rows.filter(r => r.status === 'only_ours').length;
return '<div class="pt-chips"><span class="pt-chip diff">расхожд. ' + d + '</span><span class="pt-chip partial">частично ' + p + '</span><span class="pt-chip ok">совпало ' + o + '</span><span class="pt-chip">только у нас ' + n + '</span><span class="pt-chip">полей ' + rows.length + '</span></div>';
}
function urlRow() { return '<div class="pt-urlrow"><input id="pt-url" placeholder="URL оф. карточки — вставьте и нажмите OK (запомнится)" value="' + esc(manualUrl) + '"><button class="pt-btn ghost" id="pt-urlgo">OK</button></div>'; }
function render() {
if (!last) return;
pops = [];
const R = last, off = R.official;
setBody('<div class="pt-meta"><b>' + esc(R.title) + '</b></div>' +
'<div class="pt-meta">Бренд: <b>' + esc((BRAND_CFG[R.brand] || {}).title || R.brand || '—') + '</b> · модель: <b>' + esc(R.model || '—') + '</b> · наших полей: ' + R.nOurs + '</div>' + urlRow() +
'<div class="pt-src"><div class="pt-src-head"><span>' + esc((BRAND_CFG[R.brand] || {}).title || 'Оф. сайт') + (off && off.specs ? ' · полей оф.: ' + Object.keys(off.specs).length : '') + '</span>' + (off && off.url ? '<a href="' + esc(off.url) + '" target="_blank">открыть оф.</a>' : '') + '</div>' +
(off && off.ok ? '<div style="padding:13px 15px">' + chips(R.rows) + '</div>' + tableHtml(R.rows) +
'<div class="pt-src-head" data-c="all" style="border-top:1px solid #11303c"><span>Все поля</span><span>' + R.rows.length + '</span></div><div data-b="all" style="display:none">' + tableHtml(R.rows, true) + '</div>'
: '<div style="padding:12px 15px"><div class="pt-warn">' + esc((off && off.why) || 'нет данных') + '</div></div>') + '</div>' +
'<div class="pt-src"><div class="pt-src-head" data-c="log"><span>Лог поиска</span><span>' + LOG.length + '</span></div><div data-b="log" style="display:' + (off && !off.ok ? 'block' : 'none') + '"><div class="pt-log">' + esc(LOG.join('\n')) + '</div></div></div>' +
'<div class="pt-actions"><button class="pt-btn" id="pt-csv">Скачать CSV</button><button class="pt-btn ghost" id="pt-copylog">Копировать диагностику</button><button class="pt-btn ghost" id="pt-rerun">Перепроверить</button><button class="pt-btn ghost" id="pt-cache">Сброс кэша</button></div>');
const ug = $('pt-urlgo'); if (ug) ug.onclick = () => { manualUrl = $('pt-url').value.trim(); GM_setValue('pt_manual_url', manualUrl); last = null; LOG.length = 0; runNow(); };
$('pt-rerun').onclick = () => { last = null; LOG.length = 0; runNow(); };
$('pt-cache').onclick = () => { try { GM_deleteValue('pt3_off:' + R.brand + ':' + (manualUrl || R.model)); GM_deleteValue('pt3_url:' + R.brand + ':' + R.model); if (typeof GM_listValues === 'function') GM_listValues().filter(k => k.startsWith('pt3_raw:')).forEach(k => GM_deleteValue(k)); } catch (e) {} toast('Кэш сброшен'); last = null; LOG.length = 0; runNow(); };
$('pt-csv').onclick = exportCsv;
const cb=$('pt-copylog');if(cb)cb.onclick=()=>{copyText(diagnosticReport());toast('Диагностика скопирована');};
body.querySelectorAll('.pt-show[data-pop]').forEach(b => b.onclick = e => { e.preventDefault(); e.stopPropagation(); showPop(b, pops[+b.dataset.pop]); });
body.querySelectorAll('[data-c]').forEach(h => h.onclick = () => { const b = body.querySelector('[data-b="' + h.dataset.c + '"]'); b.style.display = b.style.display === 'none' ? 'block' : 'none'; });
}
function updateSt() {
if (!last) return;
const d = last.rows.filter(r => r.status === 'diff').length, p = last.rows.filter(r => r.status === 'partial').length;
const nf = last.official && !last.official.ok ? 1 : 0;
setSt(nf ? 'miss' : d ? 'diff' : p ? 'miss' : 'ok', nf ? 'не найдено' : d ? d + ' расхожд.' : p ? p + ' частич.' : 'Сверка: совпало');
}
/* ===== v3.2.0 подсветка: перекраска строк значения внутри ячейки ===== */
function paintLines(valEl, rec) {
if (!valEl || !rec.items || !rec.items.length) return;
valEl.innerHTML = rec.items.map(m => '<span class="pt-line ' + (m.ok ? 'pt-line-ok' : 'pt-line-diff') + '">' + (m.ok ? '✔ ' : '✕ ') + esc(m.text) + '</span>').join('');
}
function highlight(rows) {
const ROWS = '.props-list__item, .characteristics__row, .product-info__props tr, table.props tr';
document.querySelectorAll(ROWS).forEach(row => {
if (row.closest('#pt-root')) return;
row.classList.remove('pt-row-ok', 'pt-row-diff', 'pt-row-partial');
row.querySelectorAll('.pt-inline').forEach(n => n.remove());
});
document.querySelectorAll(ROWS).forEach(row => {
if (row.closest('#pt-root')) return;
const n = row.querySelector('.props-list__item-value:first-child, .characteristics__name, th, td:first-child');
if (!n) return;
const name = clean(textOf(n)).replace(/:$/, '');
const rec = rows.find(r => norm(r.name) === norm(name));
if (!rec || rec.status === 'only_ours') return;
row.classList.add('pt-row-' + rec.status);
const valEl = row.querySelector('.props-list__item-value:nth-child(2), .characteristics__property, td:last-child');
paintLines(valEl, rec);
n.appendChild(makeInline(rec));
});
}
const CMP_ROW = '.compare-table-block__row.js-compare-row, .compare-table__row, .compare-row';
const CMP_NAME = '.js-compare-cell-title, .compare-table__name, th';
const CMP_CELL = '.js-compare-cell:not(.js-compare-cell-title), .compare-table__value, td:not(:first-child)';
const CMP_CARD = '.comparison-card.comparison__items-card, .comparison-card, .compare-item';
function parseCompare() {
const cards = [...document.querySelectorAll(CMP_CARD)];
const products = cards.map(c => {
const a = c.querySelector('a[href*=".html"]') || c.querySelector('a[href]');
return { title: clean(textOf(c.querySelector('[class*="title"]') || a || c)), href: a ? a.href : '', specs: {} };
}).filter(p => p.title);
if (!products.length) return { products: [], rows: [] };
const rows = [];
document.querySelectorAll(CMP_ROW).forEach(r => {
const n = r.querySelector(CMP_NAME); if (!n) return;
const name = clean(textOf(n)).replace(/:$/, ''); if (!name) return;
const cells = [...r.querySelectorAll(CMP_CELL)].slice(0, products.length);
cells.forEach((c, i) => { const v = clean(textOf(c)); if (v && products[i].specs[name] == null) products[i].specs[name] = v; });
rows.push({ name, cells });
});
return { products, rows };
}
function highlightCompare(packs, parsed) {
document.querySelectorAll(CMP_CELL).forEach(c => { c.classList.remove('pt-cell-ok', 'pt-cell-diff', 'pt-cell-partial'); c.querySelectorAll('.pt-inline').forEach(n => n.remove()); });
(parsed.rows || []).forEach(pr => {
pr.cells.forEach((cell, i) => {
const pk = packs[i]; if (!pk) return;
const rec = pk.rows.find(r => norm(r.name) === norm(pr.name));
if (!rec || rec.status === 'only_ours') return;
cell.classList.add('pt-cell-' + rec.status);
paintLines(cell, rec);
cell.appendChild(makeInline(rec));
});
});
}
const csvEsc = v => '"' + String(v == null ? '' : v).replace(/[\r\n]+/g, ' / ').replace(/"/g, '""') + '"';
function exportCsv() {
if (!last) return toast('Нет данных');
const head = ['URL', 'Бренд', 'Модель', 'Поле', 'У нас', 'Оф. поле', 'Оф. оригинал', 'Оф. перевод', 'Статус', 'Заметки'];
const lines = [head.map(csvEsc).join(';')];
const exportRows = last.type === 'compare' ? (last.items || []).flatMap(it => (it.rows || []).map(r => ({ ...r, brand: it.brand, model: it.model, sourceUrl: it.href }))) : last.rows.map(r => ({ ...r, brand: last.brand, model: last.model, sourceUrl: location.href }));
exportRows.forEach(r => lines.push([r.sourceUrl || location.href, (BRAND_CFG[r.brand] || {}).title || '', r.model || '', r.name,
r.items ? r.items.map(m => (m.ok ? '✅' : '❌') + ' ' + m.text).join(' | ') : r.ours, r.offKey || '', r.off || '', trText(r.off || '') || '', stTitle(r.status), (r.notes || []).join(' | ')].map(csvEsc).join(';')));
const blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
a.download = 'philips-tv-spec-' + (last.model || 'report') + '.csv';
document.body.appendChild(a); a.click(); a.remove();
setTimeout(() => URL.revokeObjectURL(a.href), 5000);
toast('CSV скачан');
}
async function runNow() {
$('pt-panel').classList.add('open');
setSt('wait', 'читаю…');
if (/\/compare\//.test(location.pathname)) { await runCompare(); return; }
const ours = parseOurs(document);
const brand = detectBrand(ours.specs, ours.title, location.pathname + location.search);
const model = extractModel(brand, ours.title, location.pathname + location.search, ours.specs);
log('[START] title="'+ours.title+'" brand='+brand+' model='+model+' localFields='+Object.keys(ours.specs).length+' page='+location.href);
let nOurs = 0, official;
try {
log('[TRACE] runNow: after START');
nOurs = Object.keys(ours.specs).filter(k => !SKIP.test(k)).length;
log('[TRACE] runNow: after local field count='+nOurs);
setBody('<div class="pt-meta"><b>' + esc(ours.title) + '</b></div><div class="pt-meta">Бренд: <b>' + esc((BRAND_CFG[brand] || {}).title || 'не определён') + '</b> · модель: <b>' + esc(model || '—') + '</b> · наших полей: ' + nOurs + '</div>' + urlRow() + '<div class="pt-meta" id="pt-step">Поиск оф. карточки…</div>');
log('[TRACE] runNow: after setBody');
const ug = $('pt-urlgo'); if (ug) ug.onclick = () => { manualUrl = $('pt-url').value.trim(); GM_setValue('pt_manual_url', manualUrl); last = null; LOG.length = 0; runNow(); };
const step = m => { const e = $('pt-step'); if (e) e.textContent = m; };
if (!brand) official = { ok: false, why: 'бренд не определён — автоматический поиск остановлен' };
else if (!manualUrl && !model) official = { ok: false, why: 'модель не определена — автоматический поиск остановлен, чтобы не выбрать чужой телевизор' };
else {
log('[TRACE] runNow: before loadOfficial');
try {
official = await Promise.race([
loadOfficial(brand || 'samsung', model, manualUrl, step),
new Promise(res => setTimeout(() => res({ ok: false, why: 'таймаут поиска' }), OVERALL_MS))
]);
log('[TRACE] runNow: loadOfficial settled ok='+!!official.ok+' why='+(official.why||''));
log('[RESULT DETAIL] url='+(official.url||'')+' cacheHit='+(official._cacheHit===true)+' source='+(official._source||'unknown')+' cacheKey='+(official._cacheKey||'')+' fields='+Object.keys(official.specs||{}).length);
if (brand === 'philips') {
  const sample = Object.entries(official.specs || {}).slice(0,30).map(([k,v]) => k+'='+String(v).replace(/\\s+/g,' ').slice(0,180));
  log('[RESULT FIELDS] '+(sample.join(' || ') || '(no fields)').slice(0,5200));
}
} catch (e) {
log('[RUN ERROR] loadOfficial: '+String(e && e.stack || e));
official = { ok: false, why: String(e && e.message || e) };
}
}
const rows = official.ok ? buildRows(ours.specs, official.specs) : [];
if (official.ok) highlight(rows);
last = { title: ours.title, brand, model, rows, official, nOurs };
render(); updateSt();
log('[TRACE] runNow: finished');
} catch (e) {
log('[RUN ERROR] '+String(e && e.stack || e));
setSt('bad', 'ошибка выполнения');
last = { title: ours.title, brand, model, rows: [], official: { ok:false, why:String(e && e.message || e) }, nOurs };
try { render(); updateSt(); } catch (_) {}
}
}
async function runCompare() {
setBody('<div class="pt-meta">Читаю товары со страницы сравнения…</div>');
let parsed = { products: [], rows: [] };
for (let i = 0; i < 12; i++) { parsed = parseCompare(); if (parsed.products.length) break; await sleep(700); }
if (!parsed.products.length) { setBody('<div class="pt-warn">Товары для сравнения не найдены.</div>'); setSt('', 'Сверка TV'); return; }
const packs = [], items = [];
for (let i = 0; i < parsed.products.length; i++) {
const p = parsed.products[i];
const brand = detectBrand(p.specs, p.title, p.href);
const model = extractModel(brand, p.title, p.href, p.specs);
setBody('<div class="pt-meta">Товар ' + (i + 1) + '/' + parsed.products.length + ': <b>' + esc(model || p.title) + '</b>…</div>');
let official;
try { official = brand && model ? await loadOfficial(brand, model, '', null) : { ok: false, why: !brand ? 'бренд не определён' : 'модель не определена — поиск остановлен' }; }
catch (e) { official = { ok: false, why: String(e && e.message || e) }; }
const rows = official.ok ? buildRows(p.specs, official.specs) : [];
packs.push({ rows, official });
items.push({ title: p.title, href: p.href, brand, model, rows, official });
}
highlightCompare(packs, parsed);
last = { type: 'compare', items, rows: [], official: items[0] ? items[0].official : null, title: 'Сравнение', brand: '', model: '', nOurs: 0 };
/* для compare рисуem сводку */
pops = [];
let html = '';
items.forEach(it => {
html += '<div class="pt-meta" style="margin-top:8px"><b>' + esc(it.title) + '</b> · ' + esc((BRAND_CFG[it.brand] || {}).title || '?') + ' · ' + esc(it.model || '—') + '</div>' +
'<div class="pt-src"><div class="pt-src-head"><span>' + esc(it.model || '') + '</span>' + (it.official.url ? '<a href="' + esc(it.official.url) + '" target="_blank">оф.</a>' : '') + '</div>' +
(it.official.ok ? '<div style="padding:13px 15px">' + chips(it.rows) + '</div>' + tableHtml(it.rows) : '<div style="padding:12px 15px"><div class="pt-warn">' + esc(it.official.why || 'не найдено') + '</div></div>') + '</div>';
});
setBody(html + '<div class="pt-actions"><button class="pt-btn" id="pt-csv">Общий CSV</button><button class="pt-btn ghost" id="pt-rerun">Перепроверить</button></div>');
$('pt-csv').onclick = exportCsv;
$('pt-rerun').onclick = () => { last = null; LOG.length = 0; runNow(); };
body.querySelectorAll('.pt-show[data-pop]').forEach(b => b.onclick = e => { e.preventDefault(); e.stopPropagation(); showPop(b, pops[+b.dataset.pop]); });
const d = items.reduce((s, it) => s + it.rows.filter(r => r.status === 'diff').length, 0);
setSt(d ? 'diff' : 'ok', d ? d + ' расхожд.' : 'Сверка: совпало');
}
function init() {
if (!/philips-tv\.ru$/.test(location.hostname.replace(/^www\./, ''))) return;
try { GM_registerMenuCommand('Сверить с оф. сайтом бренда', runNow); } catch (e) {}
setSt('', 'Сверка TV v' + VER);
}
init();
})();
 && !/^\$L/.test(value)) value = philipsFlightResolve(value, rows, depth + 1);
if (value == null) return undefined;
// React Flight element tuples are ["$", type, key, props]; a ":props" path
// segment addresses tuple slot 3 rather than an array property.
if (part === 'props' && Array.isArray(value) && value[0] === '
if (typeof value === 'string' && value[0] === '$' && !/^\$L/.test(value)) return philipsFlightResolve(value, rows, depth + 1);
return value;
}
function philipsExpandFlight(value, rows, depth) {
depth = depth || 0;
if (depth > 18 || value == null) return value;
if (typeof value === 'string') {
const resolved = philipsFlightResolve(value, rows, 0);
return resolved === value ? value : philipsExpandFlight(resolved, rows, depth + 1);
}
if (Array.isArray(value)) return value.map(x => philipsExpandFlight(x, rows, depth + 1));
if (typeof value === 'object') {
const out = {};
Object.keys(value).forEach(k => { out[k] = philipsExpandFlight(value[k], rows, depth + 1); });
return out;
}
return value;
}
function philipsCollectFlightSpecs(root, into) {
let added = 0;
const seen = new Set();
const scalar = x => x == null ? '' : (typeof x === 'string' || typeof x === 'number' || typeof x === 'boolean') ? clean(String(x)) : Array.isArray(x) && x.every(y => y == null || ['string','number','boolean'].includes(typeof y)) ? clean(x.filter(y => y != null).join('; ')) : '';
const walk = (node, depth) => {
if (!node || typeof node !== 'object' || depth > 22 || seen.has(node)) return;
seen.add(node);
if (Array.isArray(node)) { node.forEach(x => walk(x, depth + 1)); return; }
for (const [k,val] of Object.entries(node)) {
if (OFF_SET.has(norm(k))) { const v = scalar(val); if (v && !(k in into)) { into[k] = v; added++; } }
}
const nameKeys = ['name','label','title','key','attributeName','specificationName','featureName'];
const valueKeys = ['value','val','text','attributeValue','specificationValue','featureValue','displayValue','values'];
let name = '';
for (const k of nameKeys) { const v = scalar(node[k]); if (v && OFF_SET.has(norm(v))) { name = v; break; } }
if (name) for (const k of valueKeys) { const v = scalar(node[k]); if (v && !(name in into)) { into[name] = v; added++; break; } }
Object.values(node).forEach(x => walk(x, depth + 1));
};
walk(root, 0);
return {added};
}
function grabNextFlight(doc, into) {
let chunks = 0, decodedBytes = 0, useful = 0;
const flightRows = {}, flightPayloads = [];
doc.querySelectorAll('script:not([src])').forEach(sc => {
const t = sc.textContent || '';
if (!/__next_f|TURBOPACK/.test(t)) return;
const re = /self\.__next_f\.push\(\[1,"((?:\\.|[^"\\])*)"\]\)/g;
let m;
while ((m = re.exec(t))) {
let payload = '';
try { payload = JSON.parse('"' + m[1] + '"'); } catch (e) { continue; }
chunks++; decodedBytes += payload.length; flightPayloads.push(payload);
const before = Object.keys(into).length;
// Parse Flight row boundaries before decoding the outer string: decoded row values may contain real newlines.
m[1].split(/(?<!\\)\\n/).forEach(encodedLine => {
const rm = /^([0-9a-f]+):(.*)$/i.exec(encodedLine);
if (!rm) return;
try {
const rowText = JSON.parse('"'+rm[2]+'"');
flightRows[rm[1].toLowerCase()] = JSON.parse(rowText);
} catch (e) {}
});
parseJsonFragments(payload, into);
const recovered = payload.replace(/\\u003c/gi,'<').replace(/\\u003e/gi,'>').replace(/\\u0026/gi,'&').replace(/\\u0022/gi,'"').replace(/\\u0027/gi,"'");
if (/<(?:html|body|main|section|div|table|dl|p|span)\b/i.test(recovered)) {
try {
const fd = new DOMParser().parseFromString(recovered, 'text/html');
const fp = parsePhilips(fd);
Object.keys(fp).forEach(k => { if (!(k in into)) into[k] = fp[k]; });
} catch (e) {}
}
const pairs = recovered.matchAll(/"([^"\\]{2,120})"\s*:\s*"([^"\\]{1,500})"/g);
for (const p of pairs) {
const k = clean(p[1]), v = clean(p[2]);
if (k && v && /spec|resolution|refresh|display|picture|audio|hdmi|usb|ambilight|power|weight|dimension|screen|tuner|connect|sound|energy|panel|video|processor/i.test(k) && !(k in into)) into[k] = v;
}
if (/specification|technicalSpec|technical-spec|Panel resolution|Native refresh rate|Picture\/Display|Tuner\/Reception/i.test(payload)) useful++;
if (/specification|technicalSpec|technical-spec|Panel resolution|Native refresh rate|Picture\/Display|Tuner\/Reception/i.test(payload)) {
const terms = [/technical[- ]specification/ig,/specification/ig,/Panel resolution/ig,/Native refresh rate/ig,/Picture\/Display/ig,/Tuner\/Reception/ig,/Ambilight/ig,/HDMI/ig];
const snippets = [];
for (const re2 of terms) { const mm = re2.exec(recovered); if (mm) { const at = mm.index; snippets.push(recovered.slice(Math.max(0,at-420),Math.min(recovered.length,at+1100)).replace(/\s+/g,' ')); } }
const rows = recovered.match(/.{0,180}(?:technicalSpec|technical-spec|specification|Panel resolution|Native refresh rate).{0,420}/ig) || [];
log('[FLIGHT SAMPLE] fieldsAdded=' + (Object.keys(into).length-before) + ' samples=' + snippets.length + ' rows=' + rows.length + ' ' + snippets.slice(0,5).join(' || ').slice(0,5200));
}
}
});
let refCount = 0, resolvedCount = 0, flightAdded = 0, refSamples = [];
for (const payload of flightPayloads) {
const refs = payload.match(/"[^"]+"\s*:\s*"(\$[0-9a-f]+(?::[A-Za-z0-9_$-]+)*)"/ig) || [];
for (const raw of refs) {
const rm = /"(?:[^"]+)"\s*:\s*"(\$[0-9a-f]+(?::[A-Za-z0-9_$-]+)*)"/i.exec(raw);
if (!rm) continue;
const ref = rm[1]; refCount++;
const resolved = philipsFlightResolve(ref, flightRows, 0);
if (resolved !== ref && resolved !== undefined) {
resolvedCount++;
if (refSamples.length < 5) refSamples.push(ref + ' => ' + (Array.isArray(resolved) ? 'array['+resolved.length+']' : typeof resolved === 'object' ? 'object{'+Object.keys(resolved).slice(0,12).join(',')+'}' : String(resolved).slice(0,100)));
flightAdded += philipsCollectFlightSpecs(philipsExpandFlight(resolved, flightRows, 0), into).added;
}
}
}
const row42 = flightRows['42'];
let specProbe = 'row42='+(!row42?'missing':Array.isArray(row42)?'array['+row42.length+']':'type='+typeof row42);
const part4 = Array.isArray(row42) ? row42[4] : undefined;
specProbe += ' part4='+(!part4?'empty':Array.isArray(part4)?'array['+part4.length+']':typeof part4==='object'?'object{'+Object.keys(part4).slice(0,12).join(',')+'}':String(part4).slice(0,140));
try {
const probe = philipsFlightResolve('$42:4:props:content:specification', flightRows, 0);
specProbe += ' spec='+(!probe?'empty':Array.isArray(probe)?'array['+probe.length+']':typeof probe==='object'?'object{'+Object.keys(probe).slice(0,20).join(',')+'}':String(probe).slice(0,120));
} catch(e) { specProbe += ' error='+String(e).slice(0,160); }
log('[FLIGHT SPEC REF] rows=' + Object.keys(flightRows).length + ' refs=' + refCount + ' resolved=' + resolvedCount + ' added=' + flightAdded + ' ' + specProbe + ' ' + refSamples.join(' || '));
return {chunks,decodedBytes,useful,rows:Object.keys(flightRows).length,refs:refCount,resolved:resolvedCount,fields:Object.keys(into).length};
}
function grabJson(doc, into) {
doc.querySelectorAll('script[type="application/ld+json"]').forEach(sc => { try { jsonPairs(JSON.parse(sc.textContent || 'null'), into); } catch (e) {} });
doc.querySelectorAll('script:not([src])').forEach(sc => {
const t = sc.textContent || '';
if (t.length < 300 || t.length > 5000000) return;
if (!/specification|technicalSpec|TPV_TVP|"features"|"attributes"|"specs"/i.test(t)) return;
parseJsonFragments(t,into);
});
}
function parseSamsung(doc) {
const s = {};
doc.querySelectorAll('.pdd32-product-spec__item').forEach(it => {
const g = clean(textOf(it.querySelector('.pdd32-product-spec__toggle-cta')));
it.querySelectorAll('li.pdd32-product-spec__content-item').forEach(li => {
const t = li.querySelector('.pdd32-product-spec__content-item-title');
const ds = li.querySelectorAll('.pdd32-product-spec__content-item-desc');
const v = [...ds].map(d => clean(textOf(d))).filter(Boolean).join('; ');
const n = t ? clean(textOf(t)) : g;
if (n && v && !(n in s)) s[n] = v;
});
});
doc.querySelectorAll('li[class*="pdd43-master-compare__feature-item--1"]').forEach(li => {
const n = clean(textOf(li.querySelector('[class*="feature-title-text"]')));
const v = clean(textOf(li.querySelector('[class*="feature-value"]')));
if (n && v && !(n in s)) s[n] = v;
});
return s;
}
function parseLG(doc) {
const s = {};
doc.querySelectorAll('.tech-spacs dl, dl').forEach(dl => {
const dt = dl.querySelector('dt'), dd = dl.querySelector('dd');
if (dt && dd) { const n = clean(textOf(dt)), v = clean(textOf(dd)); if (n && v && !(n in s)) s[n] = v; }
});
doc.querySelectorAll('table tr').forEach(tr => {
const c = tr.querySelectorAll('th,td');
if (c.length >= 2) { const n = clean(textOf(c[0])), v = clean(textOf(c[c.length - 1])); if (n && v && n.length < 90 && !(n in s)) s[n] = v; }
});
return s;
}
function parseTCL(doc) {
const s = {};
doc.querySelectorAll('.feature-item').forEach(it => {
const n = clean(textOf(it.querySelector('.feature-item-name')));
const v = clean(textOf(it.querySelector('.feature-item-value')));
if (n && v && !(n in s)) s[n] = v;
});
doc.querySelectorAll('[class*="spec"] [class*="item"], [class*="param"]').forEach(it => {
const n = it.querySelector('[class*="name"],[class*="title"],dt,th');
const v = it.querySelector('[class*="value"],[class*="desc"],dd,td');
if (n && v) { const a = clean(textOf(n)), b = clean(textOf(v)); if (a && b && a !== b && a.length < 90 && !(a in s)) s[a] = b; }
});
doc.querySelectorAll('table tr').forEach(tr => {
const c = tr.querySelectorAll('th,td');
if (c.length >= 2) { const n = clean(textOf(c[0])), v = clean(textOf(c[c.length - 1])); if (n && v && n.length < 90 && !(n in s)) s[n] = v; }
});
return s;
}
function parsePhilips(doc) {
const s = {};
doc.querySelectorAll('p[data-testid^="specification-section-item"]').forEach(p => {
const n = clean(textOf(p));
const box = p.nextElementSibling;
const v = box ? clean(textOf(box)) : '';
if (n && v && n !== v && !(n in s)) s[n] = v;
});
if (Object.keys(s).length < 8) {
doc.querySelectorAll('[data-testid^="specification-section-"]').forEach(sec => {
if (/-header$/.test(sec.getAttribute('data-testid') || '')) return;
const ps = [...sec.querySelectorAll('p')].map(p => clean(textOf(p))).filter(Boolean);
for (let i = 0; i < ps.length - 1; i++) {
const n = ps[i], v = ps[i + 1];
if (n && v && n !== v && n.length < 90 && !(n in s)) { s[n] = v; i++; }
}
});
}
doc.querySelectorAll('dt').forEach(dt => {
const dd = dt.nextElementSibling;
if (dd && dd.tagName === 'DD') { const n = clean(textOf(dt)), v = clean(textOf(dd)); if (n && v && !(n in s)) s[n] = v; }
});
// Philips regional pages may render specifications as ordinary tables or label/value blocks.
doc.querySelectorAll('table tr').forEach(tr => {
const cells = [...tr.querySelectorAll('th,td')].map(x => clean(textOf(x))).filter(Boolean);
if (cells.length >= 2) { const n = cells[0], v = cells.slice(1).join('; '); if (n.length < 120 && v && n !== v && !(n in s)) s[n] = v; }
});
doc.querySelectorAll('[class*="specification"], [class*="technical-spec"], [class*="specification-item"], [data-testid*="specification"]').forEach(el => {
const parts = [...el.querySelectorAll('p,span,div,dt,dd,th,td')].map(x => clean(textOf(x))).filter(Boolean);
if (parts.length >= 2) { const n = parts[0], v = parts.slice(1).join('; '); if (n.length < 120 && v && n !== v && !(n in s)) s[n] = v; }
});
return s;
}
const OFF_NAMES = ['размер экрана','диагональ экрана','диагональ экрана (дюймы)','диагональ экрана (в метрической системе)','разрешение','разрешение экрана','разрешение панели','частота обновления экрана','частота обновления','собственная частота обновления','переменная частота обновления','технология dlg','антибликовое покрытие','тип продукта','тип экрана','отображать','цветовой диапазон','управление подсветкой изображения','микро затемнение','микрозатемнение','процессор изображения','система обработки изображений','масштабирование изображения','hdr (расширенный динамический диапазон)','тип hdr','hdr 10+','hdr ремастеринг','ии hdr-ремастеринг','контрастность','угол обзора','усилитель контрастности','улучшение плавности передачи движения','улучшение динамического изображения','умная калибровка','авто калибровка','ии улучшение изображения','улучшение изображения','усилитель цвета','режим режиссер','filmmaker mode™','режим eyecomfort','динамическое отображение тонов','жанр контента (ии)','ai picture pro','qft (быстрая транспортировка кадров)','dolby atmos','звук, следующий за объектом','samsung q-symphony','вых. мощность звука (ср.кв.значение)','выходная мощность','выходная мощность (среднеквадратичная)','тип динамика','система динамиков','аудио','конфигурация динамиков','технология усиления голоса','алгоритм обработки голоса (clear voice pro)','функция адаптивная громкость','режим 360 аудио','управление звуком с ии','кодек','аудио кодек','направленность динамиков','одновременный аудио-выход','операционная система','операционная система (ос)','ос','веб-браузер','поддержка функции multi view','функция «мультивью» (multi view, два вида контента на экране)','поддержка apple airplay','работает с apple airplay','общий доступ к хранилищу','генеративные обои','karaoke микрофон','google cast','режим футбол','приложения для smarttv*','размер памяти (флэш-память)*','интерактивное телевидение','голосовой помощник*','панель управления игрой','поддержка tts','автовключение игрового режима (allm)','allm (режим низкой задержки)','улучшение изображения в играх','улучшение видимости темных сцен','игры с поддержкой переменной частоты обновления (vrr)','vrr (переменная смена кадров)','окружающий звук','ультраширокий обзор в игровом режиме','игровая панель','режим отображения карты мира для minecraft','технология freesync amd','freesync совместимость (amd)','g-sync совместимость (nvidia)','g-sync','оптимизация визуальных эффектов в hdr-играх','автоматический выбор ии настроек для игр','оптимизатор игр с ии','режим hgig','время отклика','цифровое телевещание','цифровое телевидение','аналоговый тюнер','аналоговый тв-прием','разъем для карточки ci','передача данных (data broadcasting)','поддержка приложения tv key','телетекст','телетекст (ttxt)','поддержка hevc','индикация уровня сигнала','электронный телегид','поддержка функции записи программ (pvr)','управление ip адресом','выбор языка','hdmi','hdmi-вход','количество hdmi-подключений','usb','usb-вход','количество usb-накопителей','порт ethernet (lan)','ethernet-вход','цифровой аудиовыход (оптический)','передача цифрового звука (spdif)','антенный вход (наземное/кабельное тв)','вход для антены/кабеля (rf)','сервисный разъем ( rs-232c )','ci слот','ci-слот','wi-fi','беспроводное соединение','поддержка bluetooth','bluetooth','anynet плюс (hdmi-cec)','simplink (hdmi cec)','easylink (hdmi-cec)','hdmi с каналом возврата звука','обратный звуковой канал (hdmi)','hdmi arc','функции hdmi 2.1','функции hdmi','внешний модуль для подключений','устройство беспроводной передачи данных (zero connect box)','дизайн','тип рамки','цвет передней панели','цвета телевидения','тип подставки','дизайн стенда','цвет подставки','режим «картина»','магазин искусства','датчик движения (в режиме «картина»)','блок питания','сетевое питание','питание','энергопотребление (макс.)','класс энергоэффективности','энергетический класс для sdr','энергопотребление (в режиме ожидания)','потребление в режиме ожидания (вт)','потребление энергии в режиме ожидания','потребляемая мощность (типичное значение)','годовое энергопотребление (eu стандарт)','автовыключение питания','функция автоэкономии энергопотребления','функции энергосбережения','датчик освещенности','размеры в упаковке (шxвxг)','размер в упаковке (шxвxг)','упаковочная коробка (ш x в x г)','размеры с подставкой (шxвxг)','размер с подставкой (шxвxг)','телевизор с подставкой (ш x в x г)','размер без подставки (шxвxг)','телевизор без подставки (ш x в x г)','подставка (основная) (шxг)','спецификации vesa','крепление стандарта vesa (шxв)','совместимость с настенным креплением','вес в упаковке','вес, включая упаковку.','вес с подставкой','вес телевизора с подставкой','вес без подставки','вес телевизора без подставки','поддержка крепления без зазора','поддержка опциональных подставок (y20 studio)','поддержка дополнительных рамок (the frame)','инструкция пользователя','совместимость с тонким настенным кронштейном full motion slim (y22)','сетевой кабель','поддержка slimfit cam','модуль zigbee / thread','функции ambilight','версия с подсветкой ambilight','форматы воспроизведения видео','форматы воспроизведения музыки','поддержка форматов субтитров','форматы воспроизведения изображений','улучшение звука','характеристики наушников','звуковой движок','hdmi макс. значение input rate','разрешение - частота обновления'];
const OFF_SET = new Set(OFF_NAMES.map(norm));
function parseReader(text) {
const s = {};
const raw = String(text || '').replace(/\r/g, '');
raw.split('\n').forEach(line => {
if (!/\|/.test(line) || /TURBOPACK|__next_f|globalThis|self\.|function\s*\(|webpack|sourceMappingURL/i.test(line)) return;
const c = line.split('|').map(x => clean(x.replace(/\*\*/g, ''))).filter(Boolean);
if (c.length >= 2 && c[0].length < 90 && !/^[-: ]+$/.test(c[0]) && !(c[0] in s) && (OFF_SET.has(norm(c[0])) || (c[0].length > 2 && c[0].length < 65 && !/[{};=<>()[\]]/.test(c[0])))) s[c[0]] = c.slice(1).join('; ');
});
const lines = raw.split('\n').map(l => clean(l.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/^[#>*\-\s]+/, '').replace(/\*\*/g, ''))).filter(Boolean);
for (let i = 0; i < lines.length; i++) {
const n = norm(lines[i]);
if (!OFF_SET.has(n) || lines[i].length > 90) continue;
for (let j = i + 1; j < Math.min(i + 4, lines.length); j++) {
const cand = lines[j];
if (OFF_SET.has(norm(cand))) break;
if (/^(image|img|!\[|http)/i.test(cand) || cand.length > 400) continue;
if (!(lines[i] in s)) s[lines[i]] = cand;
break;
}
}
return s;
}
async function extractSpecs(brand, page, url) {
const cfg = BRAND_CFG[brand];
let specs = {};
if(brand==='philips') log('[PARSE INPUT] via='+(page.via||'?')+' url='+(page.url||url)+' bytes='+(page.html||'').length);
const isHtml = /<html|<!doctype|<div|<p[\s>]/i.test(page.html.slice(0, 5000));
if (isHtml) {
const doc = new DOMParser().parseFromString(page.html, 'text/html');
specs = cfg.parse(doc);
const domCount=Object.keys(specs).length;
grabJson(doc, specs);
if(brand==='philips'){const nd=grabNextFlight(doc,specs);log('[NEXT FLIGHT] '+JSON.stringify(nd));}
if(brand==='philips'){const d=diagHtml(page.html);log('[PARSE DOM] DOM='+domCount+' after embedded JSON/Next='+Object.keys(specs).length+' title="'+d.title+'" selectors='+JSON.stringify(d.counts));}
if (brand === 'tcl' && Object.keys(specs).length < 8) {
const api = doc.querySelector('#product-spec-component[data-api]');
const p = api && api.getAttribute('data-api');
if (p) { const r = await gmFetch('https://www.tcl.com' + p, 20000); if (r.status === 200 && r.text) { try { jsonPairs(JSON.parse(r.text), specs); log('✓ TCL data-api'); } catch (e) {} } }
}
if (Object.keys(specs).length < cfg.minSpecs) {
const before=Object.keys(specs).length;
const rd = parseReader(visibleDocText(doc));
Object.keys(rd).forEach(k => { if (!(k in specs)) specs[k] = rd[k]; });
if(brand==='philips') log('[PARSE TEXT FALLBACK] before='+before+' found='+Object.keys(rd).length+' after='+Object.keys(specs).length+' fields='+Object.keys(rd).slice(0,15).join(' | '));
}
} else specs = parseReader(page.html);
if (Object.keys(specs).length < cfg.minSpecs && useReader && page.via !== 'reader') {
log('мало полей (' + Object.keys(specs).length + ') → reader+wait');
const hdr = { 'X-Return-Format': 'html', 'X-Timeout': '28' };
if (cfg.waitSel) hdr['X-Wait-For-Selector'] = cfg.waitSel;
const rr = await gmFetch(READER(url), 60000, hdr);
if(brand==='philips'){log('[READER HTTP] status='+rr.status+' bytes='+(rr.text||'').length);if(rr.text){const d=diagHtml(rr.text);log('[READER HTML] title="'+d.title+'" selectors='+JSON.stringify(d.counts));d.hints.forEach(h=>log('[READER hint] '+h));}}
if (rr.status === 200 && rr.text) {
let add = {};
if (/<html|<div|<p[\s>]/i.test(rr.text.slice(0, 4000))) { const d2 = new DOMParser().parseFromString(rr.text, 'text/html'); add = cfg.parse(d2); grabJson(d2, add); if(brand==='philips'){const nd2=grabNextFlight(d2,add);log('[READER NEXT FLIGHT] '+JSON.stringify(nd2));} }
const rd = parseReader((/<html|<body/i.test(rr.text) ? visibleDocText(new DOMParser().parseFromString(rr.text,'text/html')) : rr.text));
Object.keys(rd).forEach(k => { if (!(k in add)) add[k] = rd[k]; });
Object.keys(add).forEach(k => { if (!(k in specs)) specs[k] = add[k]; });
log('reader дал +' + Object.keys(add).length + '; итог=' + Object.keys(specs).length + '; поля=' + Object.keys(add).slice(0,30).join(' | '));
}
}
if (brand === 'philips' && Object.keys(specs).length < cfg.minSpecs) {
const alt = url.replace(/\/?$/, '') + '/specifications';
log('Philips: пробую /specifications');
const p2 = await getPage(alt, true, cfg.waitSel);
log('[ALT SPEC] url='+alt+' via='+(p2.via||'—')+' err='+!!p2.err+' 404='+!!p2.nf+' bytes='+(p2.html||'').length);
if (p2.html) {
const d3 = new DOMParser().parseFromString(p2.html, 'text/html');
const a3 = parsePhilips(d3); grabJson(d3, a3);
Object.keys(a3).forEach(k => { if (!(k in specs)) specs[k] = a3[k]; });
log('[ALT SPEC PARSE] fields='+Object.keys(a3).length+' '+Object.keys(a3).slice(0,25).join(' | ')+'; total='+Object.keys(specs).length);
} else log('[ALT SPEC] no HTML returned');
}
log('[PARSE FINAL] total='+Object.keys(specs).length+' fields='+Object.keys(specs).slice(0,60).join(' | '));
return specs;
}

/* ==================== ПОИСК КАРТОЧКИ ==================== */
function philipsBaseModel(model) {
return String(model || '').trim().replace(/\/(?:12|10|11|13|16)$/i, '').replace(/[^a-z0-9]/gi, '').toLowerCase();
}
function philipsProductUrl(url, model) {
try {
const u = new URL(url);
const host = u.hostname.toLowerCase().replace(/^www\./, '');
if (!['philips.co.uk','philips.com','philips.bg','philips.ua','acc.philips.ua','philips.ie','acc.philips.ie'].includes(host)) return false;
const path = decodeURIComponent(u.pathname || '').toLowerCase();
return /^\/(?:[a-z]{2}\/)?c-p\//.test(path) && path.replace(/[^a-z0-9]/g, '').includes(philipsBaseModel(model));
} catch (e) { return false; }
}
function philipsHtmlIdentifiesModel(html, model) {
const base = philipsBaseModel(model);
if (!base) return false;
const t = String(html || '');
const parts = [];
const title = t.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
if (title) parts.push(title[1]);
const h1 = t.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i);
if (h1) parts.push(h1[1]);
const og = t.match(/<meta\b[^>]*property=["']og:title["'][^>]*content=["']([^"']+)/i);
if (og) parts.push(og[1]);
return parts.join(' ').toLowerCase().replace(/&amp;/g, '&').replace(/[^a-z0-9]/g, '').includes(base);
}
function philipsCanonical(html) {
const t = String(html || '');
const m = t.match(/<link\b[^>]*rel=["']canonical["'][^>]*href=["']([^"']+)/i) ||
t.match(/<meta\b[^>]*property=["']og:url["'][^>]*content=["']([^"']+)/i) ||
t.match(/<link\b[^>]*href=["']([^"']+)["'][^>]*rel=["']canonical["']/i);
if (!m) return '';
return m[1].replace(/&amp;/g, '&').replace(/\\u0026/g, '&');
}
function philipsProductLinks(html, model) {
const base = philipsBaseModel(model);
if (!base) return [];
const text = decodeUrls(String(html || '')).replace(/&amp;/g, '&');
const found = [];
const re = /https?:\/\/(?:www\.)?(?:philips\.(?:co\.uk|com|bg|ua|ie)|acc\.philips\.(?:ua|ie))\/[^\s"'<>)]*|(?:https?:)?\/\/(?:www\.)?(?:philips\.(?:co\.uk|com|bg|ua)|acc\.philips\.ua)\/[^\s"'<>)]*|\/c-p\/[A-Za-z0-9_./%-]+/gi;
let m;
while ((m = re.exec(text))) {
let u = m[0].replace(/[),;]+$/g, '');
if (u.startsWith('//')) u = 'https:' + u;
if (u.startsWith('/')) u = 'https://www.philips.co.uk' + u;
try { u = new URL(u).href; } catch (e) { continue; }
if (philipsProductUrl(u, model) && !found.includes(u)) found.push(u);
}
return found;
}
async function verifyPhilipsCandidate(candidate, model, step) {
if (!philipsProductUrl(candidate, model)) return null;
const p = await getPage(candidate, true, BRAND_CFG.philips.waitSel);
if (!p.html) return null;
const canonical = philipsCanonical(p.html);
const finalUrl = p.url && !/^https?:\/\/r\.jina\.ai/i.test(p.url) ? p.url : '';
const target = canonical || (finalUrl && philipsProductUrl(finalUrl, model) ? finalUrl : '');
const hay = (decodeUrls(p.html) + ' ' + candidate + ' ' + target).toLowerCase().replace(/[^a-z0-9]/g, '');
if (!hay.includes(philipsBaseModel(model))) return null;
if (target && philipsProductUrl(target, model)) return target;
if (finalUrl && !philipsProductUrl(finalUrl, model)) {
if (step) step('Philips перенаправил карточку в каталог — проверяю исходную товарную ссылку через Reader');
const rr = await gmFetch(READER(candidate), 55000, { 'X-Return-Format': 'html', 'X-Timeout': '28', 'X-Wait-For-Selector': BRAND_CFG.philips.waitSel });
if (rr.status === 200 && rr.text) {
const canon2 = philipsCanonical(rr.text);
if (canon2 && philipsProductUrl(canon2, model)) return canon2;
const body = decodeUrls(rr.text).toLowerCase().replace(/[^a-z0-9]/g, '');
if (philipsHtmlIdentifiesModel(rr.text, model) && /\/c-p\//i.test(rr.text)) return candidate;
}
return null;
}
if (!finalUrl && /\/c-p\//i.test(p.html)) return candidate;
return null;
}
async function findCard(brand, model, onStep) {
if (!brand || !BRAND_CFG[brand] || !model || clean(model).length < 5) { log('Поиск отменён: бренд или модель не определены'); return null; }
const cfg = BRAND_CFG[brand];
const ck = 'url:v3:' + brand + ':' + model;
const hit = cGet(ck);
if (hit && (brand !== 'philips' || philipsProductUrl(hit, model))) return hit;
const step = m => { log(m); if (onStep) onStep(m); };
if (brand === 'philips') {
const base = philipsBaseModel(model);
const candidates = [];
// Точные официальные карточки Philips для 75MLED810/12.
if (base === '75mled810') candidates.push(
'https://acc.philips.ua/ru/c-p/75MLED810_12/qd-miniled-4k-tv',
'https://www.philips.bg/c-p/75MLED810_12/qd-miniled-4k-tv',
'https://acc.philips.ie/c-p/75MLED810_12/qd-miniled-4k-tv',
'https://www.philips.ie/c-p/75MLED810_12/qd-miniled-4k-tv',
'https://www.philips.co.uk/c-p/75MLED810_12/-'
);
if (base === '55oled910') candidates.push('https://www.philips.co.uk/c-p/55OLED910_12/oled-4k-ambilight-tv');
for (const mv of modelVariants(brand, model)) {
const u = mv.replace('/', '_');
candidates.push(
'https://www.philips.co.uk/c-p/' + u + '/',
'https://www.philips.co.uk/c-p/' + u.toLowerCase() + '/',
'https://www.philips.co.uk/c-p/' + u + '_12/',
'https://www.philips.co.uk/c-p/' + u + '_12',
'https://www.philips.com/c-p/' + u + '/',
'https://www.philips.com/c-p/' + u + '_12/'
);
}
for (const u of [...new Set(candidates)]) {
step('Philips: проверяю точную карточку ' + u.replace(/^https?:\/\//, '').slice(0, 76));
const found = await verifyPhilipsCandidate(u, model, step);
if (found) { cSet(ck, found); return found; }
}
const queries = [...new Set([model, base, base + ' TV', base + ' Philips'])];
for (const q of queries) {
for (const u of [
'https://www.philips.co.uk/c-w/search?q=' + encodeURIComponent(q),
'https://www.philips.co.uk/search?q=' + encodeURIComponent(q),
'https://html.duckduckgo.com/html/?q=' + encodeURIComponent('site:philips.co.uk/c-p/ ' + q),
'https://www.bing.com/search?q=' + encodeURIComponent('site:philips.co.uk/c-p/ ' + q)
]) {
step('Philips: ищу точную карточку по запросу ' + q);
let page = await getPage(u, true, null);
if (!page.html) continue;
const links = philipsProductLinks(page.html, model);
for (const link of links) {
const found = await verifyPhilipsCandidate(link, model, step);
if (found) { cSet(ck, found); return found; }
}
if (useReader) {
const rr = await gmFetch(READER(u), 45000, { 'X-Return-Format': 'html' });
if (rr.status === 200 && rr.text) {
for (const link of philipsProductLinks(rr.text, model)) {
const found = await verifyPhilipsCandidate(link, model, step);
if (found) { cSet(ck, found); return found; }
}
}
}
}
}
step('Philips: точная карточка не подтверждена; каталог не выдаю за модель');
return null;
}
for (const mv of modelVariants(brand, model)) {
const core = mv.toLowerCase().replace(/[^a-z0-9]/g, '');
for (const u of (cfg.guess ? cfg.guess(mv) : [])) {
step('URL: ' + u.replace(/^https?:\/\//, '').slice(0, 74));
const r = await getPage(u, false, cfg.waitSel);
const htmlCore = r.html ? decodeUrls(r.html).toLowerCase().replace(/[^a-z0-9]/g, '') : '';
if (r.html && core.length >= 6 && htmlCore.includes(core)) { cSet(ck, r.url || u); return r.url || u; }
}
}
for (const mv of modelVariants(brand, model)) {
for (const u of cfg.search(mv)) {
step('Поиск: ' + u.replace(/^https?:\/\//, '').slice(0, 74));
const r = await getPage(u, true, null);
if (r.html) { const l = linksWith(cfg.host, mv.toLowerCase().replace('/', '_'), r.html).concat(linksWith(cfg.host, mv.toLowerCase(), r.html)); if (l.length) { cSet(ck, l[0]); return l[0]; } }
}
}
for (const p of cfg.cats) {
const u = cfg.origin + p;
step('Категория: ' + p);
const r = await getPage(u, true, null);
if (r.html) { for (const mv of modelVariants(brand, model)) { const l = linksWith(cfg.host, mv.toLowerCase(), r.html); if (l.length) { cSet(ck, l[0]); return l[0]; } } }
}
const qs = ['site:' + cfg.host + ' ' + model, cfg.title + ' ' + model + ' характеристики', cfg.title + ' ' + model];
for (const q of qs) {
for (const u of ['https://html.duckduckgo.com/html/?q=' + encodeURIComponent(q), 'https://lite.duckduckgo.com/lite/?q=' + encodeURIComponent(q), 'https://www.bing.com/search?q=' + encodeURIComponent(q)]) {
step('Индекс: ' + q.slice(0, 40));
let r = await gmFetch(u, 14000);
if (!(r.status === 200 && r.text)) { for (const R of RELAYS) { r = await gmFetch(R(u), 26000); if (r.status === 200 && r.text) break; } }
if (r.text) { for (const mv of modelVariants(brand, model)) { const l = linksWith(cfg.host, mv.toLowerCase(), r.text); if (l.length) { cSet(ck, l[0]); return l[0]; } } }
if (useReader) {
const rr = await gmFetch(READER(u), 45000, { 'X-Return-Format': 'markdown' });
if (rr.status === 200 && rr.text) { for (const mv of modelVariants(brand, model)) { const l = linksWith(cfg.host, mv.toLowerCase(), rr.text); if (l.length) { cSet(ck, l[0]); return l[0]; } } }
}
}
}
return null;
}
function philipsValidSpecCount(specs) {
  let n = 0;
  for (const [k, v] of Object.entries(specs || {})) {
    const key = norm(k);
    const val = clean(v);
    if (OFF_SET.has(key) && val && norm(val) !== key && val.length < 1200) n++;
  }
  return n;
}
async function loadOfficial(brand, model, manualUrl, onStep) {
if (!brand || !BRAND_CFG[brand]) return { ok: false, why: 'не удалось надёжно определить бренд' };
if (!manualUrl && (!model || clean(model).length < 5)) return { ok: false, why: 'модель не определена — поиск остановлен, чтобы не выбрать чужой телевизор' };
const ck = (brand === 'philips' ? 'off:v4:' : 'off:v3:') + brand + ':' + (manualUrl || model);
const hit = cGet(ck);
if (hit && (brand !== 'philips' || philipsProductUrl(hit.url, model))) {
  if (brand === 'philips') {
    const valid = philipsValidSpecCount(hit.specs);
    const entries = Object.entries(hit.specs || {}).slice(0, 30).map(([k,v]) => k+'='+String(v).slice(0,180));
    log('[CACHE CHECK] key='+ck+' url='+(hit.url||'')+' fields='+Object.keys(hit.specs||{}).length+' validSpecs='+valid+' sample='+entries.join(' || ').slice(0,5200));
    if (valid >= 4) return Object.assign({}, hit, { _cacheHit: true, _cacheKey: ck });
    log('[CACHE REJECT] cached Philips result contains only '+valid+' valid technical fields; refetching');
    try { GM_deleteValue('pt3_'+ck); } catch (e) {}
  } else return hit;
}
let url = manualUrl;
if (!url) url = await findCard(brand, model, onStep);
if (!url) return { ok: false, why: 'карточка не найдена — вставьте ссылку вручную' };
if (onStep) onStep('Читаю характеристики…');
if(brand==='philips') log('[LOAD] official URL='+url);
let page = await getPage(url, true, BRAND_CFG[brand].waitSel);
if (!page.html) return { ok: false, why: 'страница не загрузилась', url };
if (brand === 'philips') {
const canonical = philipsCanonical(page.html);
const finalUrl = page.url || url;
if ((canonical && !philipsProductUrl(canonical, model)) || (!canonical && finalUrl && !/^https?:\/\/(?:www\.)?(?:philips\.(?:co\.uk|com|bg|ua|ie)|acc\.philips\.(?:ua|ie))\/(?:[a-z]{2}\/)?c-p\//i.test(finalUrl))) {
if (onStep) onStep('Philips перенаправил запрос на каталог; пробую получить исходную карточку отдельно…');
const rr = await gmFetch(READER(url), 55000, { 'X-Return-Format': 'html', 'X-Timeout': '28', 'X-Wait-For-Selector': BRAND_CFG.philips.waitSel });
if (rr.status === 200 && rr.text) {
const canon2 = philipsCanonical(rr.text);
if ((canon2 && philipsProductUrl(canon2, model)) || (!canon2 && philipsHtmlIdentifiesModel(rr.text, model) && /\/c-p\//i.test(rr.text))) {
page = { html: rr.text, url: canon2 || url, via: 'reader' };
}
}
if (!page.html || ((philipsCanonical(page.html) && !philipsProductUrl(philipsCanonical(page.html), model)) || (!philipsCanonical(page.html) && !philipsProductUrl(page.url, model)))) {
return { ok: false, why: 'Philips перенаправляет на каталог вместо карточки; модель не объявляется отсутствующей, но характеристики с официальной страницы получить не удалось', url };
}
}
}
const allowedHosts = [BRAND_CFG[brand].host.replace(/^www\\./, '')];
if (brand === 'philips') allowedHosts.push('philips.com', 'philips.bg', 'philips.ua', 'acc.philips.ua', 'philips.ie', 'acc.philips.ie');
try { const actualHost = new URL(page.url || url).hostname.replace(/^www\\./, ''); if (!allowedHosts.some(h => actualHost === h || actualHost.endsWith('.' + h))) return { ok: false, why: 'ссылка ведёт не на официальный сайт выбранного бренда', url }; } catch (e) { return { ok: false, why: 'некорректная ссылка на официальную карточку', url }; }
const specs = await extractSpecs(brand, page, url);
if(brand==='philips') log('[LOAD RESULT] fields='+Object.keys(specs).length+' '+Object.keys(specs).slice(0,60).join(' | '));
if (model) { const modelCore = model.toLowerCase().replace(/[^a-z0-9]/g, ''); const pageHay = (decodeUrls(page.html) + ' ' + (page.url || url)).toLowerCase().replace(/[^a-z0-9]/g, ''); if (modelCore.length >= 6 && !pageHay.includes(modelCore)) return { ok: false, why: 'модель на официальной странице не совпадает с моделью товара', url }; }
const validPhilips = brand === 'philips' ? philipsValidSpecCount(specs) : Object.keys(specs).length;
if (validPhilips < 4) return { ok: false, why: brand === 'philips' ? 'характеристики Philips не распознаны: найдено '+validPhilips+' достоверных технических полей из '+Object.keys(specs).length+' всего' : 'характеристики не распознаны (' + Object.keys(specs).length + ')', url };
const data = { ok: true, url: page.url || url, brand, specs, _cacheHit: false, _source: page.via || 'direct', _cacheKey: ck };
cSet(ck, data);
return data;
}

/* ==================== СОПОСТАВЛЕНИЕ (v3.2.0: расширено) ==================== */
const RULES = [
[/диагональ|размер экрана/, [/размер экрана/, /диагональ/, /diagonal/i]],
[/разрешение экрана/, [/^разрешение$/, /^разрешение экрана/, /разрешение панели/, /display resolution/i, /panel resolution/i]],
[/встроенная частота обновления/, [/частота обновления экрана/, /^частота обновления/, /собственная частота обновления/]],
[/переменная частота обновления/, [/переменная частота обновления/, /vrr/i, /variable refresh/i]],
[/технология dlg/, [/технология dlg/i]],
[/тип экрана|тип матрицы|тип панели/, [/тип продукт/, /^тип экрана$/, /^отображать$/, /используемая панельная технология/, /panel technology/i]],
[/цветовой диапазон|цветовая гамма|100% двойной цветовой охват/, [/цветовой диапазон/, /усилитель цвета/, /color gamut/i, /цветовой охват/]],
[/тип подсветки/, [/тип подсветки/, /backlight/i]],
[/управление подсветкой|микрозатемнение/, [/управление подсветкой/, /микро ?затемнение/, /dimming/i]],
[/антибликов|безбликов|матовый/, [/антибликовое покрытие/, /glare/i]],
[/процессор/, [/процессор изображения/, /система обработки изображений/, /^процессор/]],
[/масштабирование изображения/, [/масштабирование изображения/, /upscal/i]],
[/поддержка hdr|^hdr$/, [/hdr \(расширенный/, /^тип hdr$/, /^hdr$/]],
[/dolby vision/, [/dolby vision/i]],
[/яркость/, [/яркость/, /brightness/i]],
[/контрастность|micro контрастность/, [/^контрастность/, /contrast/i]],
[/угол обзора/, [/угол обзора/]],
[/улучшение изображения/, [/ии улучшение изображения/, /^улучшение изображения/]],
[/улучшение динамического изображения|идеальное естественное движение/, [/улучшение плавности передачи движения/, /улучшение динамического изображения/, /motion/i]],
[/режиссерский режим|режим режиссер/, [/режим режиссер/, /filmmaker/i]],
[/умная калибровка|авто калибровка/, [/умная калибровка/, /авто калибровка/]],
[/eyecomfort/, [/eyecomfort/i]],
[/динамическое отображение тонов/, [/динамическое отображение тонов/, /tone mapping/i]],
[/жанр контента/, [/жанр контента/i]],
[/ai picture pro/, [/ai picture pro/i]],
[/qft/, [/qft/i]],
[/qms|quick media switching|hdmi quick switch/, [/qms/i, /quick media switching/i, /quick switch/i]],
[/цвет рамки/, [/цвет передней панели/, /цвета телевидения/]],
[/цвет подставки/, [/цвет подставки/]],
[/безрамочный/, [/тип рамки/]],
[/тип подставки|дизайн стенда/, [/тип подставки/, /дизайн стенда/]],
[/операционная система|^ос$/, [/операционная система/, /^ос$/]],
[/веб-браузер/, [/веб-браузер/]],
[/голосовой помощник/, [/голосовой помощник/]],
[/управление умным домом|smartthings/, [/smartthings/i, /умный дом/i]],
[/airplay/, [/airplay/i]],
[/мультивью|multi view/, [/multi ?view/i, /мультивью/i]],
[/общий доступ к хранилищу/, [/общий доступ к хранилищу/]],
[/совместимость с другими устройствами/, [/совместимость с другими устройствами/]],
[/генеративные обои/, [/генеративные обои/i]],
[/караоке/, [/karaoke/i]],
[/google cast/, [/google cast/i]],
[/режим футбол/, [/режим футбол/i]],
[/приложения для смарт|магазин приложений/, [/приложения для smart/i]],
[/объем памяти|размер памяти/, [/размер памяти/i, /объем памяти/i]],
[/интерактивное телевидение/, [/интерактивное телевидение/]],
[/поддержка tts/, [/поддержка tts/i]],
[/игровая панель|панель управления игрой/, [/игровая панель/, /панель управления игрой/]],
[/allm|автовключение игрового/, [/allm/i, /автовключение игрового/i]],
[/freesync/, [/freesync/i]],
[/g-sync/, [/g-sync/i]],
[/hgig/, [/hgig/i]],
[/время отклика/, [/время отклика/i]],
[/оптимизация игры|оптимизатор игр/, [/оптимизатор игр/i, /оптимизации игры/i]],
[/улучшение изображения в играх/, [/улучшение изображения в играх/]],
[/темных сцен|тёмных сцен/, [/темных сцен/i]],
[/окружающий звук/, [/окружающий звук/]],
[/ультраширокий обзор/, [/ультраширокий обзор/]],
[/minecraft/, [/minecraft/i]],
[/hdr-играх/, [/hdr-играх/i]],
[/автоматический выбор ии настроек/, [/автоматический выбор ии/i]],
[/цифровое телевидение|диджитал/, [/цифровое телевещание/, /цифровое телевидение/]],
[/аналоговый тюнер|аналоговый тв/, [/аналоговый тюнер/, /аналоговый тв-прием/i]],
[/разъем для карточки ci|разъём для карточки ci/, [/разъем для карточки ci/i]],
[/передача данных.*broadcast/, [/data broadcast/i]],
[/tv key/, [/tv key/i]],
[/телетекст/, [/телетекст/i]],
[/поддержка hevc/, [/hevc/i]],
[/индикация уровня сигнала/, [/индикация уровня сигнала/]],
[/электронный телегид|epg/, [/электронный телегид/]],
[/записи программ|pvr|timeshift/, [/pvr/i]],
[/управление ip/, [/управление ip/i]],
[/выбор языка/, [/выбор языка/i]],
[/количество разъемов hdmi|количество разъёмов hdmi/, [/^hdmi$/, /hdmi-вход/, /количество hdmi/i]],
[/количество usb/, [/^usb$/, /usb-вход/, /количество usb/i]],
[/характеристики hdmi|функции hdmi|hdmi макс.*input rate/, [/hdmi макс/i, /функции hdmi/, /разрешение - частота обновления/i]],
[/hdmi с каналом возврата|обратный звуковой канал|return ch|hdmi arc/, [/hdmi с каналом возврата/i, /обратный звуковой канал/i, /hdmi arc/i, /функции hdmi 2\.1/i]],
[/hdcp/, [/hdcp/i]],
[/anynet|simplink|easylink|hdmi.?cec/, [/anynet/i, /simplink/i, /easylink/i]],
[/порт ethernet|ethernet/, [/порт ethernet/i, /ethernet-вход/i]],
[/цифровой аудиовыход|spdif|оптический/, [/цифровой аудиовыход/i, /передача цифрового звука/i]],
[/антенный вход|вход rf/, [/антенный вход/i, /вход для антены/i]],
[/сервисный разъем|rs-?232/, [/rs-232/i]],
[/ci-слот|ci слот/, [/^ci слот$/, /^ci-слот$/]],
[/^wi-?fi$|вай-фай|беспроводная передача данных/, [/^wi-?fi$/, /беспроводное соединение/i]],
[/bluetooth/, [/поддержка bluetooth/, /^bluetooth$/]],
[/внешний модуль|one connect|zero connect/, [/внешний модуль/i, /zero connect/i]],
[/конфигурация аудиосистемы|тип динамика|система динамиков|^динамики$|^аудио$/, [/тип динамика/, /система динамиков/, /^аудио$/, /конфигурация динамиков/i]],
[/мощность аудиосистемы|мощность звука|выходная мощность/, [/вых\. мощность звука/, /^выходная мощность/]],
[/направленность динамиков/, [/направленность динамиков/]],
[/вуфер|низкочастотный динамик/, [/низкочастотный динамик/i, /вуфер/i]],
[/center spk|главный динамик/, [/главный динамик/i, /center spk/i]],
[/кодек/, [/аудио кодек/, /^кодек$/]],
[/одновременный аудио-выход/, [/одновременный аудио-выход/]],
[/multiroom|синхронизация звука/, [/multiroom/i, /синхронизация звука/i]],
[/dolby atmos|^dolby$/, [/dolby atmos/i]],
[/звук.*следующий за объектом|\bots\b/, [/звук, следующий за объектом/i]],
[/q-symphony/, [/q-symphony/i]],
[/адаптивная громкость/, [/адаптивная громкость/i]],
[/усиления голоса|обработки голоса|active voice|ava|clear voice/, [/технология усиления голоса/i, /алгоритм обработки голоса/i]],
[/360 аудио/, [/360 аудио/i]],
[/управление звуком с ии|адаптивное управление звуком|эквалайзер|режим аудио ии|звуковой движок/, [/управление звуком с ии/i, /звуковой движок/i]],
[/улучшение звука|мастер звука|ночной режим|четкие диалоги/, [/улучшение звука/i]],
[/наушники/, [/характеристики наушников/i]],
[/класс энергоэффективности|класс энергопотребления|энергетический класс|класс энергии/, [/класс энергоэффективности/, /энергетический класс для sdr/, /класс энергии для hdr/i]],
[/энергопотребление.*ожидания|потребление в режиме ожидания|потребление энергии в режиме ожидания/, [/энергопотребление \(в режиме ожидания\)/, /потребление в режиме ожидания/, /потребление энергии в режиме ожидания/i]],
[/потребляемая мощность|энергопотребление.*макс/, [/энергопотребление \(макс\)/, /потребляемая мощность \(типичное/, /^питание$/, /сетевое питание/i]],
[/потребляемая мощность sdr|потребляемая мощность.*hdr/, [/потребляемая мощность sdr/i, /потребляемая мощность в режиме hdr/i]],
[/выключенном режиме|выключенном состоянии/, [/выключенном режиме/i, /off mode/i]],
[/режим ожидания в сети/, [/режим ожидания в сети/i]],
[/годовое энергопотребление/, [/годовое энергопотребление/i]],
[/датчик освещенности/, [/датчик освещенности/]],
[/экономичный режим|автоэкономии|функции энергосбережения|^эко$/, [/функция автоэкономии/i, /функции энергосбережения/i]],
[/автовыключение питания|таймер автоотключения/, [/автовыключение питания/i]],
[/^режим монитор$|^режим персональный$|домашний кинотеатр|режим «кино»/, [/режим изображения/i, /режим просмотра/i]],
[/габариты.*упаковк|размеры.*упаковк|упаковочная коробка/, [/размеры в упаковке/, /размер в упаковке/, /упаковочная коробка/i]],
[/габариты.*с подставкой|размеры.*с подставкой|телевизор с подставкой/, [/размеры с подставкой/, /размер с подставкой/, /телевизор с подставкой/i]],
[/габариты.*без подставки|размер.*без подставки|телевизор без подставки/, [/размер без подставки/, /телевизор без подставки/i]],
[/vesa|настенного крепления/, [/спецификации vesa/i, /крепление стандарта vesa/, /совместимость с настенным креплением/i]],
[/вес без подставки/, [/вес без подставки/, /вес телевизора без подставки/i]],
[/вес с подставкой/, [/вес с подставкой/, /вес телевизора с подставкой/i]],
[/вес в упаковке|вес, включая упаковку/, [/вес в упаковке/, /вес, включая упаковку/i]],
[/комплектация|в комплект входят/, [/в комплект входят аксессуары/i, /комплектация/i]],
[/крепления без зазора/, [/крепления без зазора/i]],
[/опциональных подставок/, [/опциональных подставок/i]],
[/дополнительных рамок/, [/дополнительных рамок/i]],
[/full motion slim|тонким.*кронштейном/, [/full motion slim/i]],
[/slimfit cam/, [/slimfit cam/i]],
[/zigbee|thread/, [/zigbee/i]],
[/форматы воспроизведения видео/, [/форматы воспроизведения видео/i]],
[/форматы воспроизведения музыки/, [/форматы воспроизведения музыки/i]],
[/форматов субтитров/, [/форматов субтитров/i]],
[/форматы воспроизведения изображений/, [/форматы воспроизведения изображений/i]],
[/субтитры/, [/поддержка субтитров/i]],
[/функции ambilight/, [/функции ambilight/i]],
[/версия ambilight|версия с подсветкой/, [/версия с подсветкой ambilight/i]],
[/режим «картина»/, [/режим «картина»/i]],
[/магазин искусства/, [/магазин искусства/i]],
[/датчик движения/, [/датчик движения/i]],
[/высокий контраст/, [/высокий контраст/]],
[/оттенки серого/, [/оттенки серого/i]],
[/инверсия цветов/, [/инверсия цвет/i]],
[/голосовой гид|голосовое описание/, [/голосовой гид/i]],
[/доступ к специальным возможностям/, [/доступ к специальным возможностям/i]],
[/пульт.*magic remote/, [/magic remote/i, /тип пульта/i]],
[/connect ?share/, [/connect ?share/i]],
[/клавиатур|мышь|контроллер/, [/клавиатур/i, /keyboard/i]],
[/ipv6/, [/ipv6/i]],
[/устройствами других производителей/, [/других производителей/i]],
[/smart control/, [/smart control/i]],
[/hfr|увеличенная частота кадров/, [/hfr/i, /частота кадров/i]],
[/hdr-ремастеринг|ии hdr-ремастеринг/, [/hdr ремастеринг/i, /ии hdr-ремастеринг/i]],
[/быстрое переключение между источниками/, [/быстрое переключение между источниками/i]],
[/режимы изображений/, [/режимы изображений/i]],
[/miracast|screen ?share|дублирование экрана/, [/screen mirroring/i, /miracast/i, /дублирование/i]],
[/звук тв в мобильное|вывод тв звука/, [/вывод тв звука/i, /sound mirroring/i]],
[/блок питания|сетевое питание/, [/блок питания/, /сетевое питание/i]]
];
function pickOfficial(ourName, off) {
const n = norm(ourName), keys = Object.keys(off);
for (const [ore, offs] of RULES) {
if (!ore.test(n)) continue;
for (const re of offs) { const hit = keys.find(k => re.test(norm(k))); if (hit) return { key: hit, val: off[hit] }; }
}
const ex = keys.find(k => norm(k) === n); if (ex) return { key: ex, val: off[ex] };
let best = null, bs = 0; const A = tokens(ourName);
keys.forEach(k => {
const kn = norm(k); let s = 0;
if (kn.includes(n) || n.includes(kn)) s = 60;
else { const B = tokens(k); s = A.filter(t => B.some(u => u === t || u.startsWith(t) || t.startsWith(u))).length * 12; }
if (tagMatch(ourName, k)) s += 25;
if (s > bs) { bs = s; best = k; }
});
return best && bs >= 30 ? { key: best, val: off[best] } : null;
}
function kindOf(name, val) {
const n = norm(name);
if (/разрешение/.test(n) && nums(val).length >= 2) return 'res';
if (/габарит|размеры|ш\s*[xх]\s*в/.test(n)) return 'dims';
if (/диагональ|размер экрана/.test(n)) return 'diag';
if (/вес/.test(n)) return 'num';
if (/высота|ширина|глубина/.test(n)) return 'len';
if (/мощность|энергопотребление|потребление/.test(n)) return 'power';
if (/количество|частота|яркость|угол|объем|объём|шт/.test(n)) return 'num';
return 'text';
}
function valuesMatch(name, oursVal, offVal) {
const a = clean(oursVal), b = clean(offVal);
if (!a || !b) return null;
if (isYes(a) && isYes(b)) return true;
if (isNo(a) && isNo(b)) return true;
if ((isYes(a) && isNo(b)) || (isNo(a) && isYes(b))) return false;
const k = kindOf(name, a);
if (k === 'res') {
const A = nums(a).filter(x => x >= 480), B = nums(b).filter(x => x >= 480);
if (A.length >= 2 && B.length >= 2) return A.every(x => B.some(y => Math.abs(x - y) <= 2));
}
if (k === 'dims') {
const A = nums(a).map(x => x >= 300 ? x / 10 : x), B = nums(b).map(x => x >= 300 ? x / 10 : x);
if (A.length < 3 || B.length < 3) return null;
return A.slice(0, 3).every((x, i) => Math.abs(x - B[i]) <= 2);
}
if (k === 'diag') {
const A = nums(a), B = nums(b);
if (!A.length || !B.length) return null;
return A.some(x => B.some(y => Math.abs(x - y) <= 1 || Math.abs(x * 2.54 - y) <= 3 || Math.abs(x - y * 2.54) <= 3));
}
if (k === 'power') {
const x = num1(a), y = num1(b);
if (x == null || y == null) return null;
if (x < 50 && y >= 100) return Math.abs(x * 1000 - y) <= Math.max(20, y * .05);
if (y < 50 && x >= 100) return Math.abs(x - y * 1000) <= Math.max(20, x * .05);
return Math.abs(x - y) <= Math.max(1, Math.max(x, y) * .05);
}
if (k === 'num' || k === 'len') {
const A = nums(a), B = nums(b);
if (A.length && B.length) return A.some(x => B.some(y => Math.abs(x - y) <= (k === 'len' ? 2 : .5)));
}
if (tagMatch(a, b)) return true;
const na = norm(a), nb = norm(b), tb = norm(trText(b) || b);
if (na === nb || na === tb) return true;
if ((na.includes(nb) || nb.includes(na)) && Math.min(na.length, nb.length) >= 4) return true;
if (itemSimilar(a, b) || itemSimilar(a, trText(b) || b)) return true;
return false;
}
function compareField(name, val, off, entries) {
const parts = String(val).split(/;\s*|\n/).map(clean).filter(x => x.length > 1);
if (parts.length > 1) {
const marks = parts.map(t => {
const ok = entries.some(e => tagMatch(t, e.text) || itemSimilar(t, e.text) || (norm(t).length > 3 && e.text.includes(norm(t))));
return { text: t, ok };
});
const passed = marks.filter(m => m.ok).length;
const hitKeys = entries.filter(e => marks.some(m => m.ok && (tagMatch(m.text, e.text) || itemSimilar(m.text, e.text) || e.text.includes(norm(m.text))))).slice(0, 6).map(e => e.key);
return { name, ours: val, offKey: hitKeys.join(' + '), off: hitKeys.map(k => k + ': ' + off[k]).join('\n'), status: passed === marks.length ? 'ok' : passed ? 'partial' : 'diff', notes: ['пункты сверены по всем полям оф. сайта'], items: marks };
}
const hit = pickOfficial(name, off);
if (!hit) return { name, ours: val, offKey: '', off: '', status: 'only_ours', notes: ['оф. сайт не публикует подходящее поле'], items: null };
const notes = ['оф. поле: ' + hit.key];
const r = valuesMatch(name, val, hit.val);
if (r === null) {
const offHas = !isNo(hit.val) && clean(hit.val) !== '';
return { name, ours: val, offKey: hit.key, off: hit.val, status: (!isNo(val)) === offHas ? 'ok' : 'diff', notes: notes.concat(['сравнение по наличию признака']), items: null };
}
return { name, ours: val, offKey: hit.key, off: hit.val, status: r ? 'ok' : 'diff', notes, items: null };
}
function buildRows(ours, off) {
const entries = Object.entries(off).map(([key, val]) => ({ key, val, text: norm(key + ' ' + val) }));
const rows = [];
Object.keys(ours).forEach(n => {
if (SKIP.test(n)) return;
if (/^[A-ZА-ЯЁ0-9 \/&\-]{8,}$/.test(n)) return;
rows.push(compareField(n, ours[n], off, entries));
});
return rows;
}

/* ==================== UI ==================== */
GM_addStyle(`
#pt-root{position:fixed;inset:0;z-index:2147483640;pointer-events:none;color:#dff4f6;font-family:'Segoe UI',system-ui,Arial,sans-serif;font-size:13px;line-height:1.45}
:where(#pt-root *){box-sizing:border-box;margin:0;padding:0;font-family:inherit;line-height:inherit}
#pt-toggle{pointer-events:auto;position:fixed;right:18px;bottom:18px;display:flex;align-items:center;gap:10px;background:linear-gradient(135deg,#0d2530,#0a1e26);border:1px solid #1b4152;color:#dff4f6;padding:11px 18px;border-radius:999px;cursor:pointer;font-size:13px;font-weight:700;box-shadow:0 8px 28px rgba(0,0,0,.5)}
#pt-toggle .led{width:9px;height:9px;border-radius:50%;background:#4d7482}
#pt-toggle.ok .led{background:#3ddc84}#pt-toggle.diff .led{background:#ff5d5d}#pt-toggle.miss .led{background:#ffb020}#pt-toggle.wait .led{background:#ffb020;animation:ptp 1s infinite}
@keyframes ptp{50%{opacity:.3}}
#pt-panel{pointer-events:auto;position:fixed;right:16px;bottom:70px;width:min(790px,calc(100vw - 24px));max-height:min(88vh,880px);display:none;flex-direction:column;background:linear-gradient(180deg,#0a1e26,#06141a);border:1px solid #1b4152;border-radius:18px;overflow:hidden;box-shadow:0 30px 80px rgba(0,0,0,.6)}
#pt-panel.open{display:flex}
#pt-head{display:flex;align-items:center;gap:9px;padding:13px 15px;border-bottom:1px solid #1b4152;flex-wrap:wrap;background:linear-gradient(90deg,rgba(0,194,199,.14),transparent 70%)}
#pt-head .logo{width:32px;height:32px;border-radius:9px;background:linear-gradient(135deg,#00c2c7,#007a8a);display:flex;align-items:center;justify-content:center;font-weight:900;color:#04222b;font-size:12px}
#pt-head b{font-size:13px;letter-spacing:.05em;text-transform:uppercase}
#pt-head .ver{font-size:10px;color:#7fa8b3;border:1px solid #1b4152;padding:3px 8px;border-radius:999px}
#pt-head .st{margin-left:auto;font-size:11px;font-weight:700;padding:5px 11px;border-radius:999px;border:1px solid #1b4152;color:#7fa8b3}
#pt-head .st.ok{color:#3ddc84;border-color:#3ddc84}#pt-head .st.diff{color:#ff5d5d;border-color:#ff5d5d}#pt-head .st.miss{color:#ffb020;border-color:#ffb020}
.pt-hbtn{background:#0d2530;border:1px solid #1b4152;color:#7fa8b3;border-radius:999px;padding:6px 12px;font-size:11px;font-weight:700;cursor:pointer}
.pt-hbtn.on{color:#04222b;background:#00c2c7;border-color:#00c2c7}
#pt-close{background:#0d2530;border:1px solid #1b4152;color:#7fa8b3;width:32px;height:32px;border-radius:9px;cursor:pointer;font-size:14px}
#pt-body{overflow-y:auto;padding:16px;flex:1}
#pt-body::-webkit-scrollbar,.pt-scroll::-webkit-scrollbar{width:10px}
#pt-body::-webkit-scrollbar-track,.pt-scroll::-webkit-scrollbar-track{background:#06141a}
#pt-body::-webkit-scrollbar-thumb,.pt-scroll::-webkit-scrollbar-thumb{background:linear-gradient(#00c2c7,#007a8a);border-radius:99px;border:2px solid #06141a}
.pt-meta{font-size:11.5px;color:#7fa8b3;margin-bottom:10px}.pt-meta b{color:#dff4f6}
.pt-meta a{color:#38e1ff;text-decoration:none}
.pt-chips{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:12px}
.pt-chip{display:inline-flex;gap:6px;font-size:11px;font-weight:700;padding:7px 13px;border-radius:999px;background:#0d2530;border:1px solid #1b4152;color:#9fc3cd}
.pt-chip.diff{background:rgba(255,93,93,.14);border-color:rgba(255,93,93,.55);color:#ff9d9d}
.pt-chip.ok{background:rgba(61,220,132,.12);border-color:rgba(61,220,132,.5);color:#8ce8b4}
.pt-chip.partial{background:rgba(255,176,32,.12);border-color:rgba(255,176,32,.5);color:#ffd58a}
.pt-src{border:1px solid #1b4152;border-radius:14px;overflow:hidden;margin-bottom:14px;background:rgba(6,20,26,.5)}
.pt-src-head{background:linear-gradient(90deg,#11303c,#0d2530);padding:12px 15px;font-size:12px;font-weight:700;display:flex;justify-content:space-between;gap:10px;align-items:center;border-bottom:1px solid #1b4152;cursor:pointer}
.pt-src-head a{color:#38e1ff;font-size:10.5px;text-decoration:none;padding:4px 9px;border:1px solid rgba(56,225,255,.3);border-radius:999px}
.pt-table{width:100%;border-collapse:collapse;font-size:11.5px}
.pt-table th{background:#0d2530;color:#7fa8b3;text-align:left;padding:9px 12px;font-size:10px;text-transform:uppercase}
.pt-table td{padding:10px 12px;border-top:1px solid #11303c;vertical-align:top;word-break:break-word}
.pt-table tr.diff td{background:rgba(255,93,93,.07)}.pt-table tr.partial td{background:rgba(255,176,32,.06)}
.pt-table td.f{color:#fff;font-weight:600;width:26%}
.pt-off-tr{display:block;white-space:pre-line}.pt-off-orig{display:block;color:#5f8794;font-size:10px;margin-top:4px;font-style:italic}
.pt-show{background:#0d2530;border:1px solid #1b4152;border-radius:9px;padding:6px 10px;cursor:pointer;font-size:12px}
.pt-show.diff{color:#ff5d5d;border-color:rgba(255,93,93,.5)}.pt-show.partial{color:#ffb020;border-color:rgba(255,176,32,.5)}.pt-show.ok{color:#3ddc84;border-color:rgba(61,220,132,.5)}
.pt-empty{padding:20px 16px;text-align:center;color:#8ce8b4;font-size:12px}
.pt-warn{background:rgba(255,176,32,.1);border:1px solid rgba(255,176,32,.4);border-radius:10px;padding:12px 14px;font-size:11.5px;color:#ffd58a;margin-bottom:12px}
.pt-log{font-family:ui-monospace,Consolas,monospace;font-size:10px;color:#5f8794;white-space:pre-line;padding:10px 14px;max-height:220px;overflow:auto}
.pt-btn{display:inline-flex;gap:7px;background:linear-gradient(135deg,#00c2c7,#0090a0);color:#04222b;border:0;border-radius:10px;padding:10px 17px;font-size:12px;font-weight:800;cursor:pointer}
.pt-btn.ghost{background:#0d2530;color:#dff4f6;border:1px solid #1b4152}
.pt-actions{display:flex;gap:9px;flex-wrap:wrap;margin-top:10px}
.pt-urlrow{display:flex;gap:8px;margin-bottom:12px}
.pt-urlrow input{flex:1;background:#06141a;border:1px solid #1b4152;color:#dff4f6;border-radius:9px;padding:8px 10px;font-size:11.5px}
.pt-pop{position:fixed;z-index:2147483647;width:min(470px,calc(100vw - 24px));background:#0d2530;border:1px solid #1b4152;border-radius:14px;box-shadow:0 16px 40px rgba(0,0,0,.55);padding:16px;font-size:12px;max-height:84vh;overflow-y:auto;color:#9fc3cd}
.pt-pop b{color:#dff4f6}
.pt-pop .lbl{color:#7fa8b3;font-size:10px;text-transform:uppercase;margin-top:11px;font-weight:700}
.pt-pop .val{margin-top:5px;padding:9px 11px;background:#06141a;border-radius:8px;border-left:3px solid #4d7482;word-break:break-word;white-space:pre-line;color:#dff4f6}
.pt-pop .val.off{border-left-color:#00c2c7}.pt-pop .val.tr{border-left-color:#38e1ff}
.pt-pop .verdict{margin-top:13px;padding:11px 12px;border-radius:10px;font-size:11.5px}
.pt-pop .verdict.ok{background:rgba(61,220,132,.12);color:#8ce8b4}.pt-pop .verdict.diff{background:rgba(255,93,93,.12);color:#ff9d9d}
.pt-pop .verdict.partial{background:rgba(255,176,32,.12);color:#ffd58a}.pt-pop .verdict.only_ours{background:rgba(127,168,179,.1);color:#9fc3cd}
.pt-pop .note{color:#7fa8b3;font-size:10.5px;margin-top:6px}
.pt-pop .act{display:flex;gap:7px;margin-top:14px;flex-wrap:wrap}
.pt-pop button{font-size:11px;padding:7px 12px;border-radius:8px;border:1px solid #1b4152;background:#00c2c7;color:#04222b;cursor:pointer;font-weight:700}
.pt-pop button.sec{background:#06141a;color:#dff4f6}
.pt-li{margin:3px 0;padding:5px 8px;border-radius:5px;font-size:11.5px;font-weight:600}
.pt-li-ok{background:rgba(61,220,132,.18);color:#b6f2d2;border-left:3px solid #3ddc84}
.pt-li-diff{background:rgba(255,93,93,.18);color:#ffc4c4;border-left:3px solid #ff5d5d}
.pt-inline{display:inline-flex;align-items:center;gap:5px;margin-left:8px;padding:3px 10px;border-radius:999px;font-size:10px;font-weight:700;cursor:pointer;border:1px solid;vertical-align:middle;background:#fff}
.pt-st-ok{color:#15803d;border-color:#bbf7d0;background:#f0fdf4}
.pt-st-diff{color:#b91c1c;border-color:#fecaca;background:#fef2f2}
.pt-st-partial{color:#b45309;border-color:#fde68a;background:#fffbeb}
/* v3.2.0: строки значения перекрашиваются ВНУТРИ ячейки — сетка сайта не ломается */
.pt-row-ok .props-list__item-value:last-child,.pt-row-ok td:last-child{background:rgba(21,128,61,.07)!important;box-shadow:inset 3px 0 0 #22c55e}
.pt-row-diff .props-list__item-value:last-child,.pt-row-diff td:last-child{background:rgba(185,28,28,.07)!important;box-shadow:inset 3px 0 0 #ef4444}
.pt-row-partial .props-list__item-value:last-child,.pt-row-partial td:last-child{background:rgba(180,83,9,.07)!important;box-shadow:inset 3px 0 0 #f59e0b}
.pt-line{display:block;margin:2px 0;padding:3px 8px;border-radius:6px;font-size:12px;font-weight:600;line-height:1.35}
.pt-line-ok{background:#e6f6ec!important;color:#0b5c33!important;border-left:3px solid #16a34a}
.pt-line-diff{background:#fbdcdc!important;color:#8f1410!important;border-left:3px solid #dc2626}
.pt-cell-ok{background:rgba(21,128,61,.07)!important;box-shadow:inset 3px 0 0 #22c55e}
.pt-cell-diff{background:rgba(185,28,28,.07)!important;box-shadow:inset 3px 0 0 #ef4444}
.pt-cell-partial{background:rgba(180,83,9,.07)!important;box-shadow:inset 3px 0 0 #f59e0b}
#pt-toast{pointer-events:auto;position:fixed;left:50%;bottom:26px;transform:translateX(-50%) translateY(16px);background:#0d2530;border:1px solid #00c2c7;color:#dff4f6;padding:12px 20px;border-radius:12px;font-size:13px;font-weight:600;opacity:0;visibility:hidden;transition:.25s;z-index:2147483647}
#pt-toast.show{opacity:1;visibility:visible;transform:translateX(-50%)}
`);
const root = document.createElement('div');
root.id = 'pt-root';
root.innerHTML = '<button id="pt-toggle"><span class="led"></span><span id="pt-ttxt">Сверка TV v' + VER + '</span></button>' +
'<div id="pt-panel"><div id="pt-head"><div class="logo">TV</div><b>Philips-TV&nbsp;Сверка</b><span class="ver">v' + VER + '</span>' +
'<button id="pt-run" class="pt-hbtn on">Запустить</button><button id="pt-tr" class="pt-hbtn">Перевод</button><button id="pt-reader" class="pt-hbtn">Reader</button>' +
'<span class="st" id="pt-st">idle</span><button id="pt-close">✕</button></div><div id="pt-body"></div></div><div id="pt-toast"></div>';
document.body.appendChild(root);
const $ = id => document.getElementById(id);
const body = $('pt-body');
let last = null, pops = [], toastT = null, manualUrl = GM_getValue('pt_manual_url', '');
$('pt-tr').classList.toggle('on', showTr);
$('pt-reader').classList.toggle('on', useReader);
$('pt-run').onclick = () => { last = null; LOG.length = 0; runNow(); };
$('pt-toggle').onclick = () => $('pt-panel').classList.toggle('open');
$('pt-close').onclick = () => $('pt-panel').classList.remove('open');
$('pt-tr').onclick = () => { showTr = !showTr; GM_setValue('pt_tr', showTr); $('pt-tr').classList.toggle('on', showTr); if (last) render(); };
$('pt-reader').onclick = () => { useReader = !useReader; GM_setValue('pt_reader', useReader); $('pt-reader').classList.toggle('on', useReader); toast(useReader ? 'Reader включён' : 'Reader выключен'); };
function toast(m) { const t = $('pt-toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 3000); }
function setSt(c, t) { $('pt-st').className = 'st ' + c; $('pt-st').textContent = t; $('pt-toggle').className = c; $('pt-ttxt').textContent = t; }
function setBody(h) { body.innerHTML = h; }
function closePop() { document.querySelectorAll('.pt-pop').forEach(n => n.remove()); }
const stTitle = s => s === 'diff' ? 'Расхождение' : s === 'ok' ? 'Совпадает' : s === 'partial' ? 'Частичное совпадение' : 'Только у нас';
const stIcon = s => s === 'diff' ? '❌' : s === 'ok' ? '✔️' : s === 'partial' ? '⚠️' : '❕';
function marksHtml(items) { return (items || []).map(m => '<div class="pt-li ' + (m.ok ? 'pt-li-ok' : 'pt-li-diff') + '">' + (m.ok ? '✅' : '❌') + ' ' + esc(m.text) + '</div>').join(''); }
function makeInline(rec) {
const b = document.createElement('button'); b.type = 'button';
b.className = 'pt-inline pt-st-' + (rec.status === 'only_ours' ? 'partial' : rec.status);
b.textContent = stIcon(rec.status) + ' оф.'; b.title = stTitle(rec.status);
b.onclick = e => { e.preventDefault(); e.stopPropagation(); showPop(b, rec); };
return b;
}
function showPop(anchor, rec) {
closePop();
const p = document.createElement('div'); p.className = 'pt-pop pt-scroll';
const orig = rec.off || '—', tr = trText(orig);
let hint = '';
if (rec.status === 'diff') hint = '<br>На оф. сайте: <b>' + esc(tr || orig) + '</b>';
else if (rec.status === 'partial') hint = '<br>Часть пунктов не подтверждена оф. сайтом.';
else if (rec.status === 'only_ours') hint = '<br>Оф. сайт не публикует это поле.';
p.innerHTML = '<b>' + esc(rec.name) + '</b>' + (rec.offKey ? ' <span style="color:#7fa8b3;font-size:10px">↔ ' + esc(rec.offKey) + '</span>' : '') +
'<div class="lbl">У нас</div><div class="val">' + (rec.items ? marksHtml(rec.items) : esc(rec.ours || '—')) + '</div>' +
'<div class="lbl">Оф. — оригинал</div><div class="val off">' + esc(orig) + '</div>' +
(tr ? '<div class="lbl">Оф. — перевод</div><div class="val tr">' + esc(tr) + '</div>' : '') +
'<div class="verdict ' + rec.status + '"><b>' + stTitle(rec.status) + '</b>' + hint + '</div>' +
(rec.notes || []).map(n => '<div class="note">' + esc(n) + '</div>').join('') +
'<div class="act"><button class="cp">Копировать оригинал</button>' + (tr ? '<button class="cptr">Копировать перевод</button>' : '') + '<button class="sec cl">Закрыть</button></div>';
document.body.appendChild(p);
const r = anchor.getBoundingClientRect();
let left = r.left, top = r.bottom + 8;
if (top + 360 > innerHeight) top = Math.max(10, r.top - 370);
if (left + 480 > innerWidth) left = innerWidth - 490;
p.style.left = Math.max(10, left) + 'px'; p.style.top = Math.max(10, top) + 'px';
p.querySelector('.cp').onclick = () => { copyText(orig); p.querySelector('.cp').textContent = 'Скопировано ✓'; };
const ct = p.querySelector('.cptr'); if (ct) ct.onclick = () => { copyText(tr); ct.textContent = 'Скопировано ✓'; };
p.querySelector('.cl').onclick = closePop;
}
document.addEventListener('click', e => { if (!e.target.closest('.pt-pop,.pt-show,.pt-inline')) closePop(); });
window.addEventListener('keydown', e => { if (e.key === 'Escape') closePop(); });
function offCell(rec) {
const orig = rec.off || '—', tr = trText(orig);
return showTr && tr && tr !== orig ? '<span class="pt-off-tr">' + esc(tr) + '</span><span class="pt-off-orig">' + esc(orig) + '</span>' : '<span class="pt-off-tr">' + esc(orig) + '</span>';
}
function tableHtml(rows, all) {
const list = all ? rows : rows.filter(r => r.status !== 'ok');
if (!list.length) return '<div class="pt-empty">Расхождений не найдено ✔</div>';
return '<table class="pt-table"><thead><tr><th>Поле</th><th>У нас</th><th>Оф. сайт</th><th></th></tr></thead><tbody>' +
list.map(r => { const i = pops.length; pops.push(r);
return '<tr class="' + r.status + '"><td class="f">' + esc(r.name) + '</td><td>' + (r.items ? marksHtml(r.items) : esc(r.ours || '—')) + '</td><td>' + offCell(r) + '</td><td><button class="pt-show ' + r.status + '" data-pop="' + i + '">' + stIcon(r.status) + '</button></td></tr>'; }).join('') + '</tbody></table>';
}
function chips(rows) {
const d = rows.filter(r => r.status === 'diff').length, p = rows.filter(r => r.status === 'partial').length,
o = rows.filter(r => r.status === 'ok').length, n = rows.filter(r => r.status === 'only_ours').length;
return '<div class="pt-chips"><span class="pt-chip diff">расхожд. ' + d + '</span><span class="pt-chip partial">частично ' + p + '</span><span class="pt-chip ok">совпало ' + o + '</span><span class="pt-chip">только у нас ' + n + '</span><span class="pt-chip">полей ' + rows.length + '</span></div>';
}
function urlRow() { return '<div class="pt-urlrow"><input id="pt-url" placeholder="URL оф. карточки — вставьте и нажмите OK (запомнится)" value="' + esc(manualUrl) + '"><button class="pt-btn ghost" id="pt-urlgo">OK</button></div>'; }
function render() {
if (!last) return;
pops = [];
const R = last, off = R.official;
setBody('<div class="pt-meta"><b>' + esc(R.title) + '</b></div>' +
'<div class="pt-meta">Бренд: <b>' + esc((BRAND_CFG[R.brand] || {}).title || R.brand || '—') + '</b> · модель: <b>' + esc(R.model || '—') + '</b> · наших полей: ' + R.nOurs + '</div>' + urlRow() +
'<div class="pt-src"><div class="pt-src-head"><span>' + esc((BRAND_CFG[R.brand] || {}).title || 'Оф. сайт') + (off && off.specs ? ' · полей оф.: ' + Object.keys(off.specs).length : '') + '</span>' + (off && off.url ? '<a href="' + esc(off.url) + '" target="_blank">открыть оф.</a>' : '') + '</div>' +
(off && off.ok ? '<div style="padding:13px 15px">' + chips(R.rows) + '</div>' + tableHtml(R.rows) +
'<div class="pt-src-head" data-c="all" style="border-top:1px solid #11303c"><span>Все поля</span><span>' + R.rows.length + '</span></div><div data-b="all" style="display:none">' + tableHtml(R.rows, true) + '</div>'
: '<div style="padding:12px 15px"><div class="pt-warn">' + esc((off && off.why) || 'нет данных') + '</div></div>') + '</div>' +
'<div class="pt-src"><div class="pt-src-head" data-c="log"><span>Лог поиска</span><span>' + LOG.length + '</span></div><div data-b="log" style="display:' + (off && !off.ok ? 'block' : 'none') + '"><div class="pt-log">' + esc(LOG.join('\n')) + '</div></div></div>' +
'<div class="pt-actions"><button class="pt-btn" id="pt-csv">Скачать CSV</button><button class="pt-btn ghost" id="pt-copylog">Копировать диагностику</button><button class="pt-btn ghost" id="pt-rerun">Перепроверить</button><button class="pt-btn ghost" id="pt-cache">Сброс кэша</button></div>');
const ug = $('pt-urlgo'); if (ug) ug.onclick = () => { manualUrl = $('pt-url').value.trim(); GM_setValue('pt_manual_url', manualUrl); last = null; LOG.length = 0; runNow(); };
$('pt-rerun').onclick = () => { last = null; LOG.length = 0; runNow(); };
$('pt-cache').onclick = () => { try { GM_deleteValue('pt3_off:' + R.brand + ':' + (manualUrl || R.model)); GM_deleteValue('pt3_url:' + R.brand + ':' + R.model); if (typeof GM_listValues === 'function') GM_listValues().filter(k => k.startsWith('pt3_raw:')).forEach(k => GM_deleteValue(k)); } catch (e) {} toast('Кэш сброшен'); last = null; LOG.length = 0; runNow(); };
$('pt-csv').onclick = exportCsv;
const cb=$('pt-copylog');if(cb)cb.onclick=()=>{copyText(diagnosticReport());toast('Диагностика скопирована');};
body.querySelectorAll('.pt-show[data-pop]').forEach(b => b.onclick = e => { e.preventDefault(); e.stopPropagation(); showPop(b, pops[+b.dataset.pop]); });
body.querySelectorAll('[data-c]').forEach(h => h.onclick = () => { const b = body.querySelector('[data-b="' + h.dataset.c + '"]'); b.style.display = b.style.display === 'none' ? 'block' : 'none'; });
}
function updateSt() {
if (!last) return;
const d = last.rows.filter(r => r.status === 'diff').length, p = last.rows.filter(r => r.status === 'partial').length;
const nf = last.official && !last.official.ok ? 1 : 0;
setSt(nf ? 'miss' : d ? 'diff' : p ? 'miss' : 'ok', nf ? 'не найдено' : d ? d + ' расхожд.' : p ? p + ' частич.' : 'Сверка: совпало');
}
/* ===== v3.2.0 подсветка: перекраска строк значения внутри ячейки ===== */
function paintLines(valEl, rec) {
if (!valEl || !rec.items || !rec.items.length) return;
valEl.innerHTML = rec.items.map(m => '<span class="pt-line ' + (m.ok ? 'pt-line-ok' : 'pt-line-diff') + '">' + (m.ok ? '✔ ' : '✕ ') + esc(m.text) + '</span>').join('');
}
function highlight(rows) {
const ROWS = '.props-list__item, .characteristics__row, .product-info__props tr, table.props tr';
document.querySelectorAll(ROWS).forEach(row => {
if (row.closest('#pt-root')) return;
row.classList.remove('pt-row-ok', 'pt-row-diff', 'pt-row-partial');
row.querySelectorAll('.pt-inline').forEach(n => n.remove());
});
document.querySelectorAll(ROWS).forEach(row => {
if (row.closest('#pt-root')) return;
const n = row.querySelector('.props-list__item-value:first-child, .characteristics__name, th, td:first-child');
if (!n) return;
const name = clean(textOf(n)).replace(/:$/, '');
const rec = rows.find(r => norm(r.name) === norm(name));
if (!rec || rec.status === 'only_ours') return;
row.classList.add('pt-row-' + rec.status);
const valEl = row.querySelector('.props-list__item-value:nth-child(2), .characteristics__property, td:last-child');
paintLines(valEl, rec);
n.appendChild(makeInline(rec));
});
}
const CMP_ROW = '.compare-table-block__row.js-compare-row, .compare-table__row, .compare-row';
const CMP_NAME = '.js-compare-cell-title, .compare-table__name, th';
const CMP_CELL = '.js-compare-cell:not(.js-compare-cell-title), .compare-table__value, td:not(:first-child)';
const CMP_CARD = '.comparison-card.comparison__items-card, .comparison-card, .compare-item';
function parseCompare() {
const cards = [...document.querySelectorAll(CMP_CARD)];
const products = cards.map(c => {
const a = c.querySelector('a[href*=".html"]') || c.querySelector('a[href]');
return { title: clean(textOf(c.querySelector('[class*="title"]') || a || c)), href: a ? a.href : '', specs: {} };
}).filter(p => p.title);
if (!products.length) return { products: [], rows: [] };
const rows = [];
document.querySelectorAll(CMP_ROW).forEach(r => {
const n = r.querySelector(CMP_NAME); if (!n) return;
const name = clean(textOf(n)).replace(/:$/, ''); if (!name) return;
const cells = [...r.querySelectorAll(CMP_CELL)].slice(0, products.length);
cells.forEach((c, i) => { const v = clean(textOf(c)); if (v && products[i].specs[name] == null) products[i].specs[name] = v; });
rows.push({ name, cells });
});
return { products, rows };
}
function highlightCompare(packs, parsed) {
document.querySelectorAll(CMP_CELL).forEach(c => { c.classList.remove('pt-cell-ok', 'pt-cell-diff', 'pt-cell-partial'); c.querySelectorAll('.pt-inline').forEach(n => n.remove()); });
(parsed.rows || []).forEach(pr => {
pr.cells.forEach((cell, i) => {
const pk = packs[i]; if (!pk) return;
const rec = pk.rows.find(r => norm(r.name) === norm(pr.name));
if (!rec || rec.status === 'only_ours') return;
cell.classList.add('pt-cell-' + rec.status);
paintLines(cell, rec);
cell.appendChild(makeInline(rec));
});
});
}
const csvEsc = v => '"' + String(v == null ? '' : v).replace(/[\r\n]+/g, ' / ').replace(/"/g, '""') + '"';
function exportCsv() {
if (!last) return toast('Нет данных');
const head = ['URL', 'Бренд', 'Модель', 'Поле', 'У нас', 'Оф. поле', 'Оф. оригинал', 'Оф. перевод', 'Статус', 'Заметки'];
const lines = [head.map(csvEsc).join(';')];
const exportRows = last.type === 'compare' ? (last.items || []).flatMap(it => (it.rows || []).map(r => ({ ...r, brand: it.brand, model: it.model, sourceUrl: it.href }))) : last.rows.map(r => ({ ...r, brand: last.brand, model: last.model, sourceUrl: location.href }));
exportRows.forEach(r => lines.push([r.sourceUrl || location.href, (BRAND_CFG[r.brand] || {}).title || '', r.model || '', r.name,
r.items ? r.items.map(m => (m.ok ? '✅' : '❌') + ' ' + m.text).join(' | ') : r.ours, r.offKey || '', r.off || '', trText(r.off || '') || '', stTitle(r.status), (r.notes || []).join(' | ')].map(csvEsc).join(';')));
const blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
a.download = 'philips-tv-spec-' + (last.model || 'report') + '.csv';
document.body.appendChild(a); a.click(); a.remove();
setTimeout(() => URL.revokeObjectURL(a.href), 5000);
toast('CSV скачан');
}
async function runNow() {
$('pt-panel').classList.add('open');
setSt('wait', 'читаю…');
if (/\/compare\//.test(location.pathname)) { await runCompare(); return; }
const ours = parseOurs(document);
const brand = detectBrand(ours.specs, ours.title, location.pathname + location.search);
const model = extractModel(brand, ours.title, location.pathname + location.search, ours.specs);
log('[START] title="'+ours.title+'" brand='+brand+' model='+model+' localFields='+Object.keys(ours.specs).length+' page='+location.href);
let nOurs = 0, official;
try {
log('[TRACE] runNow: after START');
nOurs = Object.keys(ours.specs).filter(k => !SKIP.test(k)).length;
log('[TRACE] runNow: after local field count='+nOurs);
setBody('<div class="pt-meta"><b>' + esc(ours.title) + '</b></div><div class="pt-meta">Бренд: <b>' + esc((BRAND_CFG[brand] || {}).title || 'не определён') + '</b> · модель: <b>' + esc(model || '—') + '</b> · наших полей: ' + nOurs + '</div>' + urlRow() + '<div class="pt-meta" id="pt-step">Поиск оф. карточки…</div>');
log('[TRACE] runNow: after setBody');
const ug = $('pt-urlgo'); if (ug) ug.onclick = () => { manualUrl = $('pt-url').value.trim(); GM_setValue('pt_manual_url', manualUrl); last = null; LOG.length = 0; runNow(); };
const step = m => { const e = $('pt-step'); if (e) e.textContent = m; };
if (!brand) official = { ok: false, why: 'бренд не определён — автоматический поиск остановлен' };
else if (!manualUrl && !model) official = { ok: false, why: 'модель не определена — автоматический поиск остановлен, чтобы не выбрать чужой телевизор' };
else {
log('[TRACE] runNow: before loadOfficial');
try {
official = await Promise.race([
loadOfficial(brand || 'samsung', model, manualUrl, step),
new Promise(res => setTimeout(() => res({ ok: false, why: 'таймаут поиска' }), OVERALL_MS))
]);
log('[TRACE] runNow: loadOfficial settled ok='+!!official.ok+' why='+(official.why||''));
log('[RESULT DETAIL] url='+(official.url||'')+' cacheHit='+(official._cacheHit===true)+' source='+(official._source||'unknown')+' cacheKey='+(official._cacheKey||'')+' fields='+Object.keys(official.specs||{}).length);
if (brand === 'philips') {
  const sample = Object.entries(official.specs || {}).slice(0,30).map(([k,v]) => k+'='+String(v).replace(/\\s+/g,' ').slice(0,180));
  log('[RESULT FIELDS] '+(sample.join(' || ') || '(no fields)').slice(0,5200));
}
} catch (e) {
log('[RUN ERROR] loadOfficial: '+String(e && e.stack || e));
official = { ok: false, why: String(e && e.message || e) };
}
}
const rows = official.ok ? buildRows(ours.specs, official.specs) : [];
if (official.ok) highlight(rows);
last = { title: ours.title, brand, model, rows, official, nOurs };
render(); updateSt();
log('[TRACE] runNow: finished');
} catch (e) {
log('[RUN ERROR] '+String(e && e.stack || e));
setSt('bad', 'ошибка выполнения');
last = { title: ours.title, brand, model, rows: [], official: { ok:false, why:String(e && e.message || e) }, nOurs };
try { render(); updateSt(); } catch (_) {}
}
}
async function runCompare() {
setBody('<div class="pt-meta">Читаю товары со страницы сравнения…</div>');
let parsed = { products: [], rows: [] };
for (let i = 0; i < 12; i++) { parsed = parseCompare(); if (parsed.products.length) break; await sleep(700); }
if (!parsed.products.length) { setBody('<div class="pt-warn">Товары для сравнения не найдены.</div>'); setSt('', 'Сверка TV'); return; }
const packs = [], items = [];
for (let i = 0; i < parsed.products.length; i++) {
const p = parsed.products[i];
const brand = detectBrand(p.specs, p.title, p.href);
const model = extractModel(brand, p.title, p.href, p.specs);
setBody('<div class="pt-meta">Товар ' + (i + 1) + '/' + parsed.products.length + ': <b>' + esc(model || p.title) + '</b>…</div>');
let official;
try { official = brand && model ? await loadOfficial(brand, model, '', null) : { ok: false, why: !brand ? 'бренд не определён' : 'модель не определена — поиск остановлен' }; }
catch (e) { official = { ok: false, why: String(e && e.message || e) }; }
const rows = official.ok ? buildRows(p.specs, official.specs) : [];
packs.push({ rows, official });
items.push({ title: p.title, href: p.href, brand, model, rows, official });
}
highlightCompare(packs, parsed);
last = { type: 'compare', items, rows: [], official: items[0] ? items[0].official : null, title: 'Сравнение', brand: '', model: '', nOurs: 0 };
/* для compare рисуem сводку */
pops = [];
let html = '';
items.forEach(it => {
html += '<div class="pt-meta" style="margin-top:8px"><b>' + esc(it.title) + '</b> · ' + esc((BRAND_CFG[it.brand] || {}).title || '?') + ' · ' + esc(it.model || '—') + '</div>' +
'<div class="pt-src"><div class="pt-src-head"><span>' + esc(it.model || '') + '</span>' + (it.official.url ? '<a href="' + esc(it.official.url) + '" target="_blank">оф.</a>' : '') + '</div>' +
(it.official.ok ? '<div style="padding:13px 15px">' + chips(it.rows) + '</div>' + tableHtml(it.rows) : '<div style="padding:12px 15px"><div class="pt-warn">' + esc(it.official.why || 'не найдено') + '</div></div>') + '</div>';
});
setBody(html + '<div class="pt-actions"><button class="pt-btn" id="pt-csv">Общий CSV</button><button class="pt-btn ghost" id="pt-rerun">Перепроверить</button></div>');
$('pt-csv').onclick = exportCsv;
$('pt-rerun').onclick = () => { last = null; LOG.length = 0; runNow(); };
body.querySelectorAll('.pt-show[data-pop]').forEach(b => b.onclick = e => { e.preventDefault(); e.stopPropagation(); showPop(b, pops[+b.dataset.pop]); });
const d = items.reduce((s, it) => s + it.rows.filter(r => r.status === 'diff').length, 0);
setSt(d ? 'diff' : 'ok', d ? d + ' расхожд.' : 'Сверка: совпало');
}
function init() {
if (!/philips-tv\.ru$/.test(location.hostname.replace(/^www\./, ''))) return;
try { GM_registerMenuCommand('Сверить с оф. сайтом бренда', runNow); } catch (e) {}
setSt('', 'Сверка TV v' + VER);
}
init();
})();
) value = value[3];
else if (Array.isArray(value) && /^\d+$/.test(part)) value = value[Number(part)];
else value = value[part];
}
if (typeof value === 'string' && value[0] === '$' && !/^\$L/.test(value)) return philipsFlightResolve(value, rows, depth + 1);
return value;
}
function philipsExpandFlight(value, rows, depth) {
depth = depth || 0;
if (depth > 18 || value == null) return value;
if (typeof value === 'string') {
const resolved = philipsFlightResolve(value, rows, 0);
return resolved === value ? value : philipsExpandFlight(resolved, rows, depth + 1);
}
if (Array.isArray(value)) return value.map(x => philipsExpandFlight(x, rows, depth + 1));
if (typeof value === 'object') {
const out = {};
Object.keys(value).forEach(k => { out[k] = philipsExpandFlight(value[k], rows, depth + 1); });
return out;
}
return value;
}
function philipsCollectFlightSpecs(root, into) {
let added = 0;
const seen = new Set();
const scalar = x => x == null ? '' : (typeof x === 'string' || typeof x === 'number' || typeof x === 'boolean') ? clean(String(x)) : Array.isArray(x) && x.every(y => y == null || ['string','number','boolean'].includes(typeof y)) ? clean(x.filter(y => y != null).join('; ')) : '';
const walk = (node, depth) => {
if (!node || typeof node !== 'object' || depth > 22 || seen.has(node)) return;
seen.add(node);
if (Array.isArray(node)) { node.forEach(x => walk(x, depth + 1)); return; }
for (const [k,val] of Object.entries(node)) {
if (OFF_SET.has(norm(k))) { const v = scalar(val); if (v && !(k in into)) { into[k] = v; added++; } }
}
const nameKeys = ['name','label','title','key','attributeName','specificationName','featureName'];
const valueKeys = ['value','val','text','attributeValue','specificationValue','featureValue','displayValue','values'];
let name = '';
for (const k of nameKeys) { const v = scalar(node[k]); if (v && OFF_SET.has(norm(v))) { name = v; break; } }
if (name) for (const k of valueKeys) { const v = scalar(node[k]); if (v && !(name in into)) { into[name] = v; added++; break; } }
Object.values(node).forEach(x => walk(x, depth + 1));
};
walk(root, 0);
return {added};
}
function grabNextFlight(doc, into) {
let chunks = 0, decodedBytes = 0, useful = 0;
const flightRows = {}, flightPayloads = [];
doc.querySelectorAll('script:not([src])').forEach(sc => {
const t = sc.textContent || '';
if (!/__next_f|TURBOPACK/.test(t)) return;
const re = /self\.__next_f\.push\(\[1,"((?:\\.|[^"\\])*)"\]\)/g;
let m;
while ((m = re.exec(t))) {
let payload = '';
try { payload = JSON.parse('"' + m[1] + '"'); } catch (e) { continue; }
chunks++; decodedBytes += payload.length; flightPayloads.push(payload);
const before = Object.keys(into).length;
// Parse Flight row boundaries before decoding the outer string: decoded row values may contain real newlines.
m[1].split(/(?<!\\)\\n/).forEach(encodedLine => {
const rm = /^([0-9a-f]+):(.*)$/i.exec(encodedLine);
if (!rm) return;
try {
const rowText = JSON.parse('"'+rm[2]+'"');
flightRows[rm[1].toLowerCase()] = JSON.parse(rowText);
} catch (e) {}
});
parseJsonFragments(payload, into);
const recovered = payload.replace(/\\u003c/gi,'<').replace(/\\u003e/gi,'>').replace(/\\u0026/gi,'&').replace(/\\u0022/gi,'"').replace(/\\u0027/gi,"'");
if (/<(?:html|body|main|section|div|table|dl|p|span)\b/i.test(recovered)) {
try {
const fd = new DOMParser().parseFromString(recovered, 'text/html');
const fp = parsePhilips(fd);
Object.keys(fp).forEach(k => { if (!(k in into)) into[k] = fp[k]; });
} catch (e) {}
}
const pairs = recovered.matchAll(/"([^"\\]{2,120})"\s*:\s*"([^"\\]{1,500})"/g);
for (const p of pairs) {
const k = clean(p[1]), v = clean(p[2]);
if (k && v && /spec|resolution|refresh|display|picture|audio|hdmi|usb|ambilight|power|weight|dimension|screen|tuner|connect|sound|energy|panel|video|processor/i.test(k) && !(k in into)) into[k] = v;
}
if (/specification|technicalSpec|technical-spec|Panel resolution|Native refresh rate|Picture\/Display|Tuner\/Reception/i.test(payload)) useful++;
if (/specification|technicalSpec|technical-spec|Panel resolution|Native refresh rate|Picture\/Display|Tuner\/Reception/i.test(payload)) {
const terms = [/technical[- ]specification/ig,/specification/ig,/Panel resolution/ig,/Native refresh rate/ig,/Picture\/Display/ig,/Tuner\/Reception/ig,/Ambilight/ig,/HDMI/ig];
const snippets = [];
for (const re2 of terms) { const mm = re2.exec(recovered); if (mm) { const at = mm.index; snippets.push(recovered.slice(Math.max(0,at-420),Math.min(recovered.length,at+1100)).replace(/\s+/g,' ')); } }
const rows = recovered.match(/.{0,180}(?:technicalSpec|technical-spec|specification|Panel resolution|Native refresh rate).{0,420}/ig) || [];
log('[FLIGHT SAMPLE] fieldsAdded=' + (Object.keys(into).length-before) + ' samples=' + snippets.length + ' rows=' + rows.length + ' ' + snippets.slice(0,5).join(' || ').slice(0,5200));
}
}
});
let refCount = 0, resolvedCount = 0, flightAdded = 0, refSamples = [];
for (const payload of flightPayloads) {
const refs = payload.match(/"[^"]+"\s*:\s*"(\$[0-9a-f]+(?::[A-Za-z0-9_$-]+)*)"/ig) || [];
for (const raw of refs) {
const rm = /"(?:[^"]+)"\s*:\s*"(\$[0-9a-f]+(?::[A-Za-z0-9_$-]+)*)"/i.exec(raw);
if (!rm) continue;
const ref = rm[1]; refCount++;
const resolved = philipsFlightResolve(ref, flightRows, 0);
if (resolved !== ref && resolved !== undefined) {
resolvedCount++;
if (refSamples.length < 5) refSamples.push(ref + ' => ' + (Array.isArray(resolved) ? 'array['+resolved.length+']' : typeof resolved === 'object' ? 'object{'+Object.keys(resolved).slice(0,12).join(',')+'}' : String(resolved).slice(0,100)));
flightAdded += philipsCollectFlightSpecs(philipsExpandFlight(resolved, flightRows, 0), into).added;
}
}
}
const row42 = flightRows['42'];
let specProbe = 'row42='+(!row42?'missing':Array.isArray(row42)?'array['+row42.length+']':'type='+typeof row42);
const part4 = Array.isArray(row42) ? row42[4] : undefined;
specProbe += ' part4='+(!part4?'empty':Array.isArray(part4)?'array['+part4.length+']':typeof part4==='object'?'object{'+Object.keys(part4).slice(0,12).join(',')+'}':String(part4).slice(0,140));
try {
const probe = philipsFlightResolve('$42:4:props:content:specification', flightRows, 0);
specProbe += ' spec='+(!probe?'empty':Array.isArray(probe)?'array['+probe.length+']':typeof probe==='object'?'object{'+Object.keys(probe).slice(0,20).join(',')+'}':String(probe).slice(0,120));
} catch(e) { specProbe += ' error='+String(e).slice(0,160); }
log('[FLIGHT SPEC REF] rows=' + Object.keys(flightRows).length + ' refs=' + refCount + ' resolved=' + resolvedCount + ' added=' + flightAdded + ' ' + specProbe + ' ' + refSamples.join(' || '));
return {chunks,decodedBytes,useful,rows:Object.keys(flightRows).length,refs:refCount,resolved:resolvedCount,fields:Object.keys(into).length};
}
function grabJson(doc, into) {
doc.querySelectorAll('script[type="application/ld+json"]').forEach(sc => { try { jsonPairs(JSON.parse(sc.textContent || 'null'), into); } catch (e) {} });
doc.querySelectorAll('script:not([src])').forEach(sc => {
const t = sc.textContent || '';
if (t.length < 300 || t.length > 5000000) return;
if (!/specification|technicalSpec|TPV_TVP|"features"|"attributes"|"specs"/i.test(t)) return;
parseJsonFragments(t,into);
});
}
function parseSamsung(doc) {
const s = {};
doc.querySelectorAll('.pdd32-product-spec__item').forEach(it => {
const g = clean(textOf(it.querySelector('.pdd32-product-spec__toggle-cta')));
it.querySelectorAll('li.pdd32-product-spec__content-item').forEach(li => {
const t = li.querySelector('.pdd32-product-spec__content-item-title');
const ds = li.querySelectorAll('.pdd32-product-spec__content-item-desc');
const v = [...ds].map(d => clean(textOf(d))).filter(Boolean).join('; ');
const n = t ? clean(textOf(t)) : g;
if (n && v && !(n in s)) s[n] = v;
});
});
doc.querySelectorAll('li[class*="pdd43-master-compare__feature-item--1"]').forEach(li => {
const n = clean(textOf(li.querySelector('[class*="feature-title-text"]')));
const v = clean(textOf(li.querySelector('[class*="feature-value"]')));
if (n && v && !(n in s)) s[n] = v;
});
return s;
}
function parseLG(doc) {
const s = {};
doc.querySelectorAll('.tech-spacs dl, dl').forEach(dl => {
const dt = dl.querySelector('dt'), dd = dl.querySelector('dd');
if (dt && dd) { const n = clean(textOf(dt)), v = clean(textOf(dd)); if (n && v && !(n in s)) s[n] = v; }
});
doc.querySelectorAll('table tr').forEach(tr => {
const c = tr.querySelectorAll('th,td');
if (c.length >= 2) { const n = clean(textOf(c[0])), v = clean(textOf(c[c.length - 1])); if (n && v && n.length < 90 && !(n in s)) s[n] = v; }
});
return s;
}
function parseTCL(doc) {
const s = {};
doc.querySelectorAll('.feature-item').forEach(it => {
const n = clean(textOf(it.querySelector('.feature-item-name')));
const v = clean(textOf(it.querySelector('.feature-item-value')));
if (n && v && !(n in s)) s[n] = v;
});
doc.querySelectorAll('[class*="spec"] [class*="item"], [class*="param"]').forEach(it => {
const n = it.querySelector('[class*="name"],[class*="title"],dt,th');
const v = it.querySelector('[class*="value"],[class*="desc"],dd,td');
if (n && v) { const a = clean(textOf(n)), b = clean(textOf(v)); if (a && b && a !== b && a.length < 90 && !(a in s)) s[a] = b; }
});
doc.querySelectorAll('table tr').forEach(tr => {
const c = tr.querySelectorAll('th,td');
if (c.length >= 2) { const n = clean(textOf(c[0])), v = clean(textOf(c[c.length - 1])); if (n && v && n.length < 90 && !(n in s)) s[n] = v; }
});
return s;
}
function parsePhilips(doc) {
const s = {};
doc.querySelectorAll('p[data-testid^="specification-section-item"]').forEach(p => {
const n = clean(textOf(p));
const box = p.nextElementSibling;
const v = box ? clean(textOf(box)) : '';
if (n && v && n !== v && !(n in s)) s[n] = v;
});
if (Object.keys(s).length < 8) {
doc.querySelectorAll('[data-testid^="specification-section-"]').forEach(sec => {
if (/-header$/.test(sec.getAttribute('data-testid') || '')) return;
const ps = [...sec.querySelectorAll('p')].map(p => clean(textOf(p))).filter(Boolean);
for (let i = 0; i < ps.length - 1; i++) {
const n = ps[i], v = ps[i + 1];
if (n && v && n !== v && n.length < 90 && !(n in s)) { s[n] = v; i++; }
}
});
}
doc.querySelectorAll('dt').forEach(dt => {
const dd = dt.nextElementSibling;
if (dd && dd.tagName === 'DD') { const n = clean(textOf(dt)), v = clean(textOf(dd)); if (n && v && !(n in s)) s[n] = v; }
});
// Philips regional pages may render specifications as ordinary tables or label/value blocks.
doc.querySelectorAll('table tr').forEach(tr => {
const cells = [...tr.querySelectorAll('th,td')].map(x => clean(textOf(x))).filter(Boolean);
if (cells.length >= 2) { const n = cells[0], v = cells.slice(1).join('; '); if (n.length < 120 && v && n !== v && !(n in s)) s[n] = v; }
});
doc.querySelectorAll('[class*="specification"], [class*="technical-spec"], [class*="specification-item"], [data-testid*="specification"]').forEach(el => {
const parts = [...el.querySelectorAll('p,span,div,dt,dd,th,td')].map(x => clean(textOf(x))).filter(Boolean);
if (parts.length >= 2) { const n = parts[0], v = parts.slice(1).join('; '); if (n.length < 120 && v && n !== v && !(n in s)) s[n] = v; }
});
return s;
}
const OFF_NAMES = ['размер экрана','диагональ экрана','диагональ экрана (дюймы)','диагональ экрана (в метрической системе)','разрешение','разрешение экрана','разрешение панели','частота обновления экрана','частота обновления','собственная частота обновления','переменная частота обновления','технология dlg','антибликовое покрытие','тип продукта','тип экрана','отображать','цветовой диапазон','управление подсветкой изображения','микро затемнение','микрозатемнение','процессор изображения','система обработки изображений','масштабирование изображения','hdr (расширенный динамический диапазон)','тип hdr','hdr 10+','hdr ремастеринг','ии hdr-ремастеринг','контрастность','угол обзора','усилитель контрастности','улучшение плавности передачи движения','улучшение динамического изображения','умная калибровка','авто калибровка','ии улучшение изображения','улучшение изображения','усилитель цвета','режим режиссер','filmmaker mode™','режим eyecomfort','динамическое отображение тонов','жанр контента (ии)','ai picture pro','qft (быстрая транспортировка кадров)','dolby atmos','звук, следующий за объектом','samsung q-symphony','вых. мощность звука (ср.кв.значение)','выходная мощность','выходная мощность (среднеквадратичная)','тип динамика','система динамиков','аудио','конфигурация динамиков','технология усиления голоса','алгоритм обработки голоса (clear voice pro)','функция адаптивная громкость','режим 360 аудио','управление звуком с ии','кодек','аудио кодек','направленность динамиков','одновременный аудио-выход','операционная система','операционная система (ос)','ос','веб-браузер','поддержка функции multi view','функция «мультивью» (multi view, два вида контента на экране)','поддержка apple airplay','работает с apple airplay','общий доступ к хранилищу','генеративные обои','karaoke микрофон','google cast','режим футбол','приложения для smarttv*','размер памяти (флэш-память)*','интерактивное телевидение','голосовой помощник*','панель управления игрой','поддержка tts','автовключение игрового режима (allm)','allm (режим низкой задержки)','улучшение изображения в играх','улучшение видимости темных сцен','игры с поддержкой переменной частоты обновления (vrr)','vrr (переменная смена кадров)','окружающий звук','ультраширокий обзор в игровом режиме','игровая панель','режим отображения карты мира для minecraft','технология freesync amd','freesync совместимость (amd)','g-sync совместимость (nvidia)','g-sync','оптимизация визуальных эффектов в hdr-играх','автоматический выбор ии настроек для игр','оптимизатор игр с ии','режим hgig','время отклика','цифровое телевещание','цифровое телевидение','аналоговый тюнер','аналоговый тв-прием','разъем для карточки ci','передача данных (data broadcasting)','поддержка приложения tv key','телетекст','телетекст (ttxt)','поддержка hevc','индикация уровня сигнала','электронный телегид','поддержка функции записи программ (pvr)','управление ip адресом','выбор языка','hdmi','hdmi-вход','количество hdmi-подключений','usb','usb-вход','количество usb-накопителей','порт ethernet (lan)','ethernet-вход','цифровой аудиовыход (оптический)','передача цифрового звука (spdif)','антенный вход (наземное/кабельное тв)','вход для антены/кабеля (rf)','сервисный разъем ( rs-232c )','ci слот','ci-слот','wi-fi','беспроводное соединение','поддержка bluetooth','bluetooth','anynet плюс (hdmi-cec)','simplink (hdmi cec)','easylink (hdmi-cec)','hdmi с каналом возврата звука','обратный звуковой канал (hdmi)','hdmi arc','функции hdmi 2.1','функции hdmi','внешний модуль для подключений','устройство беспроводной передачи данных (zero connect box)','дизайн','тип рамки','цвет передней панели','цвета телевидения','тип подставки','дизайн стенда','цвет подставки','режим «картина»','магазин искусства','датчик движения (в режиме «картина»)','блок питания','сетевое питание','питание','энергопотребление (макс.)','класс энергоэффективности','энергетический класс для sdr','энергопотребление (в режиме ожидания)','потребление в режиме ожидания (вт)','потребление энергии в режиме ожидания','потребляемая мощность (типичное значение)','годовое энергопотребление (eu стандарт)','автовыключение питания','функция автоэкономии энергопотребления','функции энергосбережения','датчик освещенности','размеры в упаковке (шxвxг)','размер в упаковке (шxвxг)','упаковочная коробка (ш x в x г)','размеры с подставкой (шxвxг)','размер с подставкой (шxвxг)','телевизор с подставкой (ш x в x г)','размер без подставки (шxвxг)','телевизор без подставки (ш x в x г)','подставка (основная) (шxг)','спецификации vesa','крепление стандарта vesa (шxв)','совместимость с настенным креплением','вес в упаковке','вес, включая упаковку.','вес с подставкой','вес телевизора с подставкой','вес без подставки','вес телевизора без подставки','поддержка крепления без зазора','поддержка опциональных подставок (y20 studio)','поддержка дополнительных рамок (the frame)','инструкция пользователя','совместимость с тонким настенным кронштейном full motion slim (y22)','сетевой кабель','поддержка slimfit cam','модуль zigbee / thread','функции ambilight','версия с подсветкой ambilight','форматы воспроизведения видео','форматы воспроизведения музыки','поддержка форматов субтитров','форматы воспроизведения изображений','улучшение звука','характеристики наушников','звуковой движок','hdmi макс. значение input rate','разрешение - частота обновления'];
const OFF_SET = new Set(OFF_NAMES.map(norm));
function parseReader(text) {
const s = {};
const raw = String(text || '').replace(/\r/g, '');
raw.split('\n').forEach(line => {
if (!/\|/.test(line) || /TURBOPACK|__next_f|globalThis|self\.|function\s*\(|webpack|sourceMappingURL/i.test(line)) return;
const c = line.split('|').map(x => clean(x.replace(/\*\*/g, ''))).filter(Boolean);
if (c.length >= 2 && c[0].length < 90 && !/^[-: ]+$/.test(c[0]) && !(c[0] in s) && (OFF_SET.has(norm(c[0])) || (c[0].length > 2 && c[0].length < 65 && !/[{};=<>()[\]]/.test(c[0])))) s[c[0]] = c.slice(1).join('; ');
});
const lines = raw.split('\n').map(l => clean(l.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/^[#>*\-\s]+/, '').replace(/\*\*/g, ''))).filter(Boolean);
for (let i = 0; i < lines.length; i++) {
const n = norm(lines[i]);
if (!OFF_SET.has(n) || lines[i].length > 90) continue;
for (let j = i + 1; j < Math.min(i + 4, lines.length); j++) {
const cand = lines[j];
if (OFF_SET.has(norm(cand))) break;
if (/^(image|img|!\[|http)/i.test(cand) || cand.length > 400) continue;
if (!(lines[i] in s)) s[lines[i]] = cand;
break;
}
}
return s;
}
async function extractSpecs(brand, page, url) {
const cfg = BRAND_CFG[brand];
let specs = {};
if(brand==='philips') log('[PARSE INPUT] via='+(page.via||'?')+' url='+(page.url||url)+' bytes='+(page.html||'').length);
const isHtml = /<html|<!doctype|<div|<p[\s>]/i.test(page.html.slice(0, 5000));
if (isHtml) {
const doc = new DOMParser().parseFromString(page.html, 'text/html');
specs = cfg.parse(doc);
const domCount=Object.keys(specs).length;
grabJson(doc, specs);
if(brand==='philips'){const nd=grabNextFlight(doc,specs);log('[NEXT FLIGHT] '+JSON.stringify(nd));}
if(brand==='philips'){const d=diagHtml(page.html);log('[PARSE DOM] DOM='+domCount+' after embedded JSON/Next='+Object.keys(specs).length+' title="'+d.title+'" selectors='+JSON.stringify(d.counts));}
if (brand === 'tcl' && Object.keys(specs).length < 8) {
const api = doc.querySelector('#product-spec-component[data-api]');
const p = api && api.getAttribute('data-api');
if (p) { const r = await gmFetch('https://www.tcl.com' + p, 20000); if (r.status === 200 && r.text) { try { jsonPairs(JSON.parse(r.text), specs); log('✓ TCL data-api'); } catch (e) {} } }
}
if (Object.keys(specs).length < cfg.minSpecs) {
const before=Object.keys(specs).length;
const rd = parseReader(visibleDocText(doc));
Object.keys(rd).forEach(k => { if (!(k in specs)) specs[k] = rd[k]; });
if(brand==='philips') log('[PARSE TEXT FALLBACK] before='+before+' found='+Object.keys(rd).length+' after='+Object.keys(specs).length+' fields='+Object.keys(rd).slice(0,15).join(' | '));
}
} else specs = parseReader(page.html);
if (Object.keys(specs).length < cfg.minSpecs && useReader && page.via !== 'reader') {
log('мало полей (' + Object.keys(specs).length + ') → reader+wait');
const hdr = { 'X-Return-Format': 'html', 'X-Timeout': '28' };
if (cfg.waitSel) hdr['X-Wait-For-Selector'] = cfg.waitSel;
const rr = await gmFetch(READER(url), 60000, hdr);
if(brand==='philips'){log('[READER HTTP] status='+rr.status+' bytes='+(rr.text||'').length);if(rr.text){const d=diagHtml(rr.text);log('[READER HTML] title="'+d.title+'" selectors='+JSON.stringify(d.counts));d.hints.forEach(h=>log('[READER hint] '+h));}}
if (rr.status === 200 && rr.text) {
let add = {};
if (/<html|<div|<p[\s>]/i.test(rr.text.slice(0, 4000))) { const d2 = new DOMParser().parseFromString(rr.text, 'text/html'); add = cfg.parse(d2); grabJson(d2, add); if(brand==='philips'){const nd2=grabNextFlight(d2,add);log('[READER NEXT FLIGHT] '+JSON.stringify(nd2));} }
const rd = parseReader((/<html|<body/i.test(rr.text) ? visibleDocText(new DOMParser().parseFromString(rr.text,'text/html')) : rr.text));
Object.keys(rd).forEach(k => { if (!(k in add)) add[k] = rd[k]; });
Object.keys(add).forEach(k => { if (!(k in specs)) specs[k] = add[k]; });
log('reader дал +' + Object.keys(add).length + '; итог=' + Object.keys(specs).length + '; поля=' + Object.keys(add).slice(0,30).join(' | '));
}
}
if (brand === 'philips' && Object.keys(specs).length < cfg.minSpecs) {
const alt = url.replace(/\/?$/, '') + '/specifications';
log('Philips: пробую /specifications');
const p2 = await getPage(alt, true, cfg.waitSel);
log('[ALT SPEC] url='+alt+' via='+(p2.via||'—')+' err='+!!p2.err+' 404='+!!p2.nf+' bytes='+(p2.html||'').length);
if (p2.html) {
const d3 = new DOMParser().parseFromString(p2.html, 'text/html');
const a3 = parsePhilips(d3); grabJson(d3, a3);
Object.keys(a3).forEach(k => { if (!(k in specs)) specs[k] = a3[k]; });
log('[ALT SPEC PARSE] fields='+Object.keys(a3).length+' '+Object.keys(a3).slice(0,25).join(' | ')+'; total='+Object.keys(specs).length);
} else log('[ALT SPEC] no HTML returned');
}
log('[PARSE FINAL] total='+Object.keys(specs).length+' fields='+Object.keys(specs).slice(0,60).join(' | '));
return specs;
}

/* ==================== ПОИСК КАРТОЧКИ ==================== */
function philipsBaseModel(model) {
return String(model || '').trim().replace(/\/(?:12|10|11|13|16)$/i, '').replace(/[^a-z0-9]/gi, '').toLowerCase();
}
function philipsProductUrl(url, model) {
try {
const u = new URL(url);
const host = u.hostname.toLowerCase().replace(/^www\./, '');
if (!['philips.co.uk','philips.com','philips.bg','philips.ua','acc.philips.ua','philips.ie','acc.philips.ie'].includes(host)) return false;
const path = decodeURIComponent(u.pathname || '').toLowerCase();
return /^\/(?:[a-z]{2}\/)?c-p\//.test(path) && path.replace(/[^a-z0-9]/g, '').includes(philipsBaseModel(model));
} catch (e) { return false; }
}
function philipsHtmlIdentifiesModel(html, model) {
const base = philipsBaseModel(model);
if (!base) return false;
const t = String(html || '');
const parts = [];
const title = t.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
if (title) parts.push(title[1]);
const h1 = t.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i);
if (h1) parts.push(h1[1]);
const og = t.match(/<meta\b[^>]*property=["']og:title["'][^>]*content=["']([^"']+)/i);
if (og) parts.push(og[1]);
return parts.join(' ').toLowerCase().replace(/&amp;/g, '&').replace(/[^a-z0-9]/g, '').includes(base);
}
function philipsCanonical(html) {
const t = String(html || '');
const m = t.match(/<link\b[^>]*rel=["']canonical["'][^>]*href=["']([^"']+)/i) ||
t.match(/<meta\b[^>]*property=["']og:url["'][^>]*content=["']([^"']+)/i) ||
t.match(/<link\b[^>]*href=["']([^"']+)["'][^>]*rel=["']canonical["']/i);
if (!m) return '';
return m[1].replace(/&amp;/g, '&').replace(/\\u0026/g, '&');
}
function philipsProductLinks(html, model) {
const base = philipsBaseModel(model);
if (!base) return [];
const text = decodeUrls(String(html || '')).replace(/&amp;/g, '&');
const found = [];
const re = /https?:\/\/(?:www\.)?(?:philips\.(?:co\.uk|com|bg|ua|ie)|acc\.philips\.(?:ua|ie))\/[^\s"'<>)]*|(?:https?:)?\/\/(?:www\.)?(?:philips\.(?:co\.uk|com|bg|ua)|acc\.philips\.ua)\/[^\s"'<>)]*|\/c-p\/[A-Za-z0-9_./%-]+/gi;
let m;
while ((m = re.exec(text))) {
let u = m[0].replace(/[),;]+$/g, '');
if (u.startsWith('//')) u = 'https:' + u;
if (u.startsWith('/')) u = 'https://www.philips.co.uk' + u;
try { u = new URL(u).href; } catch (e) { continue; }
if (philipsProductUrl(u, model) && !found.includes(u)) found.push(u);
}
return found;
}
async function verifyPhilipsCandidate(candidate, model, step) {
if (!philipsProductUrl(candidate, model)) return null;
const p = await getPage(candidate, true, BRAND_CFG.philips.waitSel);
if (!p.html) return null;
const canonical = philipsCanonical(p.html);
const finalUrl = p.url && !/^https?:\/\/r\.jina\.ai/i.test(p.url) ? p.url : '';
const target = canonical || (finalUrl && philipsProductUrl(finalUrl, model) ? finalUrl : '');
const hay = (decodeUrls(p.html) + ' ' + candidate + ' ' + target).toLowerCase().replace(/[^a-z0-9]/g, '');
if (!hay.includes(philipsBaseModel(model))) return null;
if (target && philipsProductUrl(target, model)) return target;
if (finalUrl && !philipsProductUrl(finalUrl, model)) {
if (step) step('Philips перенаправил карточку в каталог — проверяю исходную товарную ссылку через Reader');
const rr = await gmFetch(READER(candidate), 55000, { 'X-Return-Format': 'html', 'X-Timeout': '28', 'X-Wait-For-Selector': BRAND_CFG.philips.waitSel });
if (rr.status === 200 && rr.text) {
const canon2 = philipsCanonical(rr.text);
if (canon2 && philipsProductUrl(canon2, model)) return canon2;
const body = decodeUrls(rr.text).toLowerCase().replace(/[^a-z0-9]/g, '');
if (philipsHtmlIdentifiesModel(rr.text, model) && /\/c-p\//i.test(rr.text)) return candidate;
}
return null;
}
if (!finalUrl && /\/c-p\//i.test(p.html)) return candidate;
return null;
}
async function findCard(brand, model, onStep) {
if (!brand || !BRAND_CFG[brand] || !model || clean(model).length < 5) { log('Поиск отменён: бренд или модель не определены'); return null; }
const cfg = BRAND_CFG[brand];
const ck = 'url:v3:' + brand + ':' + model;
const hit = cGet(ck);
if (hit && (brand !== 'philips' || philipsProductUrl(hit, model))) return hit;
const step = m => { log(m); if (onStep) onStep(m); };
if (brand === 'philips') {
const base = philipsBaseModel(model);
const candidates = [];
// Точные официальные карточки Philips для 75MLED810/12.
if (base === '75mled810') candidates.push(
'https://acc.philips.ua/ru/c-p/75MLED810_12/qd-miniled-4k-tv',
'https://www.philips.bg/c-p/75MLED810_12/qd-miniled-4k-tv',
'https://acc.philips.ie/c-p/75MLED810_12/qd-miniled-4k-tv',
'https://www.philips.ie/c-p/75MLED810_12/qd-miniled-4k-tv',
'https://www.philips.co.uk/c-p/75MLED810_12/-'
);
if (base === '55oled910') candidates.push('https://www.philips.co.uk/c-p/55OLED910_12/oled-4k-ambilight-tv');
for (const mv of modelVariants(brand, model)) {
const u = mv.replace('/', '_');
candidates.push(
'https://www.philips.co.uk/c-p/' + u + '/',
'https://www.philips.co.uk/c-p/' + u.toLowerCase() + '/',
'https://www.philips.co.uk/c-p/' + u + '_12/',
'https://www.philips.co.uk/c-p/' + u + '_12',
'https://www.philips.com/c-p/' + u + '/',
'https://www.philips.com/c-p/' + u + '_12/'
);
}
for (const u of [...new Set(candidates)]) {
step('Philips: проверяю точную карточку ' + u.replace(/^https?:\/\//, '').slice(0, 76));
const found = await verifyPhilipsCandidate(u, model, step);
if (found) { cSet(ck, found); return found; }
}
const queries = [...new Set([model, base, base + ' TV', base + ' Philips'])];
for (const q of queries) {
for (const u of [
'https://www.philips.co.uk/c-w/search?q=' + encodeURIComponent(q),
'https://www.philips.co.uk/search?q=' + encodeURIComponent(q),
'https://html.duckduckgo.com/html/?q=' + encodeURIComponent('site:philips.co.uk/c-p/ ' + q),
'https://www.bing.com/search?q=' + encodeURIComponent('site:philips.co.uk/c-p/ ' + q)
]) {
step('Philips: ищу точную карточку по запросу ' + q);
let page = await getPage(u, true, null);
if (!page.html) continue;
const links = philipsProductLinks(page.html, model);
for (const link of links) {
const found = await verifyPhilipsCandidate(link, model, step);
if (found) { cSet(ck, found); return found; }
}
if (useReader) {
const rr = await gmFetch(READER(u), 45000, { 'X-Return-Format': 'html' });
if (rr.status === 200 && rr.text) {
for (const link of philipsProductLinks(rr.text, model)) {
const found = await verifyPhilipsCandidate(link, model, step);
if (found) { cSet(ck, found); return found; }
}
}
}
}
}
step('Philips: точная карточка не подтверждена; каталог не выдаю за модель');
return null;
}
for (const mv of modelVariants(brand, model)) {
const core = mv.toLowerCase().replace(/[^a-z0-9]/g, '');
for (const u of (cfg.guess ? cfg.guess(mv) : [])) {
step('URL: ' + u.replace(/^https?:\/\//, '').slice(0, 74));
const r = await getPage(u, false, cfg.waitSel);
const htmlCore = r.html ? decodeUrls(r.html).toLowerCase().replace(/[^a-z0-9]/g, '') : '';
if (r.html && core.length >= 6 && htmlCore.includes(core)) { cSet(ck, r.url || u); return r.url || u; }
}
}
for (const mv of modelVariants(brand, model)) {
for (const u of cfg.search(mv)) {
step('Поиск: ' + u.replace(/^https?:\/\//, '').slice(0, 74));
const r = await getPage(u, true, null);
if (r.html) { const l = linksWith(cfg.host, mv.toLowerCase().replace('/', '_'), r.html).concat(linksWith(cfg.host, mv.toLowerCase(), r.html)); if (l.length) { cSet(ck, l[0]); return l[0]; } }
}
}
for (const p of cfg.cats) {
const u = cfg.origin + p;
step('Категория: ' + p);
const r = await getPage(u, true, null);
if (r.html) { for (const mv of modelVariants(brand, model)) { const l = linksWith(cfg.host, mv.toLowerCase(), r.html); if (l.length) { cSet(ck, l[0]); return l[0]; } } }
}
const qs = ['site:' + cfg.host + ' ' + model, cfg.title + ' ' + model + ' характеристики', cfg.title + ' ' + model];
for (const q of qs) {
for (const u of ['https://html.duckduckgo.com/html/?q=' + encodeURIComponent(q), 'https://lite.duckduckgo.com/lite/?q=' + encodeURIComponent(q), 'https://www.bing.com/search?q=' + encodeURIComponent(q)]) {
step('Индекс: ' + q.slice(0, 40));
let r = await gmFetch(u, 14000);
if (!(r.status === 200 && r.text)) { for (const R of RELAYS) { r = await gmFetch(R(u), 26000); if (r.status === 200 && r.text) break; } }
if (r.text) { for (const mv of modelVariants(brand, model)) { const l = linksWith(cfg.host, mv.toLowerCase(), r.text); if (l.length) { cSet(ck, l[0]); return l[0]; } } }
if (useReader) {
const rr = await gmFetch(READER(u), 45000, { 'X-Return-Format': 'markdown' });
if (rr.status === 200 && rr.text) { for (const mv of modelVariants(brand, model)) { const l = linksWith(cfg.host, mv.toLowerCase(), rr.text); if (l.length) { cSet(ck, l[0]); return l[0]; } } }
}
}
}
return null;
}
function philipsValidSpecCount(specs) {
  let n = 0;
  for (const [k, v] of Object.entries(specs || {})) {
    const key = norm(k);
    const val = clean(v);
    if (OFF_SET.has(key) && val && norm(val) !== key && val.length < 1200) n++;
  }
  return n;
}
async function loadOfficial(brand, model, manualUrl, onStep) {
if (!brand || !BRAND_CFG[brand]) return { ok: false, why: 'не удалось надёжно определить бренд' };
if (!manualUrl && (!model || clean(model).length < 5)) return { ok: false, why: 'модель не определена — поиск остановлен, чтобы не выбрать чужой телевизор' };
const ck = (brand === 'philips' ? 'off:v4:' : 'off:v3:') + brand + ':' + (manualUrl || model);
const hit = cGet(ck);
if (hit && (brand !== 'philips' || philipsProductUrl(hit.url, model))) {
  if (brand === 'philips') {
    const valid = philipsValidSpecCount(hit.specs);
    const entries = Object.entries(hit.specs || {}).slice(0, 30).map(([k,v]) => k+'='+String(v).slice(0,180));
    log('[CACHE CHECK] key='+ck+' url='+(hit.url||'')+' fields='+Object.keys(hit.specs||{}).length+' validSpecs='+valid+' sample='+entries.join(' || ').slice(0,5200));
    if (valid >= 4) return Object.assign({}, hit, { _cacheHit: true, _cacheKey: ck });
    log('[CACHE REJECT] cached Philips result contains only '+valid+' valid technical fields; refetching');
    try { GM_deleteValue('pt3_'+ck); } catch (e) {}
  } else return hit;
}
let url = manualUrl;
if (!url) url = await findCard(brand, model, onStep);
if (!url) return { ok: false, why: 'карточка не найдена — вставьте ссылку вручную' };
if (onStep) onStep('Читаю характеристики…');
if(brand==='philips') log('[LOAD] official URL='+url);
let page = await getPage(url, true, BRAND_CFG[brand].waitSel);
if (!page.html) return { ok: false, why: 'страница не загрузилась', url };
if (brand === 'philips') {
const canonical = philipsCanonical(page.html);
const finalUrl = page.url || url;
if ((canonical && !philipsProductUrl(canonical, model)) || (!canonical && finalUrl && !/^https?:\/\/(?:www\.)?(?:philips\.(?:co\.uk|com|bg|ua|ie)|acc\.philips\.(?:ua|ie))\/(?:[a-z]{2}\/)?c-p\//i.test(finalUrl))) {
if (onStep) onStep('Philips перенаправил запрос на каталог; пробую получить исходную карточку отдельно…');
const rr = await gmFetch(READER(url), 55000, { 'X-Return-Format': 'html', 'X-Timeout': '28', 'X-Wait-For-Selector': BRAND_CFG.philips.waitSel });
if (rr.status === 200 && rr.text) {
const canon2 = philipsCanonical(rr.text);
if ((canon2 && philipsProductUrl(canon2, model)) || (!canon2 && philipsHtmlIdentifiesModel(rr.text, model) && /\/c-p\//i.test(rr.text))) {
page = { html: rr.text, url: canon2 || url, via: 'reader' };
}
}
if (!page.html || ((philipsCanonical(page.html) && !philipsProductUrl(philipsCanonical(page.html), model)) || (!philipsCanonical(page.html) && !philipsProductUrl(page.url, model)))) {
return { ok: false, why: 'Philips перенаправляет на каталог вместо карточки; модель не объявляется отсутствующей, но характеристики с официальной страницы получить не удалось', url };
}
}
}
const allowedHosts = [BRAND_CFG[brand].host.replace(/^www\\./, '')];
if (brand === 'philips') allowedHosts.push('philips.com', 'philips.bg', 'philips.ua', 'acc.philips.ua', 'philips.ie', 'acc.philips.ie');
try { const actualHost = new URL(page.url || url).hostname.replace(/^www\\./, ''); if (!allowedHosts.some(h => actualHost === h || actualHost.endsWith('.' + h))) return { ok: false, why: 'ссылка ведёт не на официальный сайт выбранного бренда', url }; } catch (e) { return { ok: false, why: 'некорректная ссылка на официальную карточку', url }; }
const specs = await extractSpecs(brand, page, url);
if(brand==='philips') log('[LOAD RESULT] fields='+Object.keys(specs).length+' '+Object.keys(specs).slice(0,60).join(' | '));
if (model) { const modelCore = model.toLowerCase().replace(/[^a-z0-9]/g, ''); const pageHay = (decodeUrls(page.html) + ' ' + (page.url || url)).toLowerCase().replace(/[^a-z0-9]/g, ''); if (modelCore.length >= 6 && !pageHay.includes(modelCore)) return { ok: false, why: 'модель на официальной странице не совпадает с моделью товара', url }; }
const validPhilips = brand === 'philips' ? philipsValidSpecCount(specs) : Object.keys(specs).length;
if (validPhilips < 4) return { ok: false, why: brand === 'philips' ? 'характеристики Philips не распознаны: найдено '+validPhilips+' достоверных технических полей из '+Object.keys(specs).length+' всего' : 'характеристики не распознаны (' + Object.keys(specs).length + ')', url };
const data = { ok: true, url: page.url || url, brand, specs, _cacheHit: false, _source: page.via || 'direct', _cacheKey: ck };
cSet(ck, data);
return data;
}

/* ==================== СОПОСТАВЛЕНИЕ (v3.2.0: расширено) ==================== */
const RULES = [
[/диагональ|размер экрана/, [/размер экрана/, /диагональ/, /diagonal/i]],
[/разрешение экрана/, [/^разрешение$/, /^разрешение экрана/, /разрешение панели/, /display resolution/i, /panel resolution/i]],
[/встроенная частота обновления/, [/частота обновления экрана/, /^частота обновления/, /собственная частота обновления/]],
[/переменная частота обновления/, [/переменная частота обновления/, /vrr/i, /variable refresh/i]],
[/технология dlg/, [/технология dlg/i]],
[/тип экрана|тип матрицы|тип панели/, [/тип продукт/, /^тип экрана$/, /^отображать$/, /используемая панельная технология/, /panel technology/i]],
[/цветовой диапазон|цветовая гамма|100% двойной цветовой охват/, [/цветовой диапазон/, /усилитель цвета/, /color gamut/i, /цветовой охват/]],
[/тип подсветки/, [/тип подсветки/, /backlight/i]],
[/управление подсветкой|микрозатемнение/, [/управление подсветкой/, /микро ?затемнение/, /dimming/i]],
[/антибликов|безбликов|матовый/, [/антибликовое покрытие/, /glare/i]],
[/процессор/, [/процессор изображения/, /система обработки изображений/, /^процессор/]],
[/масштабирование изображения/, [/масштабирование изображения/, /upscal/i]],
[/поддержка hdr|^hdr$/, [/hdr \(расширенный/, /^тип hdr$/, /^hdr$/]],
[/dolby vision/, [/dolby vision/i]],
[/яркость/, [/яркость/, /brightness/i]],
[/контрастность|micro контрастность/, [/^контрастность/, /contrast/i]],
[/угол обзора/, [/угол обзора/]],
[/улучшение изображения/, [/ии улучшение изображения/, /^улучшение изображения/]],
[/улучшение динамического изображения|идеальное естественное движение/, [/улучшение плавности передачи движения/, /улучшение динамического изображения/, /motion/i]],
[/режиссерский режим|режим режиссер/, [/режим режиссер/, /filmmaker/i]],
[/умная калибровка|авто калибровка/, [/умная калибровка/, /авто калибровка/]],
[/eyecomfort/, [/eyecomfort/i]],
[/динамическое отображение тонов/, [/динамическое отображение тонов/, /tone mapping/i]],
[/жанр контента/, [/жанр контента/i]],
[/ai picture pro/, [/ai picture pro/i]],
[/qft/, [/qft/i]],
[/qms|quick media switching|hdmi quick switch/, [/qms/i, /quick media switching/i, /quick switch/i]],
[/цвет рамки/, [/цвет передней панели/, /цвета телевидения/]],
[/цвет подставки/, [/цвет подставки/]],
[/безрамочный/, [/тип рамки/]],
[/тип подставки|дизайн стенда/, [/тип подставки/, /дизайн стенда/]],
[/операционная система|^ос$/, [/операционная система/, /^ос$/]],
[/веб-браузер/, [/веб-браузер/]],
[/голосовой помощник/, [/голосовой помощник/]],
[/управление умным домом|smartthings/, [/smartthings/i, /умный дом/i]],
[/airplay/, [/airplay/i]],
[/мультивью|multi view/, [/multi ?view/i, /мультивью/i]],
[/общий доступ к хранилищу/, [/общий доступ к хранилищу/]],
[/совместимость с другими устройствами/, [/совместимость с другими устройствами/]],
[/генеративные обои/, [/генеративные обои/i]],
[/караоке/, [/karaoke/i]],
[/google cast/, [/google cast/i]],
[/режим футбол/, [/режим футбол/i]],
[/приложения для смарт|магазин приложений/, [/приложения для smart/i]],
[/объем памяти|размер памяти/, [/размер памяти/i, /объем памяти/i]],
[/интерактивное телевидение/, [/интерактивное телевидение/]],
[/поддержка tts/, [/поддержка tts/i]],
[/игровая панель|панель управления игрой/, [/игровая панель/, /панель управления игрой/]],
[/allm|автовключение игрового/, [/allm/i, /автовключение игрового/i]],
[/freesync/, [/freesync/i]],
[/g-sync/, [/g-sync/i]],
[/hgig/, [/hgig/i]],
[/время отклика/, [/время отклика/i]],
[/оптимизация игры|оптимизатор игр/, [/оптимизатор игр/i, /оптимизации игры/i]],
[/улучшение изображения в играх/, [/улучшение изображения в играх/]],
[/темных сцен|тёмных сцен/, [/темных сцен/i]],
[/окружающий звук/, [/окружающий звук/]],
[/ультраширокий обзор/, [/ультраширокий обзор/]],
[/minecraft/, [/minecraft/i]],
[/hdr-играх/, [/hdr-играх/i]],
[/автоматический выбор ии настроек/, [/автоматический выбор ии/i]],
[/цифровое телевидение|диджитал/, [/цифровое телевещание/, /цифровое телевидение/]],
[/аналоговый тюнер|аналоговый тв/, [/аналоговый тюнер/, /аналоговый тв-прием/i]],
[/разъем для карточки ci|разъём для карточки ci/, [/разъем для карточки ci/i]],
[/передача данных.*broadcast/, [/data broadcast/i]],
[/tv key/, [/tv key/i]],
[/телетекст/, [/телетекст/i]],
[/поддержка hevc/, [/hevc/i]],
[/индикация уровня сигнала/, [/индикация уровня сигнала/]],
[/электронный телегид|epg/, [/электронный телегид/]],
[/записи программ|pvr|timeshift/, [/pvr/i]],
[/управление ip/, [/управление ip/i]],
[/выбор языка/, [/выбор языка/i]],
[/количество разъемов hdmi|количество разъёмов hdmi/, [/^hdmi$/, /hdmi-вход/, /количество hdmi/i]],
[/количество usb/, [/^usb$/, /usb-вход/, /количество usb/i]],
[/характеристики hdmi|функции hdmi|hdmi макс.*input rate/, [/hdmi макс/i, /функции hdmi/, /разрешение - частота обновления/i]],
[/hdmi с каналом возврата|обратный звуковой канал|return ch|hdmi arc/, [/hdmi с каналом возврата/i, /обратный звуковой канал/i, /hdmi arc/i, /функции hdmi 2\.1/i]],
[/hdcp/, [/hdcp/i]],
[/anynet|simplink|easylink|hdmi.?cec/, [/anynet/i, /simplink/i, /easylink/i]],
[/порт ethernet|ethernet/, [/порт ethernet/i, /ethernet-вход/i]],
[/цифровой аудиовыход|spdif|оптический/, [/цифровой аудиовыход/i, /передача цифрового звука/i]],
[/антенный вход|вход rf/, [/антенный вход/i, /вход для антены/i]],
[/сервисный разъем|rs-?232/, [/rs-232/i]],
[/ci-слот|ci слот/, [/^ci слот$/, /^ci-слот$/]],
[/^wi-?fi$|вай-фай|беспроводная передача данных/, [/^wi-?fi$/, /беспроводное соединение/i]],
[/bluetooth/, [/поддержка bluetooth/, /^bluetooth$/]],
[/внешний модуль|one connect|zero connect/, [/внешний модуль/i, /zero connect/i]],
[/конфигурация аудиосистемы|тип динамика|система динамиков|^динамики$|^аудио$/, [/тип динамика/, /система динамиков/, /^аудио$/, /конфигурация динамиков/i]],
[/мощность аудиосистемы|мощность звука|выходная мощность/, [/вых\. мощность звука/, /^выходная мощность/]],
[/направленность динамиков/, [/направленность динамиков/]],
[/вуфер|низкочастотный динамик/, [/низкочастотный динамик/i, /вуфер/i]],
[/center spk|главный динамик/, [/главный динамик/i, /center spk/i]],
[/кодек/, [/аудио кодек/, /^кодек$/]],
[/одновременный аудио-выход/, [/одновременный аудио-выход/]],
[/multiroom|синхронизация звука/, [/multiroom/i, /синхронизация звука/i]],
[/dolby atmos|^dolby$/, [/dolby atmos/i]],
[/звук.*следующий за объектом|\bots\b/, [/звук, следующий за объектом/i]],
[/q-symphony/, [/q-symphony/i]],
[/адаптивная громкость/, [/адаптивная громкость/i]],
[/усиления голоса|обработки голоса|active voice|ava|clear voice/, [/технология усиления голоса/i, /алгоритм обработки голоса/i]],
[/360 аудио/, [/360 аудио/i]],
[/управление звуком с ии|адаптивное управление звуком|эквалайзер|режим аудио ии|звуковой движок/, [/управление звуком с ии/i, /звуковой движок/i]],
[/улучшение звука|мастер звука|ночной режим|четкие диалоги/, [/улучшение звука/i]],
[/наушники/, [/характеристики наушников/i]],
[/класс энергоэффективности|класс энергопотребления|энергетический класс|класс энергии/, [/класс энергоэффективности/, /энергетический класс для sdr/, /класс энергии для hdr/i]],
[/энергопотребление.*ожидания|потребление в режиме ожидания|потребление энергии в режиме ожидания/, [/энергопотребление \(в режиме ожидания\)/, /потребление в режиме ожидания/, /потребление энергии в режиме ожидания/i]],
[/потребляемая мощность|энергопотребление.*макс/, [/энергопотребление \(макс\)/, /потребляемая мощность \(типичное/, /^питание$/, /сетевое питание/i]],
[/потребляемая мощность sdr|потребляемая мощность.*hdr/, [/потребляемая мощность sdr/i, /потребляемая мощность в режиме hdr/i]],
[/выключенном режиме|выключенном состоянии/, [/выключенном режиме/i, /off mode/i]],
[/режим ожидания в сети/, [/режим ожидания в сети/i]],
[/годовое энергопотребление/, [/годовое энергопотребление/i]],
[/датчик освещенности/, [/датчик освещенности/]],
[/экономичный режим|автоэкономии|функции энергосбережения|^эко$/, [/функция автоэкономии/i, /функции энергосбережения/i]],
[/автовыключение питания|таймер автоотключения/, [/автовыключение питания/i]],
[/^режим монитор$|^режим персональный$|домашний кинотеатр|режим «кино»/, [/режим изображения/i, /режим просмотра/i]],
[/габариты.*упаковк|размеры.*упаковк|упаковочная коробка/, [/размеры в упаковке/, /размер в упаковке/, /упаковочная коробка/i]],
[/габариты.*с подставкой|размеры.*с подставкой|телевизор с подставкой/, [/размеры с подставкой/, /размер с подставкой/, /телевизор с подставкой/i]],
[/габариты.*без подставки|размер.*без подставки|телевизор без подставки/, [/размер без подставки/, /телевизор без подставки/i]],
[/vesa|настенного крепления/, [/спецификации vesa/i, /крепление стандарта vesa/, /совместимость с настенным креплением/i]],
[/вес без подставки/, [/вес без подставки/, /вес телевизора без подставки/i]],
[/вес с подставкой/, [/вес с подставкой/, /вес телевизора с подставкой/i]],
[/вес в упаковке|вес, включая упаковку/, [/вес в упаковке/, /вес, включая упаковку/i]],
[/комплектация|в комплект входят/, [/в комплект входят аксессуары/i, /комплектация/i]],
[/крепления без зазора/, [/крепления без зазора/i]],
[/опциональных подставок/, [/опциональных подставок/i]],
[/дополнительных рамок/, [/дополнительных рамок/i]],
[/full motion slim|тонким.*кронштейном/, [/full motion slim/i]],
[/slimfit cam/, [/slimfit cam/i]],
[/zigbee|thread/, [/zigbee/i]],
[/форматы воспроизведения видео/, [/форматы воспроизведения видео/i]],
[/форматы воспроизведения музыки/, [/форматы воспроизведения музыки/i]],
[/форматов субтитров/, [/форматов субтитров/i]],
[/форматы воспроизведения изображений/, [/форматы воспроизведения изображений/i]],
[/субтитры/, [/поддержка субтитров/i]],
[/функции ambilight/, [/функции ambilight/i]],
[/версия ambilight|версия с подсветкой/, [/версия с подсветкой ambilight/i]],
[/режим «картина»/, [/режим «картина»/i]],
[/магазин искусства/, [/магазин искусства/i]],
[/датчик движения/, [/датчик движения/i]],
[/высокий контраст/, [/высокий контраст/]],
[/оттенки серого/, [/оттенки серого/i]],
[/инверсия цветов/, [/инверсия цвет/i]],
[/голосовой гид|голосовое описание/, [/голосовой гид/i]],
[/доступ к специальным возможностям/, [/доступ к специальным возможностям/i]],
[/пульт.*magic remote/, [/magic remote/i, /тип пульта/i]],
[/connect ?share/, [/connect ?share/i]],
[/клавиатур|мышь|контроллер/, [/клавиатур/i, /keyboard/i]],
[/ipv6/, [/ipv6/i]],
[/устройствами других производителей/, [/других производителей/i]],
[/smart control/, [/smart control/i]],
[/hfr|увеличенная частота кадров/, [/hfr/i, /частота кадров/i]],
[/hdr-ремастеринг|ии hdr-ремастеринг/, [/hdr ремастеринг/i, /ии hdr-ремастеринг/i]],
[/быстрое переключение между источниками/, [/быстрое переключение между источниками/i]],
[/режимы изображений/, [/режимы изображений/i]],
[/miracast|screen ?share|дублирование экрана/, [/screen mirroring/i, /miracast/i, /дублирование/i]],
[/звук тв в мобильное|вывод тв звука/, [/вывод тв звука/i, /sound mirroring/i]],
[/блок питания|сетевое питание/, [/блок питания/, /сетевое питание/i]]
];
function pickOfficial(ourName, off) {
const n = norm(ourName), keys = Object.keys(off);
for (const [ore, offs] of RULES) {
if (!ore.test(n)) continue;
for (const re of offs) { const hit = keys.find(k => re.test(norm(k))); if (hit) return { key: hit, val: off[hit] }; }
}
const ex = keys.find(k => norm(k) === n); if (ex) return { key: ex, val: off[ex] };
let best = null, bs = 0; const A = tokens(ourName);
keys.forEach(k => {
const kn = norm(k); let s = 0;
if (kn.includes(n) || n.includes(kn)) s = 60;
else { const B = tokens(k); s = A.filter(t => B.some(u => u === t || u.startsWith(t) || t.startsWith(u))).length * 12; }
if (tagMatch(ourName, k)) s += 25;
if (s > bs) { bs = s; best = k; }
});
return best && bs >= 30 ? { key: best, val: off[best] } : null;
}
function kindOf(name, val) {
const n = norm(name);
if (/разрешение/.test(n) && nums(val).length >= 2) return 'res';
if (/габарит|размеры|ш\s*[xх]\s*в/.test(n)) return 'dims';
if (/диагональ|размер экрана/.test(n)) return 'diag';
if (/вес/.test(n)) return 'num';
if (/высота|ширина|глубина/.test(n)) return 'len';
if (/мощность|энергопотребление|потребление/.test(n)) return 'power';
if (/количество|частота|яркость|угол|объем|объём|шт/.test(n)) return 'num';
return 'text';
}
function valuesMatch(name, oursVal, offVal) {
const a = clean(oursVal), b = clean(offVal);
if (!a || !b) return null;
if (isYes(a) && isYes(b)) return true;
if (isNo(a) && isNo(b)) return true;
if ((isYes(a) && isNo(b)) || (isNo(a) && isYes(b))) return false;
const k = kindOf(name, a);
if (k === 'res') {
const A = nums(a).filter(x => x >= 480), B = nums(b).filter(x => x >= 480);
if (A.length >= 2 && B.length >= 2) return A.every(x => B.some(y => Math.abs(x - y) <= 2));
}
if (k === 'dims') {
const A = nums(a).map(x => x >= 300 ? x / 10 : x), B = nums(b).map(x => x >= 300 ? x / 10 : x);
if (A.length < 3 || B.length < 3) return null;
return A.slice(0, 3).every((x, i) => Math.abs(x - B[i]) <= 2);
}
if (k === 'diag') {
const A = nums(a), B = nums(b);
if (!A.length || !B.length) return null;
return A.some(x => B.some(y => Math.abs(x - y) <= 1 || Math.abs(x * 2.54 - y) <= 3 || Math.abs(x - y * 2.54) <= 3));
}
if (k === 'power') {
const x = num1(a), y = num1(b);
if (x == null || y == null) return null;
if (x < 50 && y >= 100) return Math.abs(x * 1000 - y) <= Math.max(20, y * .05);
if (y < 50 && x >= 100) return Math.abs(x - y * 1000) <= Math.max(20, x * .05);
return Math.abs(x - y) <= Math.max(1, Math.max(x, y) * .05);
}
if (k === 'num' || k === 'len') {
const A = nums(a), B = nums(b);
if (A.length && B.length) return A.some(x => B.some(y => Math.abs(x - y) <= (k === 'len' ? 2 : .5)));
}
if (tagMatch(a, b)) return true;
const na = norm(a), nb = norm(b), tb = norm(trText(b) || b);
if (na === nb || na === tb) return true;
if ((na.includes(nb) || nb.includes(na)) && Math.min(na.length, nb.length) >= 4) return true;
if (itemSimilar(a, b) || itemSimilar(a, trText(b) || b)) return true;
return false;
}
function compareField(name, val, off, entries) {
const parts = String(val).split(/;\s*|\n/).map(clean).filter(x => x.length > 1);
if (parts.length > 1) {
const marks = parts.map(t => {
const ok = entries.some(e => tagMatch(t, e.text) || itemSimilar(t, e.text) || (norm(t).length > 3 && e.text.includes(norm(t))));
return { text: t, ok };
});
const passed = marks.filter(m => m.ok).length;
const hitKeys = entries.filter(e => marks.some(m => m.ok && (tagMatch(m.text, e.text) || itemSimilar(m.text, e.text) || e.text.includes(norm(m.text))))).slice(0, 6).map(e => e.key);
return { name, ours: val, offKey: hitKeys.join(' + '), off: hitKeys.map(k => k + ': ' + off[k]).join('\n'), status: passed === marks.length ? 'ok' : passed ? 'partial' : 'diff', notes: ['пункты сверены по всем полям оф. сайта'], items: marks };
}
const hit = pickOfficial(name, off);
if (!hit) return { name, ours: val, offKey: '', off: '', status: 'only_ours', notes: ['оф. сайт не публикует подходящее поле'], items: null };
const notes = ['оф. поле: ' + hit.key];
const r = valuesMatch(name, val, hit.val);
if (r === null) {
const offHas = !isNo(hit.val) && clean(hit.val) !== '';
return { name, ours: val, offKey: hit.key, off: hit.val, status: (!isNo(val)) === offHas ? 'ok' : 'diff', notes: notes.concat(['сравнение по наличию признака']), items: null };
}
return { name, ours: val, offKey: hit.key, off: hit.val, status: r ? 'ok' : 'diff', notes, items: null };
}
function buildRows(ours, off) {
const entries = Object.entries(off).map(([key, val]) => ({ key, val, text: norm(key + ' ' + val) }));
const rows = [];
Object.keys(ours).forEach(n => {
if (SKIP.test(n)) return;
if (/^[A-ZА-ЯЁ0-9 \/&\-]{8,}$/.test(n)) return;
rows.push(compareField(n, ours[n], off, entries));
});
return rows;
}

/* ==================== UI ==================== */
GM_addStyle(`
#pt-root{position:fixed;inset:0;z-index:2147483640;pointer-events:none;color:#dff4f6;font-family:'Segoe UI',system-ui,Arial,sans-serif;font-size:13px;line-height:1.45}
:where(#pt-root *){box-sizing:border-box;margin:0;padding:0;font-family:inherit;line-height:inherit}
#pt-toggle{pointer-events:auto;position:fixed;right:18px;bottom:18px;display:flex;align-items:center;gap:10px;background:linear-gradient(135deg,#0d2530,#0a1e26);border:1px solid #1b4152;color:#dff4f6;padding:11px 18px;border-radius:999px;cursor:pointer;font-size:13px;font-weight:700;box-shadow:0 8px 28px rgba(0,0,0,.5)}
#pt-toggle .led{width:9px;height:9px;border-radius:50%;background:#4d7482}
#pt-toggle.ok .led{background:#3ddc84}#pt-toggle.diff .led{background:#ff5d5d}#pt-toggle.miss .led{background:#ffb020}#pt-toggle.wait .led{background:#ffb020;animation:ptp 1s infinite}
@keyframes ptp{50%{opacity:.3}}
#pt-panel{pointer-events:auto;position:fixed;right:16px;bottom:70px;width:min(790px,calc(100vw - 24px));max-height:min(88vh,880px);display:none;flex-direction:column;background:linear-gradient(180deg,#0a1e26,#06141a);border:1px solid #1b4152;border-radius:18px;overflow:hidden;box-shadow:0 30px 80px rgba(0,0,0,.6)}
#pt-panel.open{display:flex}
#pt-head{display:flex;align-items:center;gap:9px;padding:13px 15px;border-bottom:1px solid #1b4152;flex-wrap:wrap;background:linear-gradient(90deg,rgba(0,194,199,.14),transparent 70%)}
#pt-head .logo{width:32px;height:32px;border-radius:9px;background:linear-gradient(135deg,#00c2c7,#007a8a);display:flex;align-items:center;justify-content:center;font-weight:900;color:#04222b;font-size:12px}
#pt-head b{font-size:13px;letter-spacing:.05em;text-transform:uppercase}
#pt-head .ver{font-size:10px;color:#7fa8b3;border:1px solid #1b4152;padding:3px 8px;border-radius:999px}
#pt-head .st{margin-left:auto;font-size:11px;font-weight:700;padding:5px 11px;border-radius:999px;border:1px solid #1b4152;color:#7fa8b3}
#pt-head .st.ok{color:#3ddc84;border-color:#3ddc84}#pt-head .st.diff{color:#ff5d5d;border-color:#ff5d5d}#pt-head .st.miss{color:#ffb020;border-color:#ffb020}
.pt-hbtn{background:#0d2530;border:1px solid #1b4152;color:#7fa8b3;border-radius:999px;padding:6px 12px;font-size:11px;font-weight:700;cursor:pointer}
.pt-hbtn.on{color:#04222b;background:#00c2c7;border-color:#00c2c7}
#pt-close{background:#0d2530;border:1px solid #1b4152;color:#7fa8b3;width:32px;height:32px;border-radius:9px;cursor:pointer;font-size:14px}
#pt-body{overflow-y:auto;padding:16px;flex:1}
#pt-body::-webkit-scrollbar,.pt-scroll::-webkit-scrollbar{width:10px}
#pt-body::-webkit-scrollbar-track,.pt-scroll::-webkit-scrollbar-track{background:#06141a}
#pt-body::-webkit-scrollbar-thumb,.pt-scroll::-webkit-scrollbar-thumb{background:linear-gradient(#00c2c7,#007a8a);border-radius:99px;border:2px solid #06141a}
.pt-meta{font-size:11.5px;color:#7fa8b3;margin-bottom:10px}.pt-meta b{color:#dff4f6}
.pt-meta a{color:#38e1ff;text-decoration:none}
.pt-chips{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:12px}
.pt-chip{display:inline-flex;gap:6px;font-size:11px;font-weight:700;padding:7px 13px;border-radius:999px;background:#0d2530;border:1px solid #1b4152;color:#9fc3cd}
.pt-chip.diff{background:rgba(255,93,93,.14);border-color:rgba(255,93,93,.55);color:#ff9d9d}
.pt-chip.ok{background:rgba(61,220,132,.12);border-color:rgba(61,220,132,.5);color:#8ce8b4}
.pt-chip.partial{background:rgba(255,176,32,.12);border-color:rgba(255,176,32,.5);color:#ffd58a}
.pt-src{border:1px solid #1b4152;border-radius:14px;overflow:hidden;margin-bottom:14px;background:rgba(6,20,26,.5)}
.pt-src-head{background:linear-gradient(90deg,#11303c,#0d2530);padding:12px 15px;font-size:12px;font-weight:700;display:flex;justify-content:space-between;gap:10px;align-items:center;border-bottom:1px solid #1b4152;cursor:pointer}
.pt-src-head a{color:#38e1ff;font-size:10.5px;text-decoration:none;padding:4px 9px;border:1px solid rgba(56,225,255,.3);border-radius:999px}
.pt-table{width:100%;border-collapse:collapse;font-size:11.5px}
.pt-table th{background:#0d2530;color:#7fa8b3;text-align:left;padding:9px 12px;font-size:10px;text-transform:uppercase}
.pt-table td{padding:10px 12px;border-top:1px solid #11303c;vertical-align:top;word-break:break-word}
.pt-table tr.diff td{background:rgba(255,93,93,.07)}.pt-table tr.partial td{background:rgba(255,176,32,.06)}
.pt-table td.f{color:#fff;font-weight:600;width:26%}
.pt-off-tr{display:block;white-space:pre-line}.pt-off-orig{display:block;color:#5f8794;font-size:10px;margin-top:4px;font-style:italic}
.pt-show{background:#0d2530;border:1px solid #1b4152;border-radius:9px;padding:6px 10px;cursor:pointer;font-size:12px}
.pt-show.diff{color:#ff5d5d;border-color:rgba(255,93,93,.5)}.pt-show.partial{color:#ffb020;border-color:rgba(255,176,32,.5)}.pt-show.ok{color:#3ddc84;border-color:rgba(61,220,132,.5)}
.pt-empty{padding:20px 16px;text-align:center;color:#8ce8b4;font-size:12px}
.pt-warn{background:rgba(255,176,32,.1);border:1px solid rgba(255,176,32,.4);border-radius:10px;padding:12px 14px;font-size:11.5px;color:#ffd58a;margin-bottom:12px}
.pt-log{font-family:ui-monospace,Consolas,monospace;font-size:10px;color:#5f8794;white-space:pre-line;padding:10px 14px;max-height:220px;overflow:auto}
.pt-btn{display:inline-flex;gap:7px;background:linear-gradient(135deg,#00c2c7,#0090a0);color:#04222b;border:0;border-radius:10px;padding:10px 17px;font-size:12px;font-weight:800;cursor:pointer}
.pt-btn.ghost{background:#0d2530;color:#dff4f6;border:1px solid #1b4152}
.pt-actions{display:flex;gap:9px;flex-wrap:wrap;margin-top:10px}
.pt-urlrow{display:flex;gap:8px;margin-bottom:12px}
.pt-urlrow input{flex:1;background:#06141a;border:1px solid #1b4152;color:#dff4f6;border-radius:9px;padding:8px 10px;font-size:11.5px}
.pt-pop{position:fixed;z-index:2147483647;width:min(470px,calc(100vw - 24px));background:#0d2530;border:1px solid #1b4152;border-radius:14px;box-shadow:0 16px 40px rgba(0,0,0,.55);padding:16px;font-size:12px;max-height:84vh;overflow-y:auto;color:#9fc3cd}
.pt-pop b{color:#dff4f6}
.pt-pop .lbl{color:#7fa8b3;font-size:10px;text-transform:uppercase;margin-top:11px;font-weight:700}
.pt-pop .val{margin-top:5px;padding:9px 11px;background:#06141a;border-radius:8px;border-left:3px solid #4d7482;word-break:break-word;white-space:pre-line;color:#dff4f6}
.pt-pop .val.off{border-left-color:#00c2c7}.pt-pop .val.tr{border-left-color:#38e1ff}
.pt-pop .verdict{margin-top:13px;padding:11px 12px;border-radius:10px;font-size:11.5px}
.pt-pop .verdict.ok{background:rgba(61,220,132,.12);color:#8ce8b4}.pt-pop .verdict.diff{background:rgba(255,93,93,.12);color:#ff9d9d}
.pt-pop .verdict.partial{background:rgba(255,176,32,.12);color:#ffd58a}.pt-pop .verdict.only_ours{background:rgba(127,168,179,.1);color:#9fc3cd}
.pt-pop .note{color:#7fa8b3;font-size:10.5px;margin-top:6px}
.pt-pop .act{display:flex;gap:7px;margin-top:14px;flex-wrap:wrap}
.pt-pop button{font-size:11px;padding:7px 12px;border-radius:8px;border:1px solid #1b4152;background:#00c2c7;color:#04222b;cursor:pointer;font-weight:700}
.pt-pop button.sec{background:#06141a;color:#dff4f6}
.pt-li{margin:3px 0;padding:5px 8px;border-radius:5px;font-size:11.5px;font-weight:600}
.pt-li-ok{background:rgba(61,220,132,.18);color:#b6f2d2;border-left:3px solid #3ddc84}
.pt-li-diff{background:rgba(255,93,93,.18);color:#ffc4c4;border-left:3px solid #ff5d5d}
.pt-inline{display:inline-flex;align-items:center;gap:5px;margin-left:8px;padding:3px 10px;border-radius:999px;font-size:10px;font-weight:700;cursor:pointer;border:1px solid;vertical-align:middle;background:#fff}
.pt-st-ok{color:#15803d;border-color:#bbf7d0;background:#f0fdf4}
.pt-st-diff{color:#b91c1c;border-color:#fecaca;background:#fef2f2}
.pt-st-partial{color:#b45309;border-color:#fde68a;background:#fffbeb}
/* v3.2.0: строки значения перекрашиваются ВНУТРИ ячейки — сетка сайта не ломается */
.pt-row-ok .props-list__item-value:last-child,.pt-row-ok td:last-child{background:rgba(21,128,61,.07)!important;box-shadow:inset 3px 0 0 #22c55e}
.pt-row-diff .props-list__item-value:last-child,.pt-row-diff td:last-child{background:rgba(185,28,28,.07)!important;box-shadow:inset 3px 0 0 #ef4444}
.pt-row-partial .props-list__item-value:last-child,.pt-row-partial td:last-child{background:rgba(180,83,9,.07)!important;box-shadow:inset 3px 0 0 #f59e0b}
.pt-line{display:block;margin:2px 0;padding:3px 8px;border-radius:6px;font-size:12px;font-weight:600;line-height:1.35}
.pt-line-ok{background:#e6f6ec!important;color:#0b5c33!important;border-left:3px solid #16a34a}
.pt-line-diff{background:#fbdcdc!important;color:#8f1410!important;border-left:3px solid #dc2626}
.pt-cell-ok{background:rgba(21,128,61,.07)!important;box-shadow:inset 3px 0 0 #22c55e}
.pt-cell-diff{background:rgba(185,28,28,.07)!important;box-shadow:inset 3px 0 0 #ef4444}
.pt-cell-partial{background:rgba(180,83,9,.07)!important;box-shadow:inset 3px 0 0 #f59e0b}
#pt-toast{pointer-events:auto;position:fixed;left:50%;bottom:26px;transform:translateX(-50%) translateY(16px);background:#0d2530;border:1px solid #00c2c7;color:#dff4f6;padding:12px 20px;border-radius:12px;font-size:13px;font-weight:600;opacity:0;visibility:hidden;transition:.25s;z-index:2147483647}
#pt-toast.show{opacity:1;visibility:visible;transform:translateX(-50%)}
`);
const root = document.createElement('div');
root.id = 'pt-root';
root.innerHTML = '<button id="pt-toggle"><span class="led"></span><span id="pt-ttxt">Сверка TV v' + VER + '</span></button>' +
'<div id="pt-panel"><div id="pt-head"><div class="logo">TV</div><b>Philips-TV&nbsp;Сверка</b><span class="ver">v' + VER + '</span>' +
'<button id="pt-run" class="pt-hbtn on">Запустить</button><button id="pt-tr" class="pt-hbtn">Перевод</button><button id="pt-reader" class="pt-hbtn">Reader</button>' +
'<span class="st" id="pt-st">idle</span><button id="pt-close">✕</button></div><div id="pt-body"></div></div><div id="pt-toast"></div>';
document.body.appendChild(root);
const $ = id => document.getElementById(id);
const body = $('pt-body');
let last = null, pops = [], toastT = null, manualUrl = GM_getValue('pt_manual_url', '');
$('pt-tr').classList.toggle('on', showTr);
$('pt-reader').classList.toggle('on', useReader);
$('pt-run').onclick = () => { last = null; LOG.length = 0; runNow(); };
$('pt-toggle').onclick = () => $('pt-panel').classList.toggle('open');
$('pt-close').onclick = () => $('pt-panel').classList.remove('open');
$('pt-tr').onclick = () => { showTr = !showTr; GM_setValue('pt_tr', showTr); $('pt-tr').classList.toggle('on', showTr); if (last) render(); };
$('pt-reader').onclick = () => { useReader = !useReader; GM_setValue('pt_reader', useReader); $('pt-reader').classList.toggle('on', useReader); toast(useReader ? 'Reader включён' : 'Reader выключен'); };
function toast(m) { const t = $('pt-toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 3000); }
function setSt(c, t) { $('pt-st').className = 'st ' + c; $('pt-st').textContent = t; $('pt-toggle').className = c; $('pt-ttxt').textContent = t; }
function setBody(h) { body.innerHTML = h; }
function closePop() { document.querySelectorAll('.pt-pop').forEach(n => n.remove()); }
const stTitle = s => s === 'diff' ? 'Расхождение' : s === 'ok' ? 'Совпадает' : s === 'partial' ? 'Частичное совпадение' : 'Только у нас';
const stIcon = s => s === 'diff' ? '❌' : s === 'ok' ? '✔️' : s === 'partial' ? '⚠️' : '❕';
function marksHtml(items) { return (items || []).map(m => '<div class="pt-li ' + (m.ok ? 'pt-li-ok' : 'pt-li-diff') + '">' + (m.ok ? '✅' : '❌') + ' ' + esc(m.text) + '</div>').join(''); }
function makeInline(rec) {
const b = document.createElement('button'); b.type = 'button';
b.className = 'pt-inline pt-st-' + (rec.status === 'only_ours' ? 'partial' : rec.status);
b.textContent = stIcon(rec.status) + ' оф.'; b.title = stTitle(rec.status);
b.onclick = e => { e.preventDefault(); e.stopPropagation(); showPop(b, rec); };
return b;
}
function showPop(anchor, rec) {
closePop();
const p = document.createElement('div'); p.className = 'pt-pop pt-scroll';
const orig = rec.off || '—', tr = trText(orig);
let hint = '';
if (rec.status === 'diff') hint = '<br>На оф. сайте: <b>' + esc(tr || orig) + '</b>';
else if (rec.status === 'partial') hint = '<br>Часть пунктов не подтверждена оф. сайтом.';
else if (rec.status === 'only_ours') hint = '<br>Оф. сайт не публикует это поле.';
p.innerHTML = '<b>' + esc(rec.name) + '</b>' + (rec.offKey ? ' <span style="color:#7fa8b3;font-size:10px">↔ ' + esc(rec.offKey) + '</span>' : '') +
'<div class="lbl">У нас</div><div class="val">' + (rec.items ? marksHtml(rec.items) : esc(rec.ours || '—')) + '</div>' +
'<div class="lbl">Оф. — оригинал</div><div class="val off">' + esc(orig) + '</div>' +
(tr ? '<div class="lbl">Оф. — перевод</div><div class="val tr">' + esc(tr) + '</div>' : '') +
'<div class="verdict ' + rec.status + '"><b>' + stTitle(rec.status) + '</b>' + hint + '</div>' +
(rec.notes || []).map(n => '<div class="note">' + esc(n) + '</div>').join('') +
'<div class="act"><button class="cp">Копировать оригинал</button>' + (tr ? '<button class="cptr">Копировать перевод</button>' : '') + '<button class="sec cl">Закрыть</button></div>';
document.body.appendChild(p);
const r = anchor.getBoundingClientRect();
let left = r.left, top = r.bottom + 8;
if (top + 360 > innerHeight) top = Math.max(10, r.top - 370);
if (left + 480 > innerWidth) left = innerWidth - 490;
p.style.left = Math.max(10, left) + 'px'; p.style.top = Math.max(10, top) + 'px';
p.querySelector('.cp').onclick = () => { copyText(orig); p.querySelector('.cp').textContent = 'Скопировано ✓'; };
const ct = p.querySelector('.cptr'); if (ct) ct.onclick = () => { copyText(tr); ct.textContent = 'Скопировано ✓'; };
p.querySelector('.cl').onclick = closePop;
}
document.addEventListener('click', e => { if (!e.target.closest('.pt-pop,.pt-show,.pt-inline')) closePop(); });
window.addEventListener('keydown', e => { if (e.key === 'Escape') closePop(); });
function offCell(rec) {
const orig = rec.off || '—', tr = trText(orig);
return showTr && tr && tr !== orig ? '<span class="pt-off-tr">' + esc(tr) + '</span><span class="pt-off-orig">' + esc(orig) + '</span>' : '<span class="pt-off-tr">' + esc(orig) + '</span>';
}
function tableHtml(rows, all) {
const list = all ? rows : rows.filter(r => r.status !== 'ok');
if (!list.length) return '<div class="pt-empty">Расхождений не найдено ✔</div>';
return '<table class="pt-table"><thead><tr><th>Поле</th><th>У нас</th><th>Оф. сайт</th><th></th></tr></thead><tbody>' +
list.map(r => { const i = pops.length; pops.push(r);
return '<tr class="' + r.status + '"><td class="f">' + esc(r.name) + '</td><td>' + (r.items ? marksHtml(r.items) : esc(r.ours || '—')) + '</td><td>' + offCell(r) + '</td><td><button class="pt-show ' + r.status + '" data-pop="' + i + '">' + stIcon(r.status) + '</button></td></tr>'; }).join('') + '</tbody></table>';
}
function chips(rows) {
const d = rows.filter(r => r.status === 'diff').length, p = rows.filter(r => r.status === 'partial').length,
o = rows.filter(r => r.status === 'ok').length, n = rows.filter(r => r.status === 'only_ours').length;
return '<div class="pt-chips"><span class="pt-chip diff">расхожд. ' + d + '</span><span class="pt-chip partial">частично ' + p + '</span><span class="pt-chip ok">совпало ' + o + '</span><span class="pt-chip">только у нас ' + n + '</span><span class="pt-chip">полей ' + rows.length + '</span></div>';
}
function urlRow() { return '<div class="pt-urlrow"><input id="pt-url" placeholder="URL оф. карточки — вставьте и нажмите OK (запомнится)" value="' + esc(manualUrl) + '"><button class="pt-btn ghost" id="pt-urlgo">OK</button></div>'; }
function render() {
if (!last) return;
pops = [];
const R = last, off = R.official;
setBody('<div class="pt-meta"><b>' + esc(R.title) + '</b></div>' +
'<div class="pt-meta">Бренд: <b>' + esc((BRAND_CFG[R.brand] || {}).title || R.brand || '—') + '</b> · модель: <b>' + esc(R.model || '—') + '</b> · наших полей: ' + R.nOurs + '</div>' + urlRow() +
'<div class="pt-src"><div class="pt-src-head"><span>' + esc((BRAND_CFG[R.brand] || {}).title || 'Оф. сайт') + (off && off.specs ? ' · полей оф.: ' + Object.keys(off.specs).length : '') + '</span>' + (off && off.url ? '<a href="' + esc(off.url) + '" target="_blank">открыть оф.</a>' : '') + '</div>' +
(off && off.ok ? '<div style="padding:13px 15px">' + chips(R.rows) + '</div>' + tableHtml(R.rows) +
'<div class="pt-src-head" data-c="all" style="border-top:1px solid #11303c"><span>Все поля</span><span>' + R.rows.length + '</span></div><div data-b="all" style="display:none">' + tableHtml(R.rows, true) + '</div>'
: '<div style="padding:12px 15px"><div class="pt-warn">' + esc((off && off.why) || 'нет данных') + '</div></div>') + '</div>' +
'<div class="pt-src"><div class="pt-src-head" data-c="log"><span>Лог поиска</span><span>' + LOG.length + '</span></div><div data-b="log" style="display:' + (off && !off.ok ? 'block' : 'none') + '"><div class="pt-log">' + esc(LOG.join('\n')) + '</div></div></div>' +
'<div class="pt-actions"><button class="pt-btn" id="pt-csv">Скачать CSV</button><button class="pt-btn ghost" id="pt-copylog">Копировать диагностику</button><button class="pt-btn ghost" id="pt-rerun">Перепроверить</button><button class="pt-btn ghost" id="pt-cache">Сброс кэша</button></div>');
const ug = $('pt-urlgo'); if (ug) ug.onclick = () => { manualUrl = $('pt-url').value.trim(); GM_setValue('pt_manual_url', manualUrl); last = null; LOG.length = 0; runNow(); };
$('pt-rerun').onclick = () => { last = null; LOG.length = 0; runNow(); };
$('pt-cache').onclick = () => { try { GM_deleteValue('pt3_off:' + R.brand + ':' + (manualUrl || R.model)); GM_deleteValue('pt3_url:' + R.brand + ':' + R.model); if (typeof GM_listValues === 'function') GM_listValues().filter(k => k.startsWith('pt3_raw:')).forEach(k => GM_deleteValue(k)); } catch (e) {} toast('Кэш сброшен'); last = null; LOG.length = 0; runNow(); };
$('pt-csv').onclick = exportCsv;
const cb=$('pt-copylog');if(cb)cb.onclick=()=>{copyText(diagnosticReport());toast('Диагностика скопирована');};
body.querySelectorAll('.pt-show[data-pop]').forEach(b => b.onclick = e => { e.preventDefault(); e.stopPropagation(); showPop(b, pops[+b.dataset.pop]); });
body.querySelectorAll('[data-c]').forEach(h => h.onclick = () => { const b = body.querySelector('[data-b="' + h.dataset.c + '"]'); b.style.display = b.style.display === 'none' ? 'block' : 'none'; });
}
function updateSt() {
if (!last) return;
const d = last.rows.filter(r => r.status === 'diff').length, p = last.rows.filter(r => r.status === 'partial').length;
const nf = last.official && !last.official.ok ? 1 : 0;
setSt(nf ? 'miss' : d ? 'diff' : p ? 'miss' : 'ok', nf ? 'не найдено' : d ? d + ' расхожд.' : p ? p + ' частич.' : 'Сверка: совпало');
}
/* ===== v3.2.0 подсветка: перекраска строк значения внутри ячейки ===== */
function paintLines(valEl, rec) {
if (!valEl || !rec.items || !rec.items.length) return;
valEl.innerHTML = rec.items.map(m => '<span class="pt-line ' + (m.ok ? 'pt-line-ok' : 'pt-line-diff') + '">' + (m.ok ? '✔ ' : '✕ ') + esc(m.text) + '</span>').join('');
}
function highlight(rows) {
const ROWS = '.props-list__item, .characteristics__row, .product-info__props tr, table.props tr';
document.querySelectorAll(ROWS).forEach(row => {
if (row.closest('#pt-root')) return;
row.classList.remove('pt-row-ok', 'pt-row-diff', 'pt-row-partial');
row.querySelectorAll('.pt-inline').forEach(n => n.remove());
});
document.querySelectorAll(ROWS).forEach(row => {
if (row.closest('#pt-root')) return;
const n = row.querySelector('.props-list__item-value:first-child, .characteristics__name, th, td:first-child');
if (!n) return;
const name = clean(textOf(n)).replace(/:$/, '');
const rec = rows.find(r => norm(r.name) === norm(name));
if (!rec || rec.status === 'only_ours') return;
row.classList.add('pt-row-' + rec.status);
const valEl = row.querySelector('.props-list__item-value:nth-child(2), .characteristics__property, td:last-child');
paintLines(valEl, rec);
n.appendChild(makeInline(rec));
});
}
const CMP_ROW = '.compare-table-block__row.js-compare-row, .compare-table__row, .compare-row';
const CMP_NAME = '.js-compare-cell-title, .compare-table__name, th';
const CMP_CELL = '.js-compare-cell:not(.js-compare-cell-title), .compare-table__value, td:not(:first-child)';
const CMP_CARD = '.comparison-card.comparison__items-card, .comparison-card, .compare-item';
function parseCompare() {
const cards = [...document.querySelectorAll(CMP_CARD)];
const products = cards.map(c => {
const a = c.querySelector('a[href*=".html"]') || c.querySelector('a[href]');
return { title: clean(textOf(c.querySelector('[class*="title"]') || a || c)), href: a ? a.href : '', specs: {} };
}).filter(p => p.title);
if (!products.length) return { products: [], rows: [] };
const rows = [];
document.querySelectorAll(CMP_ROW).forEach(r => {
const n = r.querySelector(CMP_NAME); if (!n) return;
const name = clean(textOf(n)).replace(/:$/, ''); if (!name) return;
const cells = [...r.querySelectorAll(CMP_CELL)].slice(0, products.length);
cells.forEach((c, i) => { const v = clean(textOf(c)); if (v && products[i].specs[name] == null) products[i].specs[name] = v; });
rows.push({ name, cells });
});
return { products, rows };
}
function highlightCompare(packs, parsed) {
document.querySelectorAll(CMP_CELL).forEach(c => { c.classList.remove('pt-cell-ok', 'pt-cell-diff', 'pt-cell-partial'); c.querySelectorAll('.pt-inline').forEach(n => n.remove()); });
(parsed.rows || []).forEach(pr => {
pr.cells.forEach((cell, i) => {
const pk = packs[i]; if (!pk) return;
const rec = pk.rows.find(r => norm(r.name) === norm(pr.name));
if (!rec || rec.status === 'only_ours') return;
cell.classList.add('pt-cell-' + rec.status);
paintLines(cell, rec);
cell.appendChild(makeInline(rec));
});
});
}
const csvEsc = v => '"' + String(v == null ? '' : v).replace(/[\r\n]+/g, ' / ').replace(/"/g, '""') + '"';
function exportCsv() {
if (!last) return toast('Нет данных');
const head = ['URL', 'Бренд', 'Модель', 'Поле', 'У нас', 'Оф. поле', 'Оф. оригинал', 'Оф. перевод', 'Статус', 'Заметки'];
const lines = [head.map(csvEsc).join(';')];
const exportRows = last.type === 'compare' ? (last.items || []).flatMap(it => (it.rows || []).map(r => ({ ...r, brand: it.brand, model: it.model, sourceUrl: it.href }))) : last.rows.map(r => ({ ...r, brand: last.brand, model: last.model, sourceUrl: location.href }));
exportRows.forEach(r => lines.push([r.sourceUrl || location.href, (BRAND_CFG[r.brand] || {}).title || '', r.model || '', r.name,
r.items ? r.items.map(m => (m.ok ? '✅' : '❌') + ' ' + m.text).join(' | ') : r.ours, r.offKey || '', r.off || '', trText(r.off || '') || '', stTitle(r.status), (r.notes || []).join(' | ')].map(csvEsc).join(';')));
const blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
a.download = 'philips-tv-spec-' + (last.model || 'report') + '.csv';
document.body.appendChild(a); a.click(); a.remove();
setTimeout(() => URL.revokeObjectURL(a.href), 5000);
toast('CSV скачан');
}
async function runNow() {
$('pt-panel').classList.add('open');
setSt('wait', 'читаю…');
if (/\/compare\//.test(location.pathname)) { await runCompare(); return; }
const ours = parseOurs(document);
const brand = detectBrand(ours.specs, ours.title, location.pathname + location.search);
const model = extractModel(brand, ours.title, location.pathname + location.search, ours.specs);
log('[START] title="'+ours.title+'" brand='+brand+' model='+model+' localFields='+Object.keys(ours.specs).length+' page='+location.href);
let nOurs = 0, official;
try {
log('[TRACE] runNow: after START');
nOurs = Object.keys(ours.specs).filter(k => !SKIP.test(k)).length;
log('[TRACE] runNow: after local field count='+nOurs);
setBody('<div class="pt-meta"><b>' + esc(ours.title) + '</b></div><div class="pt-meta">Бренд: <b>' + esc((BRAND_CFG[brand] || {}).title || 'не определён') + '</b> · модель: <b>' + esc(model || '—') + '</b> · наших полей: ' + nOurs + '</div>' + urlRow() + '<div class="pt-meta" id="pt-step">Поиск оф. карточки…</div>');
log('[TRACE] runNow: after setBody');
const ug = $('pt-urlgo'); if (ug) ug.onclick = () => { manualUrl = $('pt-url').value.trim(); GM_setValue('pt_manual_url', manualUrl); last = null; LOG.length = 0; runNow(); };
const step = m => { const e = $('pt-step'); if (e) e.textContent = m; };
if (!brand) official = { ok: false, why: 'бренд не определён — автоматический поиск остановлен' };
else if (!manualUrl && !model) official = { ok: false, why: 'модель не определена — автоматический поиск остановлен, чтобы не выбрать чужой телевизор' };
else {
log('[TRACE] runNow: before loadOfficial');
try {
official = await Promise.race([
loadOfficial(brand || 'samsung', model, manualUrl, step),
new Promise(res => setTimeout(() => res({ ok: false, why: 'таймаут поиска' }), OVERALL_MS))
]);
log('[TRACE] runNow: loadOfficial settled ok='+!!official.ok+' why='+(official.why||''));
log('[RESULT DETAIL] url='+(official.url||'')+' cacheHit='+(official._cacheHit===true)+' source='+(official._source||'unknown')+' cacheKey='+(official._cacheKey||'')+' fields='+Object.keys(official.specs||{}).length);
if (brand === 'philips') {
  const sample = Object.entries(official.specs || {}).slice(0,30).map(([k,v]) => k+'='+String(v).replace(/\\s+/g,' ').slice(0,180));
  log('[RESULT FIELDS] '+(sample.join(' || ') || '(no fields)').slice(0,5200));
}
} catch (e) {
log('[RUN ERROR] loadOfficial: '+String(e && e.stack || e));
official = { ok: false, why: String(e && e.message || e) };
}
}
const rows = official.ok ? buildRows(ours.specs, official.specs) : [];
if (official.ok) highlight(rows);
last = { title: ours.title, brand, model, rows, official, nOurs };
render(); updateSt();
log('[TRACE] runNow: finished');
} catch (e) {
log('[RUN ERROR] '+String(e && e.stack || e));
setSt('bad', 'ошибка выполнения');
last = { title: ours.title, brand, model, rows: [], official: { ok:false, why:String(e && e.message || e) }, nOurs };
try { render(); updateSt(); } catch (_) {}
}
}
async function runCompare() {
setBody('<div class="pt-meta">Читаю товары со страницы сравнения…</div>');
let parsed = { products: [], rows: [] };
for (let i = 0; i < 12; i++) { parsed = parseCompare(); if (parsed.products.length) break; await sleep(700); }
if (!parsed.products.length) { setBody('<div class="pt-warn">Товары для сравнения не найдены.</div>'); setSt('', 'Сверка TV'); return; }
const packs = [], items = [];
for (let i = 0; i < parsed.products.length; i++) {
const p = parsed.products[i];
const brand = detectBrand(p.specs, p.title, p.href);
const model = extractModel(brand, p.title, p.href, p.specs);
setBody('<div class="pt-meta">Товар ' + (i + 1) + '/' + parsed.products.length + ': <b>' + esc(model || p.title) + '</b>…</div>');
let official;
try { official = brand && model ? await loadOfficial(brand, model, '', null) : { ok: false, why: !brand ? 'бренд не определён' : 'модель не определена — поиск остановлен' }; }
catch (e) { official = { ok: false, why: String(e && e.message || e) }; }
const rows = official.ok ? buildRows(p.specs, official.specs) : [];
packs.push({ rows, official });
items.push({ title: p.title, href: p.href, brand, model, rows, official });
}
highlightCompare(packs, parsed);
last = { type: 'compare', items, rows: [], official: items[0] ? items[0].official : null, title: 'Сравнение', brand: '', model: '', nOurs: 0 };
/* для compare рисуem сводку */
pops = [];
let html = '';
items.forEach(it => {
html += '<div class="pt-meta" style="margin-top:8px"><b>' + esc(it.title) + '</b> · ' + esc((BRAND_CFG[it.brand] || {}).title || '?') + ' · ' + esc(it.model || '—') + '</div>' +
'<div class="pt-src"><div class="pt-src-head"><span>' + esc(it.model || '') + '</span>' + (it.official.url ? '<a href="' + esc(it.official.url) + '" target="_blank">оф.</a>' : '') + '</div>' +
(it.official.ok ? '<div style="padding:13px 15px">' + chips(it.rows) + '</div>' + tableHtml(it.rows) : '<div style="padding:12px 15px"><div class="pt-warn">' + esc(it.official.why || 'не найдено') + '</div></div>') + '</div>';
});
setBody(html + '<div class="pt-actions"><button class="pt-btn" id="pt-csv">Общий CSV</button><button class="pt-btn ghost" id="pt-rerun">Перепроверить</button></div>');
$('pt-csv').onclick = exportCsv;
$('pt-rerun').onclick = () => { last = null; LOG.length = 0; runNow(); };
body.querySelectorAll('.pt-show[data-pop]').forEach(b => b.onclick = e => { e.preventDefault(); e.stopPropagation(); showPop(b, pops[+b.dataset.pop]); });
const d = items.reduce((s, it) => s + it.rows.filter(r => r.status === 'diff').length, 0);
setSt(d ? 'diff' : 'ok', d ? d + ' расхожд.' : 'Сверка: совпало');
}
function init() {
if (!/philips-tv\.ru$/.test(location.hostname.replace(/^www\./, ''))) return;
try { GM_registerMenuCommand('Сверить с оф. сайтом бренда', runNow); } catch (e) {}
setSt('', 'Сверка TV v' + VER);
}
init();
})();
