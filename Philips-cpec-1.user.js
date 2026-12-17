// ==UserScript==
// @name         Philips CPEC Parser 1 — диагностический парсер
// @namespace    https://asko-russia.ru/
// @version      0.4.0
// @description  Отдельный тестовый сборщик характеристик Philips и карточки нашего сайта.
// @match        *://*/*
// @grant        GM_setClipboard
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  const VERSION = '0.4.0';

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
  console.group('[Philips CPEC Parser 1] Подробная диагностика');
  console.info('Итоговый результат:', result);
  console.table(result.diagnostics.selectorCounts);
  console.info('Этапы парсинга:', result.diagnostics.parseStages);
  console.info('Примеры найденных DOM-элементов:', result.diagnostics.samples);
  console.info('JSON с признаками характеристик:', result.diagnostics.jsonHints);
  console.groupEnd();
  showPanel(result);

  // Philips часто дорисовывает спецификации после document-idle (React/hydration).
  // Делаем ограниченные повторные проверки и обновляем панель только при изменении результата.
  const retryDelays = [500, 1200, 2500, 4500, 7000];
  retryDelays.forEach((delay, index) => {
    setTimeout(() => {
      const next = buildResult(document, index + 1);
      const changed = next.counts.ourSite !== result.counts.ourSite ||
        next.counts.philips !== result.counts.philips ||
        next.diagnostics.status !== result.diagnostics.status;
      result = next;
      window.PhilipsCpecParser1.result = result;
      if (changed || index === retryDelays.length - 1) {
        console.group('[Philips CPEC Parser 1] Повторная проверка #' + (index + 1));
        console.info('Итог:', result);
        console.table(result.diagnostics.selectorCounts);
        console.info('Этапы парсинга:', result.diagnostics.parseStages);
        console.info('Примеры DOM:', result.diagnostics.samples);
        console.groupEnd();
        showPanel(result);
      }
    }, delay);
  });
})();
