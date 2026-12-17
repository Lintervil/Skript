// ==UserScript==
// @name         Philips CPEC Parser 1 — диагностический парсер
// @namespace    https://asko-russia.ru/
// @version      0.1.0
// @description  Отдельный тестовый сборщик характеристик Philips и карточки нашего сайта.
// @match        *://*/*
// @grant        GM_setClipboard
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  const VERSION = '0.1.0';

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

  function parsePhilips(doc) {
    const records = [];
    const seen = new Set();

    // Актуальная разметка Philips: label p[data-testid] + соседний div со значением.
    doc.querySelectorAll('p[data-testid^="specification-section-item"]').forEach(label => {
      const row = label.closest('[class*="_1l2gnmq7"]') || label.parentElement;
      const valueBox = label.nextElementSibling || (row && row.querySelector('div'));
      if (!valueBox) return;

      let group = '';
      const section = label.closest('section[data-testid^="specification-section-"]');
      if (section) {
        const heading = section.querySelector('h2 button p, h2');
        group = elementText(heading);
      }
      addRecord(records, seen, elementText(label), elementText(valueBox), group, 'philips-testid');
    });

    // Резервный разбор секций, если data-testid отсутствует или изменился.
    if (records.length < 5) {
      doc.querySelectorAll('section[data-testid^="specification-section-"]').forEach(section => {
        if (!section.querySelector('[data-testid^="specification-section-item"]')) return;
        const group = elementText(section.querySelector('h2 button p, h2'));
        section.querySelectorAll('div[class*="_1l2gnmq7"]').forEach(row => {
          const label = row.querySelector('p[data-testid]');
          const value = label && label.nextElementSibling;
          if (label && value) {
            addRecord(records, seen, elementText(label), elementText(value), group, 'philips-section-fallback');
          }
        });
      });
    }

    // Дополнительные стандартные пары dl/dt/dd.
    doc.querySelectorAll('dt').forEach(dt => {
      const dd = dt.nextElementSibling;
      if (dd && dd.tagName === 'DD') {
        addRecord(records, seen, elementText(dt), elementText(dd), '', 'philips-dl');
      }
    });

    return records;
  }

  function detectPage() {
    const host = location.hostname.toLowerCase();
    if (host.includes('philips.')) return 'philips';
    if (document.querySelector('.props-list__item')) return 'our-site';
    return 'unknown';
  }

  function buildResult() {
    const pageType = detectPage();
    let records = [];
    if (pageType === 'philips') records = parsePhilips(document);
    else if (pageType === 'our-site') records = parseOurSite(document);
    else {
      const local = parseOurSite(document);
      const official = parsePhilips(document);
      records = local.length >= official.length ? local : official;
    }

    const grouped = {};
    records.forEach(record => {
      const group = record.group || 'Без группы';
      if (!grouped[group]) grouped[group] = [];
      grouped[group].push({ name: record.name, value: record.value });
    });

    return {
      parser: 'Philips CPEC Parser 1',
      version: VERSION,
      pageType,
      url: location.href,
      title: clean(document.querySelector('h1')?.textContent || document.title),
      model: (location.href.match(/(?:c-p\/)?([0-9]{2,3}[a-z0-9]+[_/-]?[0-9]{0,2})/i) || [])[1] || '',
      count: records.length,
      records,
      grouped
    };
  }

  function showPanel(result) {
    const old = document.getElementById('philips-cpec-parser1-panel');
    if (old) old.remove();

    const panel = document.createElement('div');
    panel.id = 'philips-cpec-parser1-panel';
    panel.style.cssText = 'position:fixed;z-index:2147483647;right:16px;bottom:16px;width:min(420px,calc(100vw - 32px));max-height:70vh;overflow:auto;background:#fff;color:#222;border:1px solid #888;border-radius:10px;box-shadow:0 4px 24px #0004;padding:14px;font:13px/1.45 Arial,sans-serif;';
    const heading = document.createElement('div');
    heading.textContent = 'Philips CPEC Parser 1 · ' + result.count + ' характеристик';
    heading.style.cssText = 'font-weight:bold;font-size:14px;margin-bottom:8px;';
    const info = document.createElement('div');
    info.textContent = result.pageType + ' · ' + result.title;
    info.style.cssText = 'color:#555;margin-bottom:10px;overflow-wrap:anywhere;';
    const preview = document.createElement('pre');
    preview.textContent = result.records.slice(0, 8).map(x => x.name + ': ' + x.value).join('\n') || 'Характеристики не найдены';
    preview.style.cssText = 'white-space:pre-wrap;overflow-wrap:anywhere;max-height:180px;overflow:auto;background:#f5f5f5;padding:8px;border-radius:6px;';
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
    panel.append(heading, info, preview, actions);
    document.body.append(panel);
  }

  const result = buildResult();
  window.PhilipsCpecParser1 = { buildResult, parseOurSite, parsePhilips, result };
  console.info('[Philips CPEC Parser 1]', result);
  showPanel(result);
})();
