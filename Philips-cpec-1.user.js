// ==UserScript==
// @name         Philips CPEC Parser 1 — диагностический парсер
// @namespace    https://asko-russia.ru/
// @version      0.6.0
// @description  Отдельный тестовый сборщик характеристик Philips и карточки нашего сайта.
// @match        *://*/*
// @connect      www.philips.co.uk
// @connect      philips.co.uk
// @connect      www.philips.com
// @connect      philips.com
// @connect      r.jina.ai
// @connect      api.allorigins.win
// @connect      corsproxy.io
// @connect      api.codetabs.com
// @connect      html.duckduckgo.com
// @connect      lite.duckduckgo.com
// @connect      www.bing.com
// @grant        GM_setClipboard
// @grant        GM_xmlhttpRequest
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  const VERSION = '0.6.0';

  function clean(value) {
    return String(value == null ? '' : value)
      .replace(/\u00a0/g, ' ')
      .replace(/[\t\r ]+/g, ' ')
      .replace(/\s*\n\s*/g, '\n')
      .replace(/\n{2,}/g, '\n')
      .trim();
  }

  function elementText(element) {
    if (!element) return '';
    // Сохраняем переносы строк в списках и <br>, чтобы не склеивать значения.
    const clone = element.cloneNode(true);
    clone.querySelectorAll('br').forEach(br => br.replaceWith('\n'));
    clone.querySelectorAll('li').forEach((li, index) => {
      if (index) li.insertAdjacentText('beforebegin', '\n');
    });
    return clean(clone.textContent || '');
  }

  function addRecord(list, seen, name, value, group, source) {
    name = clean(name).replace(/:$/, '');
    value = clean(value);
    if (!name || !value || name === value) return;
    const key = [name.toLocaleLowerCase(), value.toLocaleLowerCase(), group || ''].join('|');
    if (seen.has(key)) return;
    seen.add(key);
    list.push({ name, value, group: group || '', source });
  }

  function parseOurSite(doc) {
    const records = [];
    const seen = new Set();

    // Основной блок характеристик: аккордеоны с группами.
    doc.querySelectorAll('.accordeons__item, .accordeon').forEach(section => {
      const group = elementText(section.querySelector('.accordeon__title, .accordeon__header h4'));
      section.querySelectorAll('.props-list__item').forEach(item => {
        const values = item.querySelectorAll('.props-list__item-value');
        if (values.length < 2) return;
        addRecord(records, seen, elementText(values[0]), elementText(values[1]), group, 'our-main');
      });
    });

    // Короткий блок вверху карточки. Не дублируем одинаковые пары из основного блока.
    doc.querySelectorAll('.product__props-list .props-list__item').forEach(item => {
      const values = item.querySelectorAll('.props-list__item-value');
      if (values.length < 2) return;
      addRecord(records, seen, elementText(values[0]), elementText(values[1]), 'Краткие характеристики', 'our-short');
    });

    // Резервный вариант для других шаблонов сайта.
    doc.querySelectorAll('.characteristics__row, .spec-row').forEach(row => {
      const name = row.querySelector('.characteristics__name, .spec-name, .name');
      const value = row.querySelector('.characteristics__property, .spec-value, .value');
      if (name && value) addRecord(records, seen, elementText(name), elementText(value), '', 'our-fallback');
    });

    return records;
  }

  function parsePhilips(doc, trace = {}) {
    const records = [];
    const seen = new Set();
    const stats = { labelsFound: 0, rowsFound: 0, valueNodesFound: 0, emptyLabels: 0, emptyValues: 0, parsedByTestId: 0, parsedByDl: 0 };
    const samples = [];
    const labels = Array.from(doc.querySelectorAll('p[data-testid^="specification-section-item"]'));
    stats.labelsFound = labels.length;

    labels.forEach(label => {
      const row = label.closest('[class*="_1l2gnmq7"]') || label.parentElement;
      if (row) stats.rowsFound++;
      let valueBox = label.nextElementSibling;
      if (!valueBox && row) valueBox = Array.from(row.children).find(node => node !== label && /^(DIV|P|SPAN)$/.test(node.tagName));
      if (!valueBox && row) valueBox = row.querySelector(':scope > div, :scope > p, :scope > span');
      if (valueBox) stats.valueNodesFound++;
      const name = elementText(label);
      const value = elementText(valueBox);
      if (!name) stats.emptyLabels++;
      if (!value) stats.emptyValues++;
      const section = label.closest('section[data-testid^="specification-section-"]');
      const heading = section && section.querySelector('h2 button p, h2');
      const before = records.length;
      addRecord(records, seen, name, value, elementText(heading), 'philips-testid');
      if (records.length > before) stats.parsedByTestId++;
      if (samples.length < 5) samples.push({
        testid: label.getAttribute('data-testid'), label: name.slice(0, 100), value: value.slice(0, 140),
        rowTag: row && row.tagName, rowClass: row && String(row.className || '').slice(0, 160),
        nextTag: label.nextElementSibling && label.nextElementSibling.tagName, sectionFound: !!section
      });
    });

    if (records.length < 5) {
      doc.querySelectorAll('section[data-testid^="specification-section-"]').forEach(section => {
        const group = elementText(section.querySelector('h2 button p, h2'));
        section.querySelectorAll('p[data-testid^="specification-section-item"]').forEach(label => {
          const row = label.closest('[class*="_1l2gnmq7"]') || label.parentElement;
          const value = label.nextElementSibling || (row && Array.from(row.children).find(node => node !== label && node.tagName === 'DIV'));
          if (value) addRecord(records, seen, elementText(label), elementText(value), group, 'philips-section-fallback');
        });
      });
    }
    doc.querySelectorAll('dt').forEach(dt => {
      const dd = dt.nextElementSibling;
      if (dd && dd.tagName === 'DD') {
        const before = records.length;
        addRecord(records, seen, elementText(dt), elementText(dd), '', 'philips-dl');
        if (records.length > before) stats.parsedByDl++;
      }
    });
    trace.stats = stats;
    trace.samples = samples;
    return records;
  }

  function getDiagnostics(doc, ourRecords, philipsRecords, trace, retry) {
    const selectors = {
      specificationRoot: '[data-testid="specification-sections"]',
      anySpecificationTestId: '[data-testid*="specification"]',
      specificationSections: 'section[data-testid^="specification-section-"]',
      specificationItems: 'p[data-testid^="specification-section-item"]',
      anyTestId: '[data-testid]',
      definitionTerms: 'dt',
      jsonLd: 'script[type="application/ld+json"]',
      nextData: 'script#__NEXT_DATA__',
      appRoots: '#__next, #root, [data-reactroot]'
    };
    const selectorCounts = {};
    Object.entries(selectors).forEach(([key, selector]) => { selectorCounts[key] = doc.querySelectorAll(selector).length; });
    const jsonScripts = Array.from(doc.querySelectorAll('script')).filter(x =>
      /application\/(?:ld\+json|json)/i.test(x.type || '') || x.id === '__NEXT_DATA__'
    );
    const jsonHints = jsonScripts.map((script, index) => {
      const content = script.textContent || '';
      const hints = ['specification', 'technical', 'feature', 'product', 'model'].filter(word => content.toLowerCase().includes(word));
      return { index, id: script.id || '', type: script.type || '', length: content.length, hints };
    }).filter(x => x.hints.length).slice(0, 10);
    const bodyText = (doc.body && doc.body.innerText || '').trim();
    const html = doc.documentElement && doc.documentElement.outerHTML || '';
    let status = 'philips-markup-absent';
    if (philipsRecords.length) status = 'parsed';
    else if (selectorCounts.specificationItems) status = 'labels-found-values-not-parsed';
    else if (selectorCounts.specificationSections) status = 'sections-found-items-absent';
    else if (selectorCounts.anySpecificationTestId) status = 'specification-markup-changed';
    else if (jsonHints.length) status = 'possible-data-in-json';
    else if (bodyText.length < 300) status = 'page-empty-or-blocked';
    else if (/captcha|access denied|robot|forbidden/i.test(bodyText)) status = 'blocked-or-captcha';
    return {
      status, retry, url: location.href, hostname: location.hostname, title: doc.title || '',
      readyState: doc.readyState, contentType: doc.contentType || '', bodyTextLength: bodyText.length,
      htmlLength: html.length, selectorCounts, ourSiteRecords: ourRecords.length, philipsRecords: philipsRecords.length,
      jsonScriptCount: jsonScripts.length, jsonHints, parseStages: trace.stats || {}, samples: trace.samples || [],
      bodyPreview: bodyText.slice(0, 500)
    };
  }

  function detectPage(ourCount, philipsCount) {
    if (ourCount && philipsCount) return 'mixed';
    if (philipsCount) return 'philips';
    if (ourCount) return 'our-site';
    return 'unknown';
  }

  function groupRecords(records) {
    const grouped = {};
    records.forEach(record => {
      const group = record.group || 'Без группы';
      if (!grouped[group]) grouped[group] = [];
      grouped[group].push({ name: record.name, value: record.value });
    });
    return grouped;
  }

  function buildResult(doc = document, retry = 0) {
    // Обе структуры проверяются независимо от домена текущей страницы.
    const ourRecords = parseOurSite(doc);
    const trace = {};
    const philipsRecords = parsePhilips(doc, trace);
    const diagnostics = getDiagnostics(doc, ourRecords, philipsRecords, trace, retry);
    const pageType = detectPage(ourRecords.length, philipsRecords.length);
    const records = ourRecords.concat(philipsRecords);

    return {
      parser: 'Philips CPEC Parser 1',
      version: VERSION,
      pageType,
      diagnostics,
      url: location.href,
      title: clean(doc.querySelector('h1')?.textContent || doc.title),
      model: (location.href.match(/(?:c-p\/)?([0-9]{2,3}[a-z0-9]+[_/-]?[0-9]{0,2})/i) || [])[1] || '',
      counts: { ourSite: ourRecords.length, philips: philipsRecords.length, total: records.length },
      ourSite: { count: ourRecords.length, records: ourRecords, grouped: groupRecords(ourRecords) },
      philips: { count: philipsRecords.length, records: philipsRecords, grouped: groupRecords(philipsRecords) },
      count: records.length,
      records,
      grouped: groupRecords(records)
    };
  }

  const READER = url => 'https://r.jina.ai/' + url;
  const RELAYS = [
    url => 'https://api.allorigins.win/raw?url=' + encodeURIComponent(url),
    url => 'https://corsproxy.io/?' + encodeURIComponent(url),
    url => 'https://api.codetabs.com/v1/proxy?quest=' + encodeURIComponent(url)
  ];
  const networkLog = [];
  function netLog(stage, details = {}) {
    const item = { time: new Date().toISOString(), stage, ...details };
    networkLog.push(item);
    console.info('[Philips CPEC Parser 1][' + stage + ']', details);
  }
  function gmFetch(url, timeout = 25000, headers = {}) {
    return new Promise(resolve => {
      let finished = false;
      const done = value => { if (!finished) { finished = true; resolve(value); } };
      try {
        GM_xmlhttpRequest({
          method: 'GET', url, timeout,
          headers: Object.assign({ Accept: 'text/html,text/plain,*/*;q=0.8', 'Accept-Language': 'en-GB,en;q=0.9,ru;q=0.7' }, headers),
          onload: response => done({ status: response.status, text: response.responseText || '', finalUrl: response.finalUrl || url }),
          onerror: error => done({ status: 0, text: '', error: String(error && error.error || 'network-error'), finalUrl: url }),
          ontimeout: () => done({ status: -1, text: '', error: 'timeout', finalUrl: url })
        });
      } catch (error) { done({ status: 0, text: '', error: String(error), finalUrl: url }); }
      setTimeout(() => done({ status: -1, text: '', error: 'timeout-guard', finalUrl: url }), timeout + 2000);
    });
  }
  function modelBase(model) {
    return String(model || '').trim().replace(/\/(?:12|10|11|13|16)$/i, '').replace(/[^a-z0-9]/gi, '').toLowerCase();
  }
  function canonicalFromHtml(html) {
    const source = String(html || '');
    const match = source.match(/<link\b[^>]*rel=["']canonical["'][^>]*href=["']([^"']+)/i) ||
      source.match(/<meta\b[^>]*property=["']og:url["'][^>]*content=["']([^"']+)/i);
    return match ? match[1].replace(/&amp;/g, '&') : '';
  }
  function htmlHasModel(html, model) {
    const base = modelBase(model);
    const source = String(html || '');
    const title = (source.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i) || [,''])[1];
    const h1 = (source.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i) || [,''])[1];
    const og = (source.match(/<meta\b[^>]*property=["']og:title["'][^>]*content=["']([^"']+)/i) || [,''])[1];
    return !!base && (title + ' ' + h1 + ' ' + og).toLowerCase().replace(/[^a-z0-9]/g, '').includes(base);
  }
  function officialProductUrl(url, model) {
    try {
      const parsed = new URL(url);
      const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
      const path = decodeURIComponent(parsed.pathname).toLowerCase();
      return ['philips.co.uk', 'philips.com'].includes(host) &&
        /^\/c-p\//.test(path) && path.replace(/[^a-z0-9]/g, '').includes(modelBase(model));
    } catch (_) { return false; }
  }
  function productLinks(html, model) {
    const decoded = String(html || '').replace(/&amp;/g, '&').replace(/%2f/gi, '/').replace(/%3a/gi, ':');
    const matches = decoded.match(/https?:\/\/(?:www\.)?philips\.(?:co\.uk|com)\/[^\s"'<>)]*|(?:https?:)?\/\/(?:www\.)?philips\.(?:co\.uk|com)\/[^\s"'<>)]*|\/c-p\/[A-Za-z0-9_./%-]+/gi) || [];
    const out = [];
    matches.forEach(raw => {
      let url = raw.replace(/[),;]+$/g, '');
      if (url.startsWith('//')) url = 'https:' + url;
      if (url.startsWith('/')) url = 'https://www.philips.co.uk' + url;
      try { url = new URL(url).href; } catch (_) { return; }
      if (officialProductUrl(url, model) && !out.includes(url)) out.push(url);
    });
    return out;
  }
  async function fetchOfficial(url, waitSelector = '') {
    // Транспорт повторяет основной Philips-cpec-checker: direct -> relays -> Jina Reader.
    const attempts = [{ url, via: 'direct', timeout: 16000 }];
    RELAYS.forEach((relay, i) => attempts.push({ url: relay(url), via: 'relay' + (i + 1), timeout: 28000 }));
    attempts.push({ url: READER(url), via: 'reader', timeout: 55000, headers: {
      'X-Return-Format': 'html', 'X-Timeout': '25',
      ...(waitSelector ? { 'X-Wait-For-Selector': waitSelector } : {})
    }});
    for (const attempt of attempts) {
      netLog('request-start', { via: attempt.via, url: attempt.url, sourceUrl: url });
      const response = await gmFetch(attempt.url, attempt.timeout, attempt.headers || {});
      netLog('request-finish', { via: attempt.via, requestedUrl: attempt.url, status: response.status,
        bytes: response.text.length, finalUrl: response.finalUrl, error: response.error || '' });
      if (response.status === 200 && response.text.length > 400) {
        return { html: response.text, url: response.finalUrl || url, via: attempt.via, requestedUrl: url };
      }
      // Как в основном скрипте: подтверждённый 404 означает отсутствие точного URL.
      if (response.status === 404) break;
    }
    return null;
  }

  async function verifyOfficialCandidate(candidate, model) {
    if (!officialProductUrl(candidate, model)) return null;
    netLog('candidate-check', { url: candidate });
    const page = await fetchOfficial(candidate, '[data-testid^="specification-section-item"]');
    if (!page) {
      netLog('candidate-empty', { url: candidate });
      return null;
    }
    const canonical = canonicalFromHtml(page.html);
    const finalUrl = page.url && !/^https?:\/\/r\.jina\.ai/i.test(page.url) ? page.url : '';
    const target = canonical || (finalUrl && officialProductUrl(finalUrl, model) ? finalUrl : '');
    const hay = (String(page.html || '').replace(/&amp;/g, '&') + ' ' + candidate + ' ' + target)
      .toLowerCase().replace(/[^a-z0-9]/g, '');
    const matched = hay.includes(modelBase(model));
    const validTarget = !!target && officialProductUrl(target, model);
    netLog('candidate-verify', { url: candidate, via: page.via, finalUrl: page.url,
      canonical, target, modelMatched: matched, validOfficialProductUrl: validTarget,
      hasSpecMarkers: /specification-section-item|specification-sections/i.test(page.html) });
    if (matched && (validTarget || /\/c-p\//i.test(page.html))) {
      return { ...page, canonical: target || canonical, modelMatched: true };
    }
    // Основной скрипт дополнительно проверяет исходный URL через Reader,
    // если Philips перенаправил запрос на общий каталог.
    if (matched && !validTarget) {
      netLog('candidate-reader-recheck-start', { url: candidate });
      const rr = await gmFetch(READER(candidate), 55000, {
        'X-Return-Format': 'html', 'X-Timeout': '28',
        'X-Wait-For-Selector': '[data-testid^="specification-section-item"]'
      });
      const canon2 = canonicalFromHtml(rr.text);
      const readerMatched = htmlHasModel(rr.text, model);
      netLog('candidate-reader-recheck-finish', { status: rr.status, bytes: rr.text.length,
        finalUrl: rr.finalUrl, canonical: canon2, modelMatched: readerMatched });
      if (rr.status === 200 && rr.text && ((canon2 && officialProductUrl(canon2, model)) ||
        (!canon2 && readerMatched && /\/c-p\//i.test(rr.text)))) {
        return { html: rr.text, url: canon2 || candidate, via: 'reader', requestedUrl: candidate,
          canonical: canon2, modelMatched: true };
      }
    }
    return null;
  }

  async function findOfficialPhilips(model) {
    const base = modelBase(model);
    const candidates = [];
    // Полностью повторяем порядок и варианты URL из findCard() основного скрипта.
    const variants = [...new Set([model, /\//.test(model) ? model : model + '/12'])];
    variants.forEach(value => {
      const u = value.replace(/\//g, '_');
      candidates.push(
        'https://www.philips.co.uk/c-p/' + u + '/',
        'https://www.philips.co.uk/c-p/' + u.toLowerCase() + '/',
        'https://www.philips.co.uk/c-p/' + u + '_12/',
        'https://www.philips.co.uk/c-p/' + u + '_12',
        'https://www.philips.com/c-p/' + u + '/',
        'https://www.philips.com/c-p/' + u + '_12/'
      );
    });
    for (const url of [...new Set(candidates)]) {
      const found = await verifyOfficialCandidate(url, model);
      if (found) return found;
    }

    const queries = [...new Set([model, base, base + ' TV', base + ' Philips'])];
    for (const query of queries) {
      const searchUrls = [
        'https://www.philips.co.uk/c-w/search?q=' + encodeURIComponent(query),
        'https://www.philips.co.uk/search?q=' + encodeURIComponent(query),
        'https://html.duckduckgo.com/html/?q=' + encodeURIComponent('site:philips.co.uk/c-p/ ' + query),
        'https://www.bing.com/search?q=' + encodeURIComponent('site:philips.co.uk/c-p/ ' + query)
      ];
      for (const searchUrl of searchUrls) {
        netLog('search-start', { query, url: searchUrl });
        const page = await fetchOfficial(searchUrl);
        if (!page) {
          netLog('search-empty', { query, url: searchUrl });
          continue;
        }
        const links = productLinks(page.html, model);
        netLog('search-results', { query, via: page.via, finalUrl: page.url, productLinks: links });
        for (const link of links) {
          const found = await verifyOfficialCandidate(link, model);
          if (found) return found;
        }
        // Тот же дополнительный проход Reader по поисковой выдаче, что и в основном скрипте.
        const rr = await gmFetch(READER(searchUrl), 45000, { 'X-Return-Format': 'html' });
        netLog('search-reader-finish', { query, status: rr.status, bytes: rr.text.length,
          finalUrl: rr.finalUrl, error: rr.error || '' });
        if (rr.status === 200 && rr.text) {
          const readerLinks = productLinks(rr.text, model);
          netLog('search-reader-results', { query, productLinks: readerLinks });
          for (const link of readerLinks) {
            const found = await verifyOfficialCandidate(link, model);
            if (found) return found;
          }
        }
      }
    }
    netLog('official-card-not-found', { model });
    return null;
  }
  async function loadOfficialPhilips(model) {
    netLog('official-lookup-start', { model });
    if (!model || modelBase(model).length < 5) {
      netLog('official-lookup-abort', { reason: 'model-not-detected' });
      return { records: [], outcome: 'model-not-detected' };
    }
    const page = await findOfficialPhilips(model);
    if (!page) {
      netLog('official-lookup-failed', { reason: 'no-verified-product-page' });
      return { records: [], outcome: 'official-card-not-found' };
    }
    const officialDoc = new DOMParser().parseFromString(page.html, 'text/html');
    const trace = {};
    let records = parsePhilips(officialDoc, trace);
    const initialCount = records.length;
    netLog('official-html-parsed', { pageUrl: page.url, canonical: page.canonical, via: page.via,
      title: officialDoc.title, htmlLength: page.html.length,
      markerCount: officialDoc.querySelectorAll('[data-testid^="specification-section-item"]').length,
      parsedCount: records.length, parseStages: trace.stats || {} });
    if (records.length < 8 && page.via !== 'reader') {
      netLog('reader-retry-start', { url: page.requestedUrl || page.url });
      const reader = await gmFetch(READER(page.requestedUrl || page.url), 60000, {
        'X-Return-Format': 'html', 'X-Timeout': '28', 'X-Wait-For-Selector': '[data-testid^="specification-section-item"]'
      });
      netLog('reader-retry-finish', { status: reader.status, bytes: reader.text.length,
        finalUrl: reader.finalUrl, error: reader.error || '' });
      if (reader.status === 200 && reader.text) {
        const readerDoc = new DOMParser().parseFromString(reader.text, 'text/html');
        const readerTrace = {};
        const readerRecords = parsePhilips(readerDoc, readerTrace);
        netLog('reader-html-parsed', { title: readerDoc.title, htmlLength: reader.text.length,
          markerCount: readerDoc.querySelectorAll('[data-testid^="specification-section-item"]').length,
          parsedCount: readerRecords.length, parseStages: readerTrace.stats || {} });
        if (readerRecords.length > records.length) records = readerRecords;
      }
    }
    netLog('official-lookup-complete', { outcome: records.length ? 'success' : 'page-found-but-no-specs',
      officialUrl: page.canonical || page.url, via: page.via, initialCount, finalCount: records.length });
    return { records, outcome: records.length ? 'success' : 'page-found-but-no-specs',
      officialUrl: page.canonical || page.url, via: page.via, parseStages: trace.stats || {} };
  }

  function showPanel(result) {
    const old = document.getElementById('philips-cpec-parser1-panel');
    if (old) old.remove();
    const panel = document.createElement('div');
    panel.id = 'philips-cpec-parser1-panel';
    panel.style.cssText = 'position:fixed;z-index:2147483647;right:16px;bottom:16px;width:min(460px,calc(100vw - 32px));max-height:75vh;overflow:auto;background:#fff;color:#222;border:1px solid #888;border-radius:10px;box-shadow:0 4px 24px #0004;padding:14px;font:13px/1.45 Arial,sans-serif;';
    const heading = document.createElement('div');
    heading.textContent = 'Philips CPEC Parser 1 · v' + result.version;
    heading.style.cssText = 'font-weight:bold;font-size:14px;margin-bottom:8px;';
    const info = document.createElement('div');
    info.textContent = result.pageType + ' · ' + result.title;
    info.style.cssText = 'color:#555;margin-bottom:6px;overflow-wrap:anywhere;';
    const diagnostics = document.createElement('div');
    const d = result.diagnostics || {};
    diagnostics.textContent = 'Этап: ' + (d.status || 'n/a') + ' · секций: ' + (((d.selectorCounts || {}).specificationSections) || 0) + ' · меток: ' + (((d.selectorCounts || {}).specificationItems) || 0) + ' · узлов значений: ' + ((d.parseStages || {}).valueNodesFound || 0) + ' · попытка: ' + (d.retry || 0);
    diagnostics.style.cssText = 'font-size:11px;color:#666;margin-bottom:8px;overflow-wrap:anywhere;';
    const counts = document.createElement('div');
    counts.style.cssText = 'display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;margin:10px 0;';
    [['Наш сайт', result.counts.ourSite], ['Philips', result.counts.philips], ['Всего', result.counts.total]].forEach(([label, count]) => {
      const cell = document.createElement('div');
      cell.style.cssText = 'background:#f2f4f6;border-radius:6px;padding:8px;text-align:center;';
      const strong = document.createElement('div');
      strong.textContent = String(count);
      strong.style.cssText = 'font-size:20px;font-weight:bold;';
      const caption = document.createElement('div');
      caption.textContent = label;
      caption.style.cssText = 'font-size:11px;color:#555;';
      cell.append(strong, caption);
      counts.append(cell);
    });
    const preview = document.createElement('pre');
    const ourPreview = result.ourSite.records.slice(0, 4).map(x => x.name + ': ' + x.value).join('\\n') || 'Не найдены';
    const philipsPreview = result.philips.records.slice(0, 4).map(x => x.name + ': ' + x.value).join('\\n') || 'Не найдены';
    preview.textContent = 'НАШ САЙТ\\n' + ourPreview + '\\n\\nPHILIPS\\n' + philipsPreview;
    preview.style.cssText = 'white-space:pre-wrap;overflow-wrap:anywhere;max-height:260px;overflow:auto;background:#f5f5f5;padding:8px;border-radius:6px;';
    const actions = document.createElement('div');
    actions.style.cssText = 'display:flex;gap:8px;margin-top:10px;';
    const copy = document.createElement('button');
    copy.textContent = 'Копировать JSON';
    copy.style.cssText = 'padding:7px 10px;cursor:pointer;';
    copy.addEventListener('click', () => {
      const json = JSON.stringify(result, null, 2);
      if (typeof GM_setClipboard === 'function') GM_setClipboard(json, 'text');
      else if (navigator.clipboard?.writeText) navigator.clipboard.writeText(json);
      copy.textContent = 'Скопировано';
    });
    const close = document.createElement('button');
    close.textContent = 'Закрыть';
    close.style.cssText = 'padding:7px 10px;cursor:pointer;';
    close.addEventListener('click', () => panel.remove());
    actions.append(copy, close);
    const logPreview = document.createElement('pre');
    logPreview.textContent = JSON.stringify(d, null, 2);
    logPreview.style.cssText = 'white-space:pre-wrap;overflow-wrap:anywhere;max-height:190px;overflow:auto;background:#fff8e8;padding:8px;border-radius:6px;font-size:10px;';
    logPreview.hidden = true;
    const toggleLog = document.createElement('button');
    toggleLog.textContent = 'Показать подробный лог';
    toggleLog.style.cssText = 'padding:6px 9px;cursor:pointer;margin-top:8px;';
    toggleLog.addEventListener('click', () => { logPreview.hidden = !logPreview.hidden; toggleLog.textContent = logPreview.hidden ? 'Показать подробный лог' : 'Скрыть подробный лог'; });
    panel.append(heading, info, diagnostics, counts, preview, toggleLog, logPreview, actions);
    document.body.append(panel);
  }

  let result = buildResult(document, 0);
  window.PhilipsCpecParser1 = { buildResult, parseOurSite, parsePhilips, getDiagnostics, get result() { return result; } };
  console.group('[Philips CPEC Parser 1] Страница магазина');
  console.info('DOM магазина (только источник модели и наших характеристик):', result);
  console.groupEnd();
  showPanel(result);

  (async () => {
    const model = result.model || ((result.title.match(/\b[0-9]{2,3}MLED[0-9A-Z/]*\b/i) || [])[0] || '');
    result.model = model;
    result.diagnostics.officialLookup = { status: 'started', model, logs: networkLog };
    showPanel(result);
    const official = await loadOfficialPhilips(model);
    result.philips = { count: official.records.length, records: official.records, grouped: groupRecords(official.records) };
    result.counts.philips = official.records.length;
    result.counts.total = result.counts.ourSite + result.counts.philips;
    result.records = result.ourSite.records.concat(official.records);
    result.count = result.records.length;
    result.grouped = groupRecords(result.records);
    result.diagnostics.officialLookup = {
      status: official.outcome, model, officialUrl: official.officialUrl || '',
      via: official.via || '', parseStages: official.parseStages || {}, logs: networkLog.slice()
    };
    result.diagnostics.networkLog = networkLog.slice();
    window.PhilipsCpecParser1.result = result;
    console.group('[Philips CPEC Parser 1] Получение официальных характеристик');
    console.info('Итог поиска:', result.diagnostics.officialLookup);
    console.table(networkLog);
    console.info('Итоговый JSON:', result);
    console.groupEnd();
    showPanel(result);
  })().catch(error => {
    netLog('fatal-error', { message: String(error && error.stack || error) });
    result.diagnostics.officialLookup = { status: 'fatal-error', model: result.model, error: String(error), logs: networkLog.slice() };
    result.diagnostics.networkLog = networkLog.slice();
    window.PhilipsCpecParser1.result = result;
    showPanel(result);
  });

})();
