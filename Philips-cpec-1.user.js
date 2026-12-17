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

  const VERSION = '0.2.0';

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

  function buildResult() {
    // Обе структуры проверяются независимо от домена текущей страницы.
    const ourRecords = parseOurSite(document);
    const philipsRecords = parsePhilips(document);
    const pageType = detectPage(ourRecords.length, philipsRecords.length);
    const records = ourRecords.concat(philipsRecords);

    return {
      parser: 'Philips CPEC Parser 1',
      version: VERSION,
      pageType,
      url: location.href,
      title: clean(document.querySelector('h1')?.textContent || document.title),
      model: (location.href.match(/(?:c-p\\/)?([0-9]{2,3}[a-z0-9]+[_/-]?[0-9]{0,2})/i) || [])[1] || '',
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
    info.style.cssText = 'color:#555;margin-bottom:10px;overflow-wrap:anywhere;';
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
    panel.append(heading, info, counts, preview, actions);
    document.body.append(panel);
  }

  const result = buildResult();
  window.PhilipsCpecParser1 = { buildResult, parseOurSite, parsePhilips, result };
  console.info('[Philips CPEC Parser 1]', result);
  showPanel(result);
})();
