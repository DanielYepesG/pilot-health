// app.js - user interface. Reads the file in memory, calls parse.js and metrics.js, renders.
// Nothing is stored or sent anywhere. CSV content is always inserted as text, never as HTML.

(function () {
  'use strict';

  const {
    splitCsv, normalizeJiraRows, toDatetimeLocalValue, parseDatetimeLocalValue,
    tabulation24h, checkReferenceTime, TAB, TABULATION_BASELINE,
  } = window;

  // ---------------------------------------------------------------------------
  // State (in memory only)
  // ---------------------------------------------------------------------------

  const state = {
    data: null,            // result of normalizeJiraRows
    latestUpdated: null,   // latest "Updated" in the file: proposed reference and lower bound
    reference: null,       // reference time used by every calculation
    extraFilesIgnored: 0,
  };

  const $ = (id) => document.getElementById(id);
  const ui = {
    upload: document.querySelector('.upload'),
    dropzone: $('dropzone'),
    chooseFile: $('choose-file'),
    fileInput: $('file-input'),
    fileSummary: $('file-summary'),
    loadError: $('load-error'),
    results: $('results'),
    referenceInput: $('reference-input'),
    referenceReset: $('reference-reset'),
    referenceBadge: $('reference-badge'),
    referenceHelp: $('reference-help'),
    referenceWarning: $('reference-warning'),
    heroRate: $('hero-rate'),
    heroStatus: $('hero-status'),
    heroDetail: $('hero-detail'),
    gaugeFill: $('gauge-fill'),
    gaugeBaseline: $('gauge-baseline'),
    gaugeLabel: $('gauge-label'),
    breakdown: $('breakdown'),
    issues: $('issues'),
  };

  // ---------------------------------------------------------------------------
  // Formatting (Spanish, Colombia)
  // ---------------------------------------------------------------------------

  const LOCALE = 'es-CO';
  const dateTimeFormat = new Intl.DateTimeFormat(LOCALE, {
    day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true,
  });
  const dateFormat = new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short', year: 'numeric' });
  const oneDecimal = new Intl.NumberFormat(LOCALE, { minimumFractionDigits: 1, maximumFractionDigits: 1 });

  const fmtDateTime = (d) => (d ? dateTimeFormat.format(d) : '—');
  const fmtDate = (d) => (d ? dateFormat.format(d) : '—');
  const fmtPercent = (rate) => `${oneDecimal.format(rate * 100)} %`;
  const fmtHours = (h) => `${oneDecimal.format(h)} h`;
  const fmtPoints = (p) => `${p < 0 ? '−' : '+'}${oneDecimal.format(Math.abs(p))} pts`;
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

  // ---------------------------------------------------------------------------
  // DOM helper: builds elements with text only (no innerHTML).
  // ---------------------------------------------------------------------------

  function el(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    Object.entries(attrs).forEach(([name, value]) => {
      if (value === undefined || value === null || value === false) return;
      if (name === 'text') node.textContent = value;
      else if (name === 'class') node.className = value;
      else node.setAttribute(name, value === true ? '' : value);
    });
    [].concat(children).forEach((child) => {
      if (child === null || child === undefined || child === false) return;
      node.append(child instanceof Node ? child : document.createTextNode(String(child)));
    });
    return node;
  }

  // ---------------------------------------------------------------------------
  // Loading
  // ---------------------------------------------------------------------------

  function handleFiles(fileList) {
    const files = Array.from(fileList || []);
    if (files.length === 0) return;
    state.extraFilesIgnored = files.length - 1;
    const file = files[0];

    const reader = new FileReader();
    reader.onload = () => loadText(String(reader.result), file.name);
    reader.onerror = () => showLoadError(`No se pudo leer "${file.name}".`);
    reader.readAsText(file, 'utf-8');
  }

  function loadText(text, fileName) {
    let data;
    try {
      data = normalizeJiraRows(splitCsv(text), fileName);
    } catch (err) {
      showLoadError(`No se pudo procesar "${fileName}": ${err.message}`);
      return;
    }
    if (data.errors.length > 0) {
      showLoadError(`"${fileName}": ${data.errors.join(' ')}`);
      return;
    }

    state.data = data;
    state.latestUpdated = data.referenceTime;
    state.reference = data.referenceTime;

    ui.loadError.hidden = true;
    ui.results.hidden = false;
    ui.upload.classList.add('is-loaded');
    ui.chooseFile.textContent = 'Cambiar archivo';
    ui.referenceInput.value = toDatetimeLocalValue(state.reference);
    ui.referenceInput.min = toDatetimeLocalValue(state.latestUpdated);
    hideReferenceWarning();
    render();
  }

  function showLoadError(message) {
    state.data = null;
    ui.loadError.textContent = message;
    ui.loadError.hidden = false;
    ui.results.hidden = true;
    ui.fileSummary.hidden = true;
    ui.upload.classList.remove('is-loaded');
    ui.chooseFile.textContent = 'Elegir archivo CSV';
  }

  // ---------------------------------------------------------------------------
  // Reference time (decision 8)
  // ---------------------------------------------------------------------------

  function onReferenceChange() {
    const candidate = parseDatetimeLocalValue(ui.referenceInput.value);
    const check = checkReferenceTime(candidate, state.latestUpdated);

    if (!check.valid) {
      const usingNow = `Los cálculos siguen con la hora anterior (${fmtDateTime(state.reference)}).`;
      const message = check.reason === 'before_latest_update'
        ? `La hora de referencia no puede ser anterior a la última actualización del archivo (${fmtDateTime(state.latestUpdated)}): `
          + `no se puede exportar antes de esa hora. ${usingNow}`
        : `Escribe una fecha y hora completas. ${usingNow}`;
      showReferenceWarning(message);
      return;
    }

    hideReferenceWarning();
    state.reference = candidate;
    render();
  }

  function resetReference() {
    state.reference = state.latestUpdated;
    ui.referenceInput.value = toDatetimeLocalValue(state.reference);
    hideReferenceWarning();
    render();
  }

  function showReferenceWarning(message) {
    ui.referenceWarning.textContent = message;
    ui.referenceWarning.hidden = false;
    ui.referenceInput.classList.add('is-invalid');
  }

  function hideReferenceWarning() {
    ui.referenceWarning.hidden = true;
    ui.referenceInput.classList.remove('is-invalid');
  }

  // ---------------------------------------------------------------------------
  // Rendering
  // ---------------------------------------------------------------------------

  function render() {
    const { data } = state;
    if (!data) return;
    const result = tabulation24h(data.sessions, state.reference);
    renderFileSummary(data);
    renderReference();
    renderHero(result);
    renderBreakdown(result);
    renderIssues(data);
  }

  function renderFileSummary(data) {
    const parts = [
      el('span', { class: 'file-name', text: data.fileName }),
      el('span', {}, data.exportDate ? ['Export del ', el('strong', { text: fmtDate(data.exportDate) })]
        : 'El nombre no trae la fecha del export'),
      el('span', {}, [
        el('strong', { text: plural(data.sessions.length, 'sesión', 'sesiones') }), ' · ',
        el('strong', { text: plural(data.reports.length, 'informe', 'informes') }),
      ]),
    ];
    if (state.extraFilesIgnored > 0) {
      parts.push(el('span', { text: 'Por ahora se carga un archivo a la vez: se usó el primero.' }));
    }
    ui.fileSummary.replaceChildren(...parts);
    ui.fileSummary.hidden = false;
  }

  function renderReference() {
    const edited = state.latestUpdated && state.reference
      && state.reference.getTime() !== state.latestUpdated.getTime();
    ui.referenceBadge.hidden = !edited;
    ui.referenceReset.disabled = !edited;
    ui.referenceHelp.textContent = state.latestUpdated
      ? `Propuesta: último Updated del archivo (${fmtDateTime(state.latestUpdated)}). `
        + 'Si exportaste más tarde, corrígela; no puede ser anterior a esa hora. '
        + 'Define qué sesiones sin tabular están vencidas.'
      : 'El archivo no trae fechas de actualización: escribe la hora en que exportaste.';
  }

  function renderHero(result) {
    const { rate, compliant, denominator, baseline, belowBaseline } = result;
    ui.gaugeBaseline.style.left = `${baseline * 100}%`;
    ui.gaugeLabel.textContent = `Línea base ${Math.round(baseline * 100)} %`;

    if (rate === null) {
      ui.heroRate.textContent = '—';
      ui.heroStatus.textContent = 'Sin datos';
      ui.heroStatus.className = 'status-pill is-empty';
      ui.heroDetail.textContent = 'Todavía no hay sesiones realizadas que se puedan medir en este export.';
      ui.gaugeFill.style.width = '0%';
      ui.gaugeFill.className = 'gauge-fill';
      return;
    }

    const tone = belowBaseline ? 'is-below' : 'is-ok';
    ui.heroRate.textContent = fmtPercent(rate);
    ui.heroStatus.textContent = belowBaseline ? 'Por debajo de la línea base' : 'En o sobre la línea base';
    ui.heroStatus.className = `status-pill ${tone}`;
    ui.heroDetail.textContent = `${compliant} de ${plural(denominator, 'sesión', 'sesiones')} tabuladas en 24 h o menos · `
      + `${fmtPoints((rate - baseline) * 100)} frente a la línea base del ${Math.round(baseline * 100)} %`;
    ui.gaugeFill.style.width = `${Math.min(rate, 1) * 100}%`;
    ui.gaugeFill.className = `gauge-fill ${tone}`;
  }

  // Groups and categories of the breakdown, in display order.
  function breakdownGroups(result) {
    const { exceptions } = result;
    return [
      {
        title: 'En el cálculo',
        note: 'Cuentan para el porcentaje',
        categories: [
          { codes: [TAB.COMPLIANT], label: 'Cumplidas', hint: 'Tabuladas en 24 h o menos desde la Hora realizada', tone: 'ok' },
          { codes: [TAB.LATE], label: 'Tarde', hint: 'Tabuladas después de 24 h', tone: 'bad' },
          { codes: [TAB.OVERDUE], label: 'Vencidas', hint: 'Más de 24 h sin tabular a la hora de referencia', tone: 'bad' },
        ],
      },
      {
        title: 'Aparte',
        note: 'Se muestran, pero no cuentan',
        categories: [
          { codes: [TAB.PENDING], label: 'Pendientes en plazo', hint: 'Sin tabular, todavía dentro de 24 h' },
          {
            codes: [TAB.EXCEPTION],
            label: 'Excepciones de conectividad',
            hint: exceptions.total > 0
              ? `${exceptions.within24h} de ${exceptions.total} tabuladas en 24 h`
              : 'Etiqueta excepcion-conectividad',
          },
          { codes: [TAB.RETURNED], label: 'Devueltas', hint: 'Pasaron por corrección: su hora refleja la re-tabulación' },
        ],
      },
      {
        title: 'Excluidas',
        note: 'No entran en el cálculo',
        categories: [
          {
            codes: [TAB.CANCELLED, TAB.DUPLICATE, TAB.NOT_REALIZED, TAB.INCOMPLETE],
            label: 'Excluidas',
            hint: 'Canceladas, duplicadas, sin realizar o con horas incompletas',
          },
        ],
      },
    ];
  }

  const SUBGROUP_LABELS = {
    [TAB.CANCELLED]: 'Canceladas',
    [TAB.DUPLICATE]: 'Duplicadas',
    [TAB.NOT_REALIZED]: 'Sin realizar (programadas o reprogramadas)',
    [TAB.INCOMPLETE]: 'Datos incompletos (fecha sin hora)',
  };

  const WAITING_CATEGORIES = [TAB.PENDING, TAB.OVERDUE];
  const TIMED_CATEGORIES = [TAB.COMPLIANT, TAB.LATE, TAB.EXCEPTION, TAB.RETURNED, TAB.PENDING, TAB.OVERDUE];

  function hoursText(item) {
    if (!TIMED_CATEGORIES.includes(item.category)) return '—';
    if (item.hours === null) return 'Sin tabular';
    return WAITING_CATEGORIES.includes(item.category) ? `${fmtHours(item.hours)} sin tabular` : fmtHours(item.hours);
  }

  function itemsTable(items) {
    const sorted = items.slice().sort((a, b) => (b.hours ?? -Infinity) - (a.hours ?? -Infinity));
    const head = el('tr', {}, [
      el('th', { text: 'Tarjeta' }), el('th', { text: 'Sede' }), el('th', { text: 'Ciudad' }),
      el('th', { text: 'Estado' }), el('th', { class: 'num', text: 'Horas' }),
    ]);
    const rows = sorted.map((it) => el('tr', {}, [
      el('td', { class: 'key', text: it.key }),
      el('td', { text: it.site || '—' }),
      el('td', { text: it.city }),
      el('td', { text: it.status }),
      el('td', { class: 'num', text: hoursText(it) }),
    ]));
    return el('div', { class: 'table-wrap' }, el('table', {}, [el('thead', {}, head), el('tbody', {}, rows)]));
  }

  function renderCategory(category, result, openKeys) {
    const items = result.items.filter((it) => category.codes.includes(it.category));
    const id = category.codes.join('+');
    const details = el('details', {
      class: `category${category.tone ? ` tone-${category.tone}` : ''}${items.length === 0 ? ' is-zero' : ''}`,
      'data-id': id,
      open: openKeys.has(id),
    });

    details.append(el('summary', {}, [
      el('span', { class: 'category-count', text: items.length }),
      el('span', {}, [
        el('span', { class: 'category-label', text: category.label }),
        el('span', { class: 'category-hint', text: category.hint }),
      ]),
    ]));

    const body = el('div', { class: 'category-body' });
    if (items.length === 0) {
      body.append(el('p', { class: 'empty', text: 'Ninguna tarjeta en esta categoría.' }));
    } else if (category.codes.length === 1) {
      body.append(itemsTable(items));
    } else {
      category.codes.forEach((code) => {
        const subset = items.filter((it) => it.category === code);
        if (subset.length === 0) return;
        body.append(el('h4', { class: 'subgroup-title', text: `${SUBGROUP_LABELS[code]} · ${subset.length}` }));
        body.append(itemsTable(subset));
      });
    }
    details.append(body);
    return details;
  }

  function renderBreakdown(result) {
    // Keep open categories open when the reference time changes.
    const openKeys = new Set(Array.from(ui.breakdown.querySelectorAll('details[open]')).map((d) => d.dataset.id));
    const groups = breakdownGroups(result).map((group) => el('div', { class: 'group' }, [
      el('div', { class: 'group-head' }, [
        el('h3', { class: 'group-title', text: group.title }),
        el('span', { class: 'group-note', text: group.note }),
      ]),
      el('div', { class: 'group-items' }, group.categories.map((c) => renderCategory(c, result, openKeys))),
    ]));
    ui.breakdown.replaceChildren(...groups);
  }

  function renderIssues(data) {
    const { issues, notices } = data;
    const rowsWithIssues = new Set(issues.map((i) => i.row)).size;
    const children = [];

    if (issues.length === 0 && notices.length === 0) {
      children.push(el('p', { class: 'issues-summary', text: 'Sin problemas de datos en este archivo.' }));
      ui.issues.replaceChildren(...children);
      return;
    }

    children.push(el('p', {
      class: 'issues-summary',
      text: `${plural(rowsWithIssues, 'fila', 'filas')} con problemas. La app las lee sin romperse y las deja fuera `
        + 'de los cálculos que no pueden usarlas.',
    }));
    if (notices.length > 0) {
      children.push(el('ul', { class: 'notice-list' }, notices.map((n) => el('li', { text: n }))));
    }
    if (issues.length > 0) {
      const head = el('tr', {}, [
        el('th', { class: 'num', text: 'Fila' }), el('th', { text: 'Tarjeta' }), el('th', { text: 'Motivo' }),
      ]);
      const rows = issues.map((i) => el('tr', {}, [
        el('td', { class: 'num', text: i.row }),
        el('td', { class: 'key', text: i.key }),
        el('td', { text: i.reason }),
      ]));
      children.push(el('details', {}, [
        el('summary', { text: `Ver ${plural(issues.length, 'problema', 'problemas')}` }),
        el('div', { class: 'table-wrap' }, el('table', {}, [el('thead', {}, head), el('tbody', {}, rows)])),
      ]));
    }
    ui.issues.replaceChildren(...children);
  }

  // ---------------------------------------------------------------------------
  // Events
  // ---------------------------------------------------------------------------

  ui.chooseFile.addEventListener('click', () => ui.fileInput.click());
  ui.fileInput.addEventListener('change', () => {
    handleFiles(ui.fileInput.files);
    ui.fileInput.value = ''; // allow loading the same file again
  });

  ['dragenter', 'dragover'].forEach((type) => ui.dropzone.addEventListener(type, (event) => {
    event.preventDefault();
    ui.dropzone.classList.add('is-dragging');
  }));
  ['dragleave', 'drop'].forEach((type) => ui.dropzone.addEventListener(type, (event) => {
    event.preventDefault();
    ui.dropzone.classList.remove('is-dragging');
  }));
  ui.dropzone.addEventListener('drop', (event) => handleFiles(event.dataTransfer && event.dataTransfer.files));
  // Dropping a file outside the zone must not make the browser navigate away from the app.
  ['dragover', 'drop'].forEach((type) => window.addEventListener(type, (event) => event.preventDefault()));

  ui.referenceInput.addEventListener('change', onReferenceChange);
  ui.referenceReset.addEventListener('click', resetReference);

  // Keep TABULATION_BASELINE referenced so the gauge and texts follow metrics.js.
  ui.gaugeBaseline.style.left = `${TABULATION_BASELINE * 100}%`;
})();
