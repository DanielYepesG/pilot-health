// app.js - user interface. Reads the file in memory, calls parse.js and metrics.js, renders.
// Nothing is stored or sent anywhere. CSV content is always inserted as text, never as HTML.

(function () {
  'use strict';

  const {
    splitCsv, normalizeJiraRows, toDatetimeLocalValue, parseDatetimeLocalValue,
    tabulation24h, checkReferenceTime, TAB, TABULATION_BASELINE,
    sessionsByCityStatus, flowEvents, validationMedianHours,
    detectFileKind, parseSusRows, parseHoursRows, parseWhatsappRows,
    susByRole, hoursByRoleWeek, compareRoles, whatsappTrend, SUS_THRESHOLD, WHATSAPP_GOAL_MAX, buildAlerts,
    defaultReferenceTime, orderExports, compareSnapshots, chartDataTabulation, chartDataSus, wrapRoleLabel,
    fetchSampleFiles, resolveCityConfig, PARENT_TO_CITY,
  } = window;

  // The four kinds of file the app understands, in display order.
  const FILE_KINDS = [
    { kind: 'jira', label: 'Export de Jira' },
    { kind: 'sus', label: 'Encuesta SUS', parse: parseSusRows },
    { kind: 'whatsapp', label: 'Mensajes de WhatsApp', parse: parseWhatsappRows },
    { kind: 'hours', label: 'Horas de mantenimiento', parse: parseHoursRows },
  ];

  // ---------------------------------------------------------------------------
  // State (in memory only)
  // ---------------------------------------------------------------------------

  const state = {
    data: null,            // current Jira export (most recent): result of normalizeJiraRows
    previous: null,        // previous Jira export, compared with the current one
    exports: [],           // every loaded Jira export, oldest first (orderExports)
    latestUpdated: null,   // latest "Updated" of the current export: lower bound of the reference
    defaultReference: { time: null, source: 'none' }, // proposal: file date at 9:00 a. m.
    reference: null,       // reference time of the current export, used by every calculation
    files: { sus: null, whatsapp: null, hours: null }, // complementary files: {fileName, parsed}
    loadNotes: [],         // notes about the last load (e.g. several Jira exports at once)
    isSample: false,       // true while the fictional sample data is loaded
  };

  const $ = (id) => document.getElementById(id);
  const ui = {
    upload: document.querySelector('.upload'),
    dropzone: $('dropzone'),
    chooseFile: $('choose-file'),
    loadSample: $('load-sample'),
    sampleNotice: $('sample-notice'),
    fileInput: $('file-input'),
    fileSummary: $('file-summary'),
    loadError: $('load-error'),
    results: $('results'),
    alerts: $('alerts'),
    jiraResults: $('jira-results'),
    adoption: $('adoption'),
    roleWarning: $('role-warning'),
    sus: $('sus'),
    whatsapp: $('whatsapp'),
    hours: $('hours'),
    referenceInput: $('reference-input'),
    referenceReset: $('reference-reset'),
    referenceBadge: $('reference-badge'),
    referenceHelp: $('reference-help'),
    referenceWarning: $('reference-warning'),
    referenceNotice: $('reference-notice'),
    trendChart: $('trend-chart'),
    comparison: $('comparison'),
    comparisonNote: $('comparison-note'),
    comparisonWarning: $('comparison-warning'),
    comparisonTable: $('comparison-table'),
    comparisonOverlap: $('comparison-overlap'),
    heroRate: $('hero-rate'),
    heroStatus: $('hero-status'),
    heroDetail: $('hero-detail'),
    gaugeFill: $('gauge-fill'),
    gaugeBaseline: $('gauge-baseline'),
    gaugeLabel: $('gauge-label'),
    breakdown: $('breakdown'),
    flowWarning: $('flow-warning'),
    flowEvents: $('flow-events'),
    validation: $('validation'),
    cityStatus: $('city-status'),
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
  const fmtOne = (n) => (n === null || n === undefined ? '—' : oneDecimal.format(n));
  const fmtSigned = (n, format) => `${n < 0 ? '−' : n > 0 ? '+' : ''}${format(Math.abs(n))}`;
  const shortDateFormat = new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short' });
  const fmtWeek = (date) => `Semana del ${shortDateFormat.format(date)}`;
  const fmtWeekShort = (date) => shortDateFormat.format(date);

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
  // Local configuration: real Jira keys live in config.local.js, which git ignores.
  // ---------------------------------------------------------------------------

  // Only looked for on this computer; the published site never asks for it.
  const IS_LOCAL = window.location.protocol === 'file:'
    || ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);

  let cityConfig = resolveCityConfig(undefined);

  const cityConfigReady = new Promise((resolve) => {
    if (!IS_LOCAL) { resolve(); return; }
    const script = document.createElement('script');
    script.src = 'config.local.js';
    script.onload = () => {
      // The file exists: if it defined nothing (e.g. a syntax error), null reports the problem.
      const config = window.PILOT_HEALTH_CONFIG;
      cityConfig = resolveCityConfig(config === undefined ? null : config);
      resolve();
    };
    script.onerror = () => resolve(); // no local configuration: fictional keys
    document.head.append(script);
  });

  function cityConfigNote() {
    if (cityConfig.problem) {
      return `config.local.js no se pudo usar: ${cityConfig.problem} Las ciudades salen de las claves ficticias.`;
    }
    if (cityConfig.source === 'local') {
      return `Ciudades: config.local.js (${plural(Object.keys(cityConfig.parentToCity).length, 'clave', 'claves')}).`;
    }
    return 'Ciudades: claves ficticias del repositorio. Para datos reales, crea config.local.js a partir de config.example.js.';
  }

  // ---------------------------------------------------------------------------
  // Loading
  // ---------------------------------------------------------------------------

  function readFileText(file) {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve({ name: file.name, text: String(reader.result) });
      reader.onerror = () => resolve({ name: file.name, error: `No se pudo leer "${file.name}".` });
      reader.readAsText(file, 'utf-8');
    });
  }

  function handleFiles(fileList) {
    const files = Array.from(fileList || []);
    if (files.length === 0) return;
    Promise.all(files.map(readFileText))
      .then((entries) => cityConfigReady.then(() => loadTexts(entries)));
  }

  /** Loads the fictional files served next to the app. Only offered while nothing is loaded. */
  function loadSampleData() {
    ui.loadSample.disabled = true;
    ui.sampleNotice.hidden = true;
    fetchSampleFiles(window.fetch && window.fetch.bind(window)).then((entries) => {
      if (!hasAnyFile()) loadTexts(entries, true); // the user may have loaded files meanwhile
    }, () => {
      ui.sampleNotice.textContent = window.location.protocol === 'file:'
        ? 'Tu navegador no permite cargar los datos de ejemplo cuando la app se abre desde un archivo local. '
          + 'Arrastra aquí los CSV de la carpeta datos_ficticios: el resultado es el mismo.'
        : 'No se pudieron descargar los datos de ejemplo. Revisa la conexión e inténtalo de nuevo; '
          + 'también puedes subir tus archivos.';
      ui.sampleNotice.hidden = hasAnyFile();
    }).finally(() => { ui.loadSample.disabled = false; });
  }

  /** Empties the app, so sample data never mixes with the user's own files. */
  function clearFiles() {
    state.data = null;
    state.previous = null;
    state.exports = [];
    state.files = { sus: null, whatsapp: null, hours: null };
  }

  /**
   * Reads every file, recognizes its kind by its headers and keeps it in memory.
   * A new file replaces the previous one of the same kind; the others stay loaded.
   * The first usable file of the user replaces the sample data completely.
   * @param {{name: string, text?: string, error?: string}[]} entries
   * @param {boolean} [isSample]
   */
  function loadTexts(entries, isSample = false) {
    const errors = [];
    const jiraExports = [];
    const otherFiles = {};

    entries.forEach(({ name, text, error }) => {
      if (error) { errors.push(error); return; }
      try {
        const rows = splitCsv(text).filter((row) => row.some((cell) => String(cell).trim() !== ''));
        if (rows.length === 0) { errors.push(`"${name}": el archivo está vacío.`); return; }

        const kind = detectFileKind(rows[0]);
        if (!kind) {
          errors.push(`"${name}": no se reconoce el archivo. Se esperan el export de Jira, la encuesta SUS `
            + '(dia, persona, rol, q1 a q10), las horas (semana_inicio, rol, horas) '
            + 'o los mensajes de WhatsApp (semana_inicio, mensajes_seguimiento).');
          return;
        }
        if (kind === 'jira') {
          const data = normalizeJiraRows(rows, name, isSample ? PARENT_TO_CITY : cityConfig.parentToCity);
          if (data.errors.length > 0) errors.push(`"${name}": ${data.errors.join(' ')}`);
          else jiraExports.push(data);
          return;
        }
        const parsed = FILE_KINDS.find((k) => k.kind === kind).parse(rows);
        if (parsed.errors.length > 0) errors.push(`"${name}": ${parsed.errors.join(' ')}`);
        else if (parsed.records.length === 0) errors.push(`"${name}": no tiene filas que se puedan usar.`);
        else otherFiles[kind] = { fileName: name, parsed };
      } catch (err) {
        errors.push(`No se pudo procesar "${name}": ${err.message}`);
      }
    });

    state.loadNotes = [];
    const replacesSample = state.isSample && !isSample;
    if (jiraExports.length > 0 || Object.keys(otherFiles).length > 0) {
      if (replacesSample) clearFiles();
      state.isSample = isSample;
    }
    if (state.isSample) state.loadNotes.push('Datos de ejemplo: todo es ficticio. Al subir tus archivos, se quitan.');
    else if (replacesSample) state.loadNotes.push('Se quitaron los datos de ejemplo: solo ves tus archivos.');
    Object.assign(state.files, otherFiles);
    if (jiraExports.length > 0) {
      if (IS_LOCAL && !isSample) state.loadNotes.push(cityConfigNote());
      // Exports accumulate: the most recent is the current one, the one before it is compared.
      state.exports = orderExports(state.exports.concat(jiraExports));
      state.previous = state.exports.length > 1 ? state.exports[state.exports.length - 2] : null;
      setJiraExport(state.exports[state.exports.length - 1]);
      if (state.exports.length > 2) {
        state.loadNotes.push(`Hay ${state.exports.length} exports de Jira cargados: se comparan los dos más recientes. `
          + 'Para empezar de cero, recarga la página.');
      }
    }

    showLoadErrors(errors);
    render();
  }

  function setJiraExport(data) {
    state.data = data;
    state.latestUpdated = data.referenceTime;
    state.defaultReference = defaultReferenceTime(data.exportDate, data.referenceTime);
    state.reference = state.defaultReference.time;
    ui.referenceInput.value = toDatetimeLocalValue(state.reference);
    ui.referenceInput.min = toDatetimeLocalValue(state.latestUpdated);
    hideReferenceWarning();
  }

  function showLoadErrors(errors) {
    if (errors.length === 0) {
      ui.loadError.hidden = true;
      return;
    }
    ui.loadError.replaceChildren(errors.length === 1 ? errors[0]
      : el('ul', { class: 'error-list' }, errors.map((e) => el('li', { text: e }))));
    ui.loadError.hidden = false;
  }

  function hasAnyFile() {
    return Boolean(state.data) || Object.values(state.files).some(Boolean);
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
    state.reference = state.defaultReference.time;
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
    const loaded = hasAnyFile();
    ui.results.hidden = !loaded;
    ui.upload.classList.toggle('is-loaded', loaded);
    ui.chooseFile.textContent = state.isSample ? 'Subir mis archivos' : loaded ? 'Agregar o cambiar archivos' : 'Elegir archivos CSV';
    ui.loadSample.hidden = loaded;
    if (loaded) ui.sampleNotice.hidden = true;
    renderFileSummary();
    if (!loaded) return;

    const { data } = state;
    const tabulation = data ? tabulation24h(data.sessions, state.reference) : null;
    const adoption = adoptionMetrics();
    renderAlerts(buildAlerts({ tabulation, sus: adoption.sus, whatsapp: adoption.whatsapp }));

    ui.jiraResults.hidden = !data;
    if (data) {
      renderReference();
      renderHero(tabulation);
      renderTrendChart();
      renderComparison();
      renderBreakdown(tabulation);
      renderFlow(data);
      renderIssues(data);
    }
    renderAdoption(adoption);
  }

  // --- Charts (Chart.js): they only draw what metrics.js returns ----------------

  // Validated for color vision deficiency (dataviz validator): orange vs blue, CVD ΔE 26.6.
  // Orange is below 3:1 on white, so the SUS chart also uses texture and the table stays next to it.
  const CHART_COLORS = {
    latest: '#257de0',     // day 14 / tabulation line
    previous: '#f47230',   // day 7, drawn with stripes
    previousTint: '#fde6da',
    reference: '#5f6b7a',  // dashed reference lines
    text: '#1c2430',
    muted: '#5f6b7a',
    grid: '#e3e7ec',
  };
  const charts = {};

  // Room on the right of the plot for the reference-line label, so it never covers data.
  const REFERENCE_LABEL_WIDTH = 76;

  // Dashed horizontal line (baseline 84 %, threshold 70), labelled in the right margin. Drawing only.
  const referenceLinePlugin = {
    id: 'referenceLine',
    afterDatasetsDraw(chart, args, opts) {
      if (!opts || typeof opts.value !== 'number') return;
      const { ctx, chartArea } = chart;
      const y = chart.scales.y.getPixelForValue(opts.value);
      ctx.save();
      ctx.strokeStyle = CHART_COLORS.reference;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(chartArea.left, y);
      ctx.lineTo(chartArea.right, y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = CHART_COLORS.muted;
      ctx.font = '600 12px system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      const lines = [].concat(opts.label);
      const lineHeight = 14;
      lines.forEach((line, i) => {
        ctx.fillText(line, chartArea.right + 8, y + (i - (lines.length - 1) / 2) * lineHeight);
      });
      ctx.restore();
    },
  };

  // Value next to each point of the first dataset: above it, or below when opts.below(value)
  // says so (points under the reference line, so the label does not sit on the line). Drawing only.
  const valueLabelsPlugin = {
    id: 'valueLabels',
    afterDatasetsDraw(chart, args, opts) {
      if (!opts || typeof opts.format !== 'function') return;
      const { ctx } = chart;
      const meta = chart.getDatasetMeta(0);
      ctx.save();
      ctx.fillStyle = CHART_COLORS.text;
      ctx.font = '600 13px system-ui, sans-serif';
      ctx.textAlign = 'center';
      meta.data.forEach((point, i) => {
        const value = chart.data.datasets[0].data[i];
        if (value === null || value === undefined) return;
        const below = typeof opts.below === 'function' && opts.below(value);
        ctx.textBaseline = below ? 'top' : 'bottom';
        ctx.fillText(opts.format(value), point.x, below ? point.y + 10 : point.y - 10);
      });
      ctx.restore();
    },
  };

  function stripes(color, tint) {
    const tile = document.createElement('canvas');
    tile.width = 8;
    tile.height = 8;
    const g = tile.getContext('2d');
    g.fillStyle = tint;
    g.fillRect(0, 0, 8, 8);
    g.strokeStyle = color;
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(-2, 2); g.lineTo(2, -2);
    g.moveTo(0, 8); g.lineTo(8, 0);
    g.moveTo(6, 10); g.lineTo(10, 6);
    g.stroke();
    return g.createPattern(tile, 'repeat');
  }

  /**
   * Prepares a canvas for a chart, or shows a discreet notice when Chart.js did not load.
   * @returns {HTMLCanvasElement|null}
   */
  function chartCanvas(container, key, ariaLabel, fallbackText) {
    if (charts[key]) {
      charts[key].destroy();
      delete charts[key];
    }
    if (typeof window.Chart !== 'function') {
      container.replaceChildren(el('p', {
        class: 'chart-fallback',
        text: `Gráfico no disponible: no se pudo cargar la librería de gráficos (¿sin internet?). ${fallbackText}`,
      }));
      return null;
    }
    const canvas = el('canvas', { role: 'img', 'aria-label': ariaLabel });
    container.replaceChildren(el('div', { class: 'chart-canvas' }, canvas));
    return canvas;
  }

  const baseScales = (yMin, yMax, tickFormat) => ({
    y: {
      min: yMin, max: yMax,
      ticks: { stepSize: 20, color: CHART_COLORS.muted, callback: tickFormat },
      grid: { color: CHART_COLORS.grid },
      border: { display: false },
    },
    x: { ticks: { color: CHART_COLORS.muted }, grid: { display: false } },
  });

  function trendSnapshots() {
    return state.exports.map((e) => ({
      fileName: e.fileName,
      exportDate: e.exportDate,
      sessions: e.sessions,
      reference: e === state.data ? state.reference : defaultReferenceTime(e.exportDate, e.referenceTime).time,
    }));
  }

  function renderTrendChart() {
    const chartData = chartDataTabulation(trendSnapshots());
    const labels = chartData.points.map(exportLabel);
    const valueText = (p) => (p.value === null ? 'sin datos' : fmtPercent(p.value / 100));
    const summary = chartData.points.map((p, i) => `${labels[i]} ${valueText(p)}`).join(' · ');
    const canvas = chartCanvas(ui.trendChart, 'trend', `Tabulación en 24 h por export: ${summary}`,
      `Valores por export: ${summary}.`);
    if (!canvas) return;

    charts.trend = new window.Chart(canvas, {
      type: 'line',
      data: {
        labels,
        datasets: [{
          label: 'Tabulación en 24 h',
          data: chartData.points.map((p) => p.value),
          borderColor: CHART_COLORS.latest,
          backgroundColor: CHART_COLORS.latest,
          borderWidth: 2,
          pointRadius: 5,
          pointHoverRadius: 7,
          pointBorderColor: '#ffffff',
          pointBorderWidth: 2,
          spanGaps: false,
        }],
      },
      options: {
        animation: false,
        maintainAspectRatio: false,
        layout: { padding: { top: 24, right: REFERENCE_LABEL_WIDTH } },
        interaction: { mode: 'index', intersect: false },
        scales: Object.assign(baseScales(chartData.yMin, chartData.yMax, (v) => `${v} %`), {
          x: { offset: true, ticks: { color: CHART_COLORS.muted }, grid: { display: false } },
        }),
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (item) => {
                const p = chartData.points[item.dataIndex];
                return `${valueText(p)} (${p.compliant} de ${p.denominator}) · referencia ${fmtDateTime(p.reference)}`;
              },
            },
          },
          referenceLine: { value: chartData.baseline, label: ['Línea base', `${Math.round(chartData.baseline)} %`] },
          valueLabels: { format: (v) => fmtPercent(v / 100), below: (v) => v < chartData.baseline },
        },
      },
      plugins: [referenceLinePlugin, valueLabelsPlugin],
    });
  }


  function renderSusChart(container, sus) {
    const chartData = chartDataSus(sus);
    const canvas = chartCanvas(container, 'sus', `SUS por rol: ${chartData.series.map((s) => s.label).join(' y ')}`,
      'Los puntajes por rol están en la tabla de arriba.');
    if (!canvas) return;

    const latestIndex = chartData.series.length - 1;
    charts.sus = new window.Chart(canvas, {
      type: 'bar',
      data: {
        labels: chartData.labels.map((label) => wrapRoleLabel(label)),
        datasets: chartData.series.map((s, i) => {
          const isLatest = i === latestIndex;
          return {
            label: s.label,
            data: s.values,
            backgroundColor: isLatest ? CHART_COLORS.latest : stripes(CHART_COLORS.previous, CHART_COLORS.previousTint),
            borderColor: isLatest ? CHART_COLORS.latest : CHART_COLORS.previous,
            borderWidth: isLatest ? 0 : 1.5,
            borderRadius: 4,
            barPercentage: 0.9,
            categoryPercentage: 0.7,
          };
        }),
      },
      options: {
        animation: false,
        maintainAspectRatio: false,
        layout: { padding: { right: REFERENCE_LABEL_WIDTH } },
        scales: Object.assign(baseScales(chartData.yMin, chartData.yMax), {
          x: { ticks: { color: CHART_COLORS.muted, maxRotation: 0, minRotation: 0, autoSkip: false }, grid: { display: false } },
        }),
        plugins: {
          legend: {
            display: chartData.series.length > 1,
            position: 'top',
            align: 'start',
            labels: { color: CHART_COLORS.text, boxWidth: 18, boxHeight: 12 },
          },
          tooltip: {
            callbacks: {
              title: (items) => chartData.labels[items[0].dataIndex],
              label: (item) => `${item.dataset.label}: ${item.raw === null ? 'sin respuestas' : fmtOne(item.raw)}`,
            },
          },
          referenceLine: { value: chartData.threshold, label: ['Umbral', String(chartData.threshold)] },
        },
      },
      plugins: [referenceLinePlugin],
    });
  }

  // --- Comparison between exports (HU5) --------------------------------------

  const COMPARISON_LABELS = {
    tabulation: 'Tabulación en 24 h',
    late: 'Tabuladas tarde',
    overdue: 'Vencidas sin tabular',
    pending: 'Pendientes en plazo',
    exceptions: 'Excepciones de conectividad',
    returned: 'Devoluciones',
    rescheduled: 'Reprogramaciones',
    cancelled: 'Cancelaciones',
    sessions: 'Sesiones registradas',
    unscheduled: 'No programadas',
    validation: 'Tiempo de validación (mediana)',
  };

  const exportLabel = (data) => (data.exportDate ? shortDateFormat.format(data.exportDate) : data.fileName);

  function comparisonValue(row, side) {
    const value = row[side];
    const detail = row[`${side}Detail`];
    if (value === null) return '—';
    if (row.id === 'tabulation') return `${fmtPercent(value)} (${detail.compliant}/${detail.denominator})`;
    if (row.id === 'validation') return `${fmtHours(value)} (n = ${detail.count})`;
    return value;
  }

  function comparisonDelta(row) {
    if (row.delta === null) return '—';
    if (row.id === 'tabulation') return fmtPoints(row.delta * 100);
    if (row.id === 'validation') return `${fmtSigned(row.delta, oneDecimal.format)} h`;
    return fmtSigned(row.delta, String);
  }

  function periodText(p) {
    const share = `${p.compliant} de ${p.total} en 24 h`;
    if (p.rate !== null) return `${share} (${fmtPercent(p.rate)}) · n = ${p.total}`;
    return `${share} · n = ${p.total} · sin porcentaje: se necesitan al menos ${p.minForRate}`;
  }

  function renderComparison() {
    const { previous, data } = state;
    ui.comparison.hidden = !previous;
    if (!previous) return;

    const prevReference = defaultReferenceTime(previous.exportDate, previous.referenceTime);
    const result = compareSnapshots(
      { sessions: previous.sessions, reference: prevReference.time },
      { sessions: data.sessions, reference: state.reference },
    );
    const prevName = exportLabel(previous);
    const currName = exportLabel(data);

    ui.comparisonNote.textContent = 'Acumulados desde el inicio del piloto. Referencias: '
      + `${fmtDateTime(prevReference.time)} (anterior) y ${fmtDateTime(state.reference)} (actual, editable arriba).`;
    ui.comparisonWarning.textContent = prevReference.source === 'latest_update'
      ? `El export anterior (${previous.fileName}) no trae la fecha en el nombre: su referencia es el último Updated.` : '';
    ui.comparisonWarning.hidden = prevReference.source !== 'latest_update';

    const table = simpleTable(
      [{ text: 'Métrica' }, { text: `${prevName} (anterior)`, num: true }, { text: `${currName} (actual)`, num: true },
        { text: 'Variación', num: true }],
      result.rows.map((row) => [COMPARISON_LABELS[row.id], comparisonValue(row, 'previous'),
        comparisonValue(row, 'current'), comparisonDelta(row)]),
    );
    // Secondary row: sessions realized between the two references. Context only: no alert, no color.
    table.querySelector('tbody').append(el('tr', { class: 'period-row' }, [
      el('td', { text: `Sesiones del periodo (${prevName} → ${currName})` }),
      el('td', { class: 'num', colspan: 3, text: periodText(result.period) }),
    ]));
    ui.comparisonTable.replaceChildren(table);

    const overlap = flowEvents(data.sessions).returned.items.filter((it) => it.isException).map((it) => it.key);
    ui.comparisonOverlap.textContent = overlap.length > 0
      ? `Las categorías pueden solaparse (p. ej., ${overlap[0]} es devolución y excepción).`
      : 'Las categorías pueden solaparse: una sesión puede contar en más de una fila.';
  }

  // --- Alerts (HU5) ---------------------------------------------------------

  const METRIC_NAMES = { tabulation: 'Tabulación en 24 h', sus: 'Usabilidad (SUS)', whatsapp: 'Mensajes de WhatsApp' };
  const ALERT_TARGETS = { tabulation: 'hero-title', sus: 'sus', whatsapp: 'whatsapp' };

  function alertText(alert) {
    if (alert.metric === 'tabulation') {
      return `${fmtPercent(alert.value)} (${alert.compliant} de ${alert.denominator}), `
        + `por debajo de la línea base del ${Math.round(alert.threshold * 100)} %.`;
    }
    if (alert.metric === 'sus') {
      const who = alert.smallSample ? ' (n = 1)' : ` (promedio, n = ${alert.count})`;
      return `${alert.role}: ${fmtOne(alert.value)}${who} el día ${alert.day}, por debajo de ${alert.threshold}.`;
    }
    return `${plural(alert.value, 'mensaje', 'mensajes')} en la ${fmtWeek(alert.weekStart).toLowerCase()}, `
      + `por encima de la meta (máximo ${alert.threshold}).`;
  }

  function notEvaluatedText(metric) {
    if (metric === 'tabulation') {
      return state.data ? 'tabulación (sin sesiones medibles en el export)' : 'tabulación (falta el export de Jira)';
    }
    if (metric === 'sus') return 'SUS (falta la encuesta)';
    return 'mensajes de WhatsApp (falta el conteo)';
  }

  function renderAlerts({ alerts, notEvaluated }) {
    const children = [];
    if (alerts.length > 0) {
      children.push(el('h2', { class: 'alerts-title', text: plural(alerts.length, 'alerta', 'alertas') }));
      children.push(el('ul', { class: 'alert-list' }, alerts.map((a) => el('li', {}, [
        el('span', { class: 'alert-metric', text: METRIC_NAMES[a.metric] }),
        el('span', { class: 'alert-text', text: alertText(a) }),
        el('a', { class: 'alert-link', href: `#${ALERT_TARGETS[a.metric]}`, text: 'Ver' }),
      ]))));
    } else {
      children.push(el('h2', { class: 'alerts-title', text: 'Sin alertas' }));
      children.push(el('p', { class: 'alerts-ok', text: 'Ninguna métrica revisada cruza su umbral: '
        + `tabulación bajo ${Math.round(TABULATION_BASELINE * 100)} %, SUS bajo ${SUS_THRESHOLD} `
        + `o más de ${WHATSAPP_GOAL_MAX} mensajes por semana.` }));
    }
    if (notEvaluated.length > 0) {
      children.push(el('p', { class: 'alerts-missing', text: `Sin revisar: ${notEvaluated.map(notEvaluatedText).join('; ')}.` }));
    }
    ui.alerts.className = `card alerts ${alerts.length > 0 ? 'has-alerts' : 'no-alerts'}`;
    ui.alerts.replaceChildren(...children);
  }

  function jiraDetail(data) {
    return [
      data.exportDate ? `Export del ${fmtDate(data.exportDate)}` : 'Sin fecha en el nombre',
      plural(data.sessions.length, 'sesión', 'sesiones'),
      plural(data.reports.length, 'informe', 'informes'),
    ].join(' · ');
  }

  function fileDetail(kind) {
    if (kind === 'jira') return jiraDetail(state.data);
    const { records, issues } = state.files[kind].parsed;
    const parts = [];
    if (kind === 'sus') {
      const days = Array.from(new Set(records.map((r) => r.day))).sort((a, b) => a - b);
      parts.push(plural(records.length, 'respuesta', 'respuestas'), `día${days.length > 1 ? 's' : ''} ${days.join(' y ')}`);
    } else if (kind === 'whatsapp') {
      parts.push(plural(records.length, 'semana', 'semanas'));
    } else {
      parts.push(plural(records.length, 'fila', 'filas'), plural(new Set(records.map((r) => r.weekKey)).size, 'semana', 'semanas'));
    }
    if (issues.length > 0) parts.push(plural(issues.length, 'fila sin usar', 'filas sin usar'));
    return parts.join(' · ');
  }

  function renderFileSummary() {
    if (!hasAnyFile()) {
      ui.fileSummary.hidden = true;
      return;
    }
    const fileItem = (label, file, detail) => el('li', { class: file ? 'is-loaded' : 'is-missing' }, [
      el('span', { class: 'file-kind', text: label }),
      file
        ? el('span', {}, [el('span', { class: 'file-name', text: file.fileName }), el('span', { text: detail })])
        : el('span', { class: 'file-missing', text: 'Sin cargar' }),
    ]);
    const items = [];
    FILE_KINDS.forEach(({ kind, label }) => {
      const file = kind === 'jira' ? state.data : state.files[kind];
      const jiraLabel = state.previous ? 'Export de Jira (actual)' : label;
      items.push(fileItem(kind === 'jira' ? jiraLabel : label, file, file ? fileDetail(kind) : null));
      if (kind === 'jira' && state.previous) {
        items.push(fileItem('Export anterior', state.previous, jiraDetail(state.previous)));
      }
    });
    state.loadNotes.forEach((note) => items.push(el('li', { class: 'file-note', text: note })));
    ui.fileSummary.replaceChildren(...items);
    ui.fileSummary.hidden = false;
  }

  function renderReference() {
    const proposal = state.defaultReference;
    const edited = proposal.time && state.reference && state.reference.getTime() !== proposal.time.getTime();
    ui.referenceBadge.hidden = !edited;
    ui.referenceReset.disabled = !edited;

    const floor = state.latestUpdated
      ? ` No puede ser anterior al último Updated del archivo (${fmtDateTime(state.latestUpdated)}).` : '';
    const proposalText = {
      file_date: `Propuesta: fecha del archivo a las 9:00 a. m., la hora de los seguimientos (${fmtDateTime(proposal.time)}).`,
      updated_after_follow_up: `Propuesta: último Updated del archivo (${fmtDateTime(proposal.time)}).`,
      latest_update: `Propuesta: último Updated del archivo (${fmtDateTime(proposal.time)}).`,
      none: 'El archivo no trae fechas: escribe la hora en que exportaste.',
    }[proposal.source];
    ui.referenceHelp.textContent = `${proposalText} Si exportaste a otra hora, corrígela.${floor} `
      + 'Define qué sesiones sin tabular están vencidas.';

    const notice = {
      latest_update: 'El nombre del archivo no trae la fecha del export (AAAA-MM-DD): '
        + 'se propone el último Updated en lugar de las 9:00 a. m. Revísala.',
      updated_after_follow_up: 'El archivo tiene actualizaciones después de las 9:00 a. m. de su fecha: '
        + 'se propone el último Updated, porque no se pudo exportar antes.',
    }[proposal.source];
    ui.referenceNotice.textContent = notice || '';
    ui.referenceNotice.hidden = !notice;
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

  // --- Flow (HU3) -----------------------------------------------------------

  /**
   * columns: [{text, num?, key?}]; rows: arrays of cells. A cell is a value, a DOM node or {text, class}.
   * options.rowClass(rowIndex) and options.mutedZero are optional.
   */
  function simpleTable(columns, rows, options = {}) {
    const head = el('tr', {}, columns.map((c) => el('th', {
      class: [c.num ? 'num' : '', c.class || ''].filter(Boolean).join(' ') || null, text: c.text,
    })));
    const body = rows.map((cells, i) => el('tr', { class: options.rowClass ? options.rowClass(i) : null },
      cells.map((raw, j) => {
        const isNode = raw instanceof Node;
        const cell = !isNode && raw !== null && typeof raw === 'object' ? raw : { text: raw };
        return el('td', {
          class: [columns[j].num ? 'num' : '', columns[j].key ? 'key' : '',
            cell.text === 0 && options.mutedZero ? 'zero' : '', cell.class || '']
            .filter(Boolean).join(' ') || null,
          text: isNode ? null : cell.text,
        }, isNode ? raw : null);
      })));
    return el('div', { class: 'table-wrap' }, el('table', {}, [el('thead', {}, head), el('tbody', {}, body)]));
  }

  function citiesText(byCity) {
    const entries = Object.keys(byCity).sort((a, b) => a.localeCompare(b, 'es')).map((c) => `${c} ${byCity[c]}`);
    return entries.length > 0 ? entries.join(' · ') : 'Ninguna';
  }

  function flowTile(title, event, note) {
    const children = [
      el('div', { class: 'tile-head' }, [
        el('span', { class: 'tile-count', text: event.total }),
        el('span', { class: 'tile-label', text: title }),
      ]),
      el('p', { class: 'tile-cities', text: citiesText(event.byCity) }),
    ];
    if (note) children.push(el('p', { class: 'tile-note', text: note }));
    if (event.reasons.length > 0) {
      children.push(el('ul', { class: 'reason-list', 'aria-label': `Motivos de ${title.toLowerCase()}` },
        event.reasons.map((r) => el('li', {}, [
          el('span', { text: r.reason }), el('span', { class: 'reason-count', text: r.count }),
        ]))));
      children.push(el('details', {}, [
        el('summary', { text: 'Ver tarjetas' }),
        simpleTable(
          [{ text: 'Tarjeta', key: true }, { text: 'Ciudad' }, { text: 'Estado' }, { text: 'Motivo' }],
          event.items.map((it) => [it.key, it.city, it.status, it.reason || '—']),
        ),
      ]));
    }
    return el('div', { class: 'tile' }, children);
  }

  function renderFlow(data) {
    const events = flowEvents(data.sessions);
    const validation = validationMedianHours(data.sessions);
    const byCityStatus = sessionsByCityStatus(data.sessions);

    // Reasons outside the catalog.
    if (events.unclassified.length > 0) {
      ui.flowWarning.textContent = `${plural(events.unclassified.length, 'tarjeta tiene', 'tarjetas tienen')} un motivo `
        + `fuera del catálogo (sin clasificar): ${events.unclassified.map((i) => `${i.key} "${i.reason}"`).join(', ')}.`;
      ui.flowWarning.hidden = false;
    } else {
      ui.flowWarning.hidden = true;
    }

    const returnedExceptions = events.returned.items.filter((it) => it.isException).map((it) => it.key);
    ui.flowEvents.replaceChildren(
      flowTile('Devoluciones', events.returned,
        returnedExceptions.length > 0
          ? `${returnedExceptions.join(', ')} también ${returnedExceptions.length === 1 ? 'tiene' : 'tienen'} `
            + 'excepción de conectividad: en la tabulación cuenta como excepción, no como devuelta.'
          : null),
      flowTile('Reprogramaciones', events.rescheduled, 'Incluye las que luego se realizaron.'),
      flowTile('Cancelaciones', events.cancelled, byCityStatus.duplicates > 0
        ? `Sin contar ${plural(byCityStatus.duplicates, 'tarjeta duplicada', 'tarjetas duplicadas')}.` : null),
    );

    renderValidation(validation);
    renderCityStatus(byCityStatus);
  }

  function renderValidation(v) {
    const children = [
      el('span', { class: 'validation-value', text: v.median === null ? '—' : fmtHours(v.median) }),
      el('div', {}, [
        el('span', { class: 'validation-label', text: 'Tiempo de validación (mediana)' }),
        el('p', {
          class: 'validation-detail',
          text: v.median === null
            ? 'Todavía no hay sesiones validadas que se puedan medir.'
            : `Hora validación − Hora tabulación · ${plural(v.count, 'sesión validada', 'sesiones validadas')}`,
        }),
      ]),
    ];

    const extra = [];
    if (v.count > 0) {
      extra.push(el('details', {}, [
        el('summary', { text: `Ver ${plural(v.count, 'sesión', 'sesiones')} del cálculo` }),
        simpleTable(
          [{ text: 'Tarjeta', key: true }, { text: 'Sede' }, { text: 'Ciudad' }, { text: 'Horas', num: true }],
          v.items.map((it) => [it.key, it.site || '—', it.city, fmtHours(it.hours)]),
        ),
      ]));
    }
    if (v.returned.count > 0) {
      extra.push(el('details', {}, [
        el('summary', {
          text: `${plural(v.returned.count, 'devuelta', 'devueltas')} fuera del cálculo: `
            + 'su Hora tabulación es la re-tabulación y acortaría el tiempo',
        }),
        simpleTable(
          [{ text: 'Tarjeta', key: true }, { text: 'Ciudad' }, { text: 'Motivo' }, { text: 'Horas', num: true }],
          v.returned.items.map((it) => [it.key, it.city, it.reason || it.status, fmtHours(it.hours)]),
        ),
      ]));
    }
    if (v.invalid.length > 0) {
      extra.push(el('div', {
        class: 'alert alert-warning',
        text: `Fuera del cálculo por validación anterior a la tabulación: ${v.invalid.map((i) => i.key).join(', ')}.`,
      }));
    }
    if (extra.length > 0) children.push(el('div', { class: 'validation-extra' }, extra));
    ui.validation.replaceChildren(...children);
  }

  function renderCityStatus(r) {
    // Hide statuses with no cards, to keep the table short.
    const statuses = r.statuses.filter((st) => (r.byStatus[st] || 0) > 0);
    const columns = [{ text: 'Ciudad' }].concat(statuses.map((st) => ({ text: st, num: true })), [{ text: 'Total', num: true }]);
    const rows = r.cities.map((city) => [city].concat(statuses.map((st) => r.table[city][st]), [r.byCity[city]]));
    rows.push(['Total'].concat(statuses.map((st) => r.byStatus[st] || 0), [r.total]));

    const notes = [`${plural(r.total, 'sesión', 'sesiones')}, sin contar duplicadas.`];
    if (r.unscheduled.total > 0) {
      notes.push(`Incluye ${plural(r.unscheduled.total, 'no programada', 'no programadas')} `
        + `(creadas después de realizarse): ${citiesText(r.unscheduled.byCity)}.`);
    }

    const noteChildren = [notes.join(' ')];
    if (r.unscheduled.total > 0) {
      noteChildren.push(el('details', {}, [
        el('summary', { text: 'Ver no programadas' }),
        simpleTable(
          [{ text: 'Tarjeta', key: true }, { text: 'Sede' }, { text: 'Ciudad' }, { text: 'Estado' }],
          r.unscheduled.items.map((it) => [it.key, it.site || '—', it.city, it.status]),
        ),
      ]));
    }

    ui.cityStatus.replaceChildren(
      el('h3', { text: 'Sesiones por ciudad y estado' }),
      simpleTable(columns, rows, { mutedZero: true, rowClass: (i) => (i === rows.length - 1 ? 'total-row' : null) }),
      el('div', { class: 'city-status-note' }, noteChildren),
    );
  }

  // --- Adoption by role (HU4) ----------------------------------------------


  /** Rows of a complementary file that could not be used, folded under a summary. */
  function fileIssues(parsed) {
    if (parsed.issues.length === 0) return null;
    return el('details', { class: 'file-issues' }, [
      el('summary', { text: `${plural(parsed.issues.length, 'fila no se usó', 'filas no se usaron')}: ver motivo` }),
      simpleTable([{ text: 'Fila', num: true }, { text: 'Motivo' }], parsed.issues.map((i) => [i.row, i.reason])),
    ]);
  }

  function blockHead(title, note) {
    return [el('h3', { text: title }), el('p', { class: 'block-note', text: note })];
  }

  function renderSus(file, sus) {
    const { days, latestDay, roles, byRole, overall } = sus;
    const previousDay = days.length > 1 ? days[days.length - 2] : null;
    const scoreCell = (entry) => ({
      text: entry && entry.count > 0 ? fmtOne(entry.average) : '—',
      class: entry && entry.below ? 'is-below' : null,
    });
    const changeCell = (entry, prev) => (entry && prev && entry.count > 0 && prev.count > 0
      ? fmtSigned(entry.average - prev.average, fmtOne) : '—');

    const columns = [{ text: 'Rol' }, { text: 'n', num: true, class: 'as-is' }]
      .concat(days.map((d) => ({ text: `Día ${d}`, num: true })))
      .concat(previousDay !== null ? [{ text: 'Cambio', num: true }] : []);
    const row = (label, people, entries) => [label, people]
      .concat(days.map((d) => scoreCell(entries[d])))
      .concat(previousDay !== null ? [changeCell(entries[latestDay], entries[previousDay])] : []);
    const rows = roles.map((role) => row(role, byRole[role][latestDay].count, byRole[role]));
    const overallEntries = {};
    days.forEach((d) => { overallEntries[d] = Object.assign({ below: false }, overall[d]); });
    rows.push(row('Promedio general (contexto, sin alerta)', overall[latestDay].count, overallEntries));

    const byPerson = {};
    sus.people.forEach((p) => {
      const id = `${p.person}|${p.role}`;
      byPerson[id] = byPerson[id] || { person: p.person, role: p.role, scores: {} };
      byPerson[id].scores[p.day] = p.score;
    });
    const personRows = Object.values(byPerson).map((p) => [p.person, p.role].concat(days.map((d) => {
      const score = p.scores[d];
      return score === undefined ? '—' : { text: fmtOne(score), class: score < SUS_THRESHOLD ? 'is-below' : null };
    })));

    const susChartBox = el('div', { class: 'chart-box' });
    ui.sus.replaceChildren(...[
      ...blockHead('Usabilidad (SUS)', `Puntaje de 0 a 100 por persona y promedio por rol; n = personas que respondieron el día ${latestDay}. `
        + `En rojo, por debajo de ${SUS_THRESHOLD}. La alerta va por rol y usa el día ${latestDay}, el más reciente.`),
      simpleTable(columns, rows, { rowClass: (i) => (i === rows.length - 1 ? 'total-row' : null) }),
      el('h4', { class: 'chart-title', text: days.length > 1
        ? `SUS por rol: día ${days[days.length - 2]} frente a día ${latestDay}` : `SUS por rol: día ${latestDay}` }),
      susChartBox,
      el('details', {}, [
        el('summary', { text: `Ver puntaje por persona (${plural(Object.keys(byPerson).length, 'persona', 'personas')})` }),
        simpleTable([{ text: 'Persona' }, { text: 'Rol' }].concat(days.map((d) => ({ text: `Día ${d}`, num: true }))), personRows),
      ]),
      fileIssues(file.parsed),
    ].filter(Boolean));
    ui.sus.hidden = false;
    renderSusChart(susChartBox, sus);
  }

  const WHATSAPP_STATUS = {
    baseline: { text: 'Línea base', tone: 'is-empty' },
    above_goal: { text: 'Sobre la meta', tone: 'is-below' },
    in_goal: { text: 'En la meta', tone: 'is-ok' },
    below_goal: { text: 'Bajo la meta', tone: 'is-ok' },
  };

  function renderWhatsapp(file, trend) {
    const rows = trend.weeks.map((w) => [
      fmtWeekShort(w.weekStart),
      w.messages,
      fmtSigned(w.vsBaseline, String),
      el('span', { class: `status-pill small ${WHATSAPP_STATUS[w.status].tone}`, text: WHATSAPP_STATUS[w.status].text }),
      w.note || '—',
    ]);
    const table = simpleTable(
      [{ text: 'Semana del' }, { text: 'Mensajes', num: true }, { text: 'Vs. línea base', num: true },
        { text: 'Estado' }, { text: 'Nota' }],
      rows,
    );

    ui.whatsapp.replaceChildren(...[
      ...blockHead('Mensajes de seguimiento por WhatsApp',
        `Por semana, frente a la línea base de ${trend.baseline} y la meta de ${trend.goalMin} a ${trend.goalMax}. `
        + `Las semanas que empiezan antes del inicio del piloto (${fmtDate(parseIsoWeek(trend.pilotStart))}) son línea base. `
        + 'La alerta usa la semana más reciente del piloto.'),
      table,
      fileIssues(file.parsed),
    ].filter(Boolean));
    ui.whatsapp.hidden = false;
  }

  function renderHours(file, hours) {
    const columns = [{ text: 'Rol' }]
      .concat(hours.weeks.map((w) => ({ text: `Sem. ${shortDateFormat.format(parseIsoWeek(w))}`, num: true })), [{ text: 'Total', num: true }]);
    const rows = hours.roles.map((role) => [role]
      .concat(hours.weeks.map((w) => fmtOne(hours.table[role][w])), [fmtOne(hours.totalByRole[role])]));
    const grandTotal = hours.weeks.reduce((acc, w) => acc + hours.totalByWeek[w], 0);
    rows.push(['Total'].concat(hours.weeks.map((w) => fmtOne(hours.totalByWeek[w])), [fmtOne(grandTotal)]));

    ui.hours.replaceChildren(...[
      ...blockHead('Horas de mantenimiento', 'Horas reportadas por rol y semana.'),
      simpleTable(columns, rows, { rowClass: (i) => (i === rows.length - 1 ? 'total-row' : null) }),
      fileIssues(file.parsed),
    ].filter(Boolean));
    ui.hours.hidden = false;
  }

  /** "2026-12-14" -> local Date (week keys come from parse.js already validated). */
  function parseIsoWeek(key) {
    const [y, m, d] = key.split('-').map(Number);
    return new Date(y, m - 1, d);
  }

  function renderRoleWarning(sus, hours) {
    const diff = sus && hours ? compareRoles(sus.roles, hours.roles) : null;
    if (!diff || (diff.onlyInSus.length === 0 && diff.onlyInHours.length === 0)) {
      ui.roleWarning.hidden = true;
      return;
    }
    const quote = (list) => list.map((r) => `«${r}»`).join(', ');
    const parts = [];
    if (diff.onlyInSus.length > 0) parts.push(`${quote(diff.onlyInSus)} solo aparece en la encuesta SUS`);
    if (diff.onlyInHours.length > 0) parts.push(`${quote(diff.onlyInHours)} solo aparece en las horas de mantenimiento`);
    ui.roleWarning.textContent = `Los roles no cruzan entre archivos: ${parts.join('; ')}. Cada tabla se muestra por su cuenta.`;
    ui.roleWarning.hidden = false;
  }

  /** Metrics from the complementary files; null for files not loaded. */
  function adoptionMetrics() {
    const { sus, hours, whatsapp } = state.files;
    return {
      sus: sus ? susByRole(sus.parsed.records) : null,
      hours: hours ? hoursByRoleWeek(hours.parsed.records) : null,
      whatsapp: whatsapp ? whatsappTrend(whatsapp.parsed.records) : null,
    };
  }

  function renderAdoption(metrics) {
    const { files } = state;
    ui.adoption.hidden = !(files.sus || files.hours || files.whatsapp);
    ui.sus.hidden = !files.sus;
    ui.whatsapp.hidden = !files.whatsapp;
    ui.hours.hidden = !files.hours;
    if (files.sus) renderSus(files.sus, metrics.sus);
    if (files.whatsapp) renderWhatsapp(files.whatsapp, metrics.whatsapp);
    if (files.hours) renderHours(files.hours, metrics.hours);
    renderRoleWarning(metrics.sus, metrics.hours);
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
  ui.loadSample.addEventListener('click', loadSampleData);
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
