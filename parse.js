// parse.js - pure functions that turn raw CSV rows into normalized records.
// No dependency on PapaParse or the DOM, so it runs in the browser and in Node.

(function (root) {
  'use strict';

  // ---------------------------------------------------------------------------
  // Configuration: fictional keys only. NEVER write real Jira keys here (public repository):
  // copy config.example.js as config.local.js, which git ignores, and edit that copy.
  // ---------------------------------------------------------------------------

  // Parent issue (implementation front) -> city. The export has no city column.
  const PARENT_TO_CITY = {
    'IMP-7': 'Chile',
    'IMP-1': 'Medellín',
    'IMP-5': 'Medellín',
    'IMP-4': 'Bogotá',
  };

  /**
   * Chooses the Parent -> city table. A valid local configuration replaces the fictional table
   * completely: mixing them could give a real key the city of a fictional one.
   * @param {{parentToCity: Object<string, string>}|undefined} config undefined = there is no config.local.js
   * @returns {{parentToCity: Object<string, string>, source: 'default'|'local', problem: string|null}}
   */
  function resolveCityConfig(config) {
    const fallback = (problem) => ({ parentToCity: PARENT_TO_CITY, source: 'default', problem });
    if (config === undefined) return fallback(null);
    const table = config && config.parentToCity;
    if (!table || typeof table !== 'object' || Array.isArray(table) || Object.keys(table).length === 0) {
      return fallback('no define la tabla parentToCity.');
    }
    const parentToCity = {};
    for (const [key, city] of Object.entries(table)) {
      if (typeof city !== 'string' || city.trim() === '' || key.trim() === '') return fallback(`la clave "${key}" no tiene una ciudad válida.`);
      parentToCity[key.trim()] = city.trim();
    }
    return { parentToCity, source: 'local', problem: null };
  }

  const ISSUE_TYPE_SESSION = 'Sesión';
  const ISSUE_TYPE_REPORT = 'Informe';

  const SESSION_STATUSES = [
    'Programada', 'Realizada', 'Tabulada', 'En corrección', 'Validada', 'Cancelada', 'Reprogramada',
  ];
  const REPORT_STATUSES = ['Por iniciar', 'En análisis', 'En revisión', 'Entregado'];

  const LABEL_DUPLICATE = 'duplicada';
  const NO_CITY = 'Sin ciudad';

  // Column names as Jira exports them. Custom fields may come with or without "Custom field (...)".
  const COLUMNS = {
    summary: 'Summary',
    key: 'Issue key',
    type: 'Issue Type',
    status: 'Status',
    assignee: 'Assignee',
    created: 'Created',
    updated: 'Updated',
    parent: 'Parent',
    sessionDate: 'Fecha de sesión',
    realizedAt: 'Hora realizada',
    tabulatedAt: 'Hora tabulación',
    validatedAt: 'Hora validación',
    reason: 'Motivo del cambio',
  };
  const REQUIRED_COLUMNS = ['key', 'type', 'status'];
  const LABELS_COLUMN = 'Labels';

  // ---------------------------------------------------------------------------
  // CSV
  // ---------------------------------------------------------------------------

  /**
   * Splits CSV text into rows of cells. Handles quoted fields (with commas,
   * escaped quotes "" and line breaks inside), CRLF/LF and a leading BOM.
   * @param {string} text
   * @returns {string[][]}
   */
  function splitCsv(text) {
    const source = String(text || '').replace(/^﻿/, '');
    const rows = [];
    let row = [];
    let field = '';
    let inQuotes = false;

    for (let i = 0; i < source.length; i++) {
      const ch = source[i];
      if (inQuotes) {
        if (ch === '"' && source[i + 1] === '"') { field += '"'; i++; }
        else if (ch === '"') inQuotes = false;
        else field += ch;
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(field); field = '';
      } else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && source[i + 1] === '\n') i++;
        row.push(field); rows.push(row); row = []; field = '';
      } else {
        field += ch;
      }
    }
    if (field !== '' || row.length > 0) { row.push(field); rows.push(row); }
    return rows;
  }

  // ---------------------------------------------------------------------------
  // Dates
  // ---------------------------------------------------------------------------

  const MONTHS = {
    Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5,
    Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11,
  };

  // Jira export format: "10/Dec/26 8:30 AM" or date only: "11/Dec/26".
  const JIRA_DATE_RE = /^(\d{1,2})\/([A-Za-z]{3})\/(\d{2})(?:\s+(\d{1,2}):(\d{2})\s*([AaPp][Mm]))?$/;

  /**
   * Parses a Jira CSV date. Times are taken as local time (Colombia, per the brief).
   * @param {string} text
   * @returns {{date: Date, hasTime: boolean} | null} null when blank or unreadable.
   */
  function parseJiraDate(text) {
    if (typeof text !== 'string') return null;
    const match = text.trim().match(JIRA_DATE_RE);
    if (!match) return null;

    const [, dayStr, monStr, yearStr, hourStr, minStr, ampm] = match;
    const month = MONTHS[monStr.charAt(0).toUpperCase() + monStr.slice(1).toLowerCase()];
    if (month === undefined) return null;

    const day = Number(dayStr);
    const year = 2000 + Number(yearStr);
    let hour = 0;
    let minute = 0;
    const hasTime = hourStr !== undefined;

    if (hasTime) {
      hour = Number(hourStr);
      minute = Number(minStr);
      if (hour < 1 || hour > 12 || minute > 59) return null;
      const isPm = ampm.toUpperCase() === 'PM';
      if (hour === 12) hour = isPm ? 12 : 0; // 12 AM = midnight, 12 PM = noon
      else if (isPm) hour += 12;
    }

    const date = new Date(year, month, day, hour, minute);
    // Reject impossible days like 31/Feb (Date would roll them over).
    if (date.getMonth() !== month || date.getDate() !== day) return null;

    return { date, hasTime };
  }

  /** Date -> value for <input type="datetime-local">, e.g. "2026-12-24T06:50" (local time). */
  function toDatetimeLocalValue(date) {
    if (!(date instanceof Date) || Number.isNaN(date.getTime())) return '';
    const pad = (n) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
      + `T${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }

  /** Value of <input type="datetime-local"> -> local Date, or null if blank or invalid. */
  function parseDatetimeLocalValue(value) {
    const match = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/);
    if (!match) return null;
    const [y, mo, d, h, mi] = match.slice(1).map(Number);
    const date = new Date(y, mo - 1, d, h, mi);
    const sameParts = date.getFullYear() === y && date.getMonth() === mo - 1 && date.getDate() === d
      && date.getHours() === h && date.getMinutes() === mi;
    return sameParts ? date : null;
  }

  // ---------------------------------------------------------------------------
  // Jira export
  // ---------------------------------------------------------------------------

  function cleanHeader(text) {
    return String(text || '').replace(/^﻿/, '').trim();
  }

  function findColumn(headers, name) {
    const wrapped = `Custom field (${name})`;
    return headers.findIndex((h) => h === name || h === wrapped);
  }

  function isBlankRow(row) {
    return row.every((cell) => String(cell || '').trim() === '');
  }

  /** "YYYY-MM-DD" in the file name -> local Date at midnight, or null. */
  function exportDateFromFileName(fileName) {
    const match = String(fileName || '').match(/(\d{4})-(\d{2})-(\d{2})/);
    if (!match) return null;
    const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    return date.getDate() === Number(match[3]) ? date : null;
  }

  /** Summary looks like "Cliente – Sede – 2026-12-10 – S101"; the site is the second part. */
  function siteFromSummary(summary) {
    const parts = String(summary || '').split(/\s+[–-]\s+/);
    return parts.length >= 2 ? parts[1].trim() : '';
  }

  /**
   * Turns the rows of a Jira CSV export (array of arrays, first row = headers) into records.
   * Never throws on bad data: problems go to `issues` (per row) or `errors` (whole file).
   * @param {string[][]} rows
   * @param {string} fileName
   * @returns {{
   *   fileName: string, exportDate: Date|null, referenceTime: Date|null,
   *   sessions: object[], reports: object[], issues: object[], notices: string[], errors: string[]
   * }}
   */
  function normalizeJiraRows(rows, fileName, parentToCity = PARENT_TO_CITY) {
    const result = {
      fileName: fileName || '',
      exportDate: exportDateFromFileName(fileName),
      referenceTime: null,
      sessions: [],
      reports: [],
      issues: [],
      notices: [],
      errors: [],
    };

    if (!Array.isArray(rows) || rows.length === 0) {
      result.errors.push('El archivo está vacío.');
      return result;
    }

    const headers = rows[0].map(cleanHeader);
    const col = {};
    Object.keys(COLUMNS).forEach((field) => { col[field] = findColumn(headers, COLUMNS[field]); });

    const missingRequired = REQUIRED_COLUMNS.filter((f) => col[f] < 0).map((f) => COLUMNS[f]);
    if (missingRequired.length > 0) {
      result.errors.push(`No parece un export de Jira: faltan las columnas ${missingRequired.join(', ')}.`);
      return result;
    }
    const missingOptional = Object.keys(COLUMNS).filter((f) => col[f] < 0).map((f) => COLUMNS[f]);
    if (missingOptional.length > 0) {
      result.notices.push(`Faltan columnas: ${missingOptional.join(', ')}. Las métricas que las usan no se calculan.`);
    }

    const labelIndexes = headers.reduce((acc, h, i) => (h === LABELS_COLUMN ? acc.concat(i) : acc), []);
    if (labelIndexes.length > 1) {
      result.notices.push(`La columna Labels aparece ${labelIndexes.length} veces: se unieron sus valores.`);
    }
    if (!exportDateFromFileName(fileName)) {
      result.notices.push('El nombre del archivo no trae la fecha del export (AAAA-MM-DD).');
    }

    const seenKeys = new Set();

    for (let i = 1; i < rows.length; i++) {
      const row = rows[i];
      const rowNumber = i + 1; // line number in the CSV, header = 1
      if (!Array.isArray(row) || isBlankRow(row)) continue;

      const cell = (field) => (col[field] >= 0 ? String(row[col[field]] || '').trim() : '');
      const key = cell('key') || `(fila ${rowNumber})`;
      const addIssue = (reason) => result.issues.push({ row: rowNumber, key, reason });

      if (row.length !== headers.length) {
        addIssue(`La fila tiene ${row.length} columnas y el encabezado ${headers.length}.`);
      }
      if (seenKeys.has(key)) addIssue('Clave repetida en el archivo.');
      seenKeys.add(key);

      // Dates: keep a Date only when it has a time; otherwise report it.
      const readDate = (field, { needsTime }) => {
        const raw = cell(field);
        if (!raw) return { value: null, hasTime: false };
        const parsed = parseJiraDate(raw);
        if (!parsed) {
          addIssue(`${COLUMNS[field]} ilegible: "${raw}".`);
          return { value: null, hasTime: false };
        }
        if (!parsed.hasTime && needsTime) {
          addIssue(`${COLUMNS[field]} sin hora ("${raw}"): no se usa en los cálculos.`);
          return { value: null, hasTime: false, incomplete: true };
        }
        return { value: parsed.date, hasTime: parsed.hasTime };
      };

      const created = readDate('created', { needsTime: false });
      const updated = readDate('updated', { needsTime: false });
      if (updated.value && (!result.referenceTime || updated.value > result.referenceTime)) {
        result.referenceTime = updated.value;
      }
      if (created.value && updated.value && created.value > updated.value) {
        addIssue('Created es posterior a Updated.');
      }

      const labels = labelIndexes.map((idx) => String(row[idx] || '').trim()).filter(Boolean);
      const type = cell('type');
      const status = cell('status');
      const parent = cell('parent');

      if (type === ISSUE_TYPE_REPORT) {
        if (!REPORT_STATUSES.includes(status)) addIssue(`Estado de informe desconocido: "${status}".`);
        result.reports.push({
          key, summary: cell('summary'), status, assignee: cell('assignee'), parent,
          city: parentToCity[parent] || NO_CITY, created: created.value, updated: updated.value, labels,
        });
        continue;
      }
      if (type !== ISSUE_TYPE_SESSION) {
        addIssue(`Tipo de tarjeta desconocido: "${type}". No se usa.`);
        continue;
      }

      if (!SESSION_STATUSES.includes(status)) addIssue(`Estado de sesión desconocido: "${status}".`);
      const city = parentToCity[parent];
      if (!city) addIssue(`Parent "${parent}" sin ciudad configurada.`);
      if (labels.includes(LABEL_DUPLICATE)) addIssue('Tarjeta duplicada (etiqueta duplicada): fuera de las métricas.');

      const sessionDate = readDate('sessionDate', { needsTime: true });
      const realized = readDate('realizedAt', { needsTime: true });
      const tabulated = readDate('tabulatedAt', { needsTime: true });
      const validated = readDate('validatedAt', { needsTime: true });

      result.sessions.push({
        key,
        summary: cell('summary'),
        site: siteFromSummary(cell('summary')),
        status,
        assignee: cell('assignee'),
        parent,
        city: city || NO_CITY,
        created: created.value,
        updated: updated.value,
        sessionDate: sessionDate.value,
        realizedAt: realized.value,
        tabulatedAt: tabulated.value,
        validatedAt: validated.value,
        // Times present in the file but unusable (date without hour): metrics must exclude them.
        incompleteTimes: [['realizedAt', realized], ['tabulatedAt', tabulated], ['validatedAt', validated]]
          .filter(([, r]) => r.incomplete).map(([name]) => name),
        reason: cell('reason'),
        labels,
        isDuplicate: labels.includes(LABEL_DUPLICATE),
      });
    }

    return result;
  }

  // ---------------------------------------------------------------------------
  // Complementary files: SUS survey, maintenance hours, WhatsApp follow-up
  // ---------------------------------------------------------------------------

  const SUS_ITEMS = ['q1', 'q2', 'q3', 'q4', 'q5', 'q6', 'q7', 'q8', 'q9', 'q10'];
  const SUS_COLUMNS = ['dia', 'persona', 'rol'].concat(SUS_ITEMS);
  const HOURS_COLUMNS = ['semana_inicio', 'rol', 'horas'];
  const WHATSAPP_COLUMNS = ['semana_inicio', 'mensajes_seguimiento'];

  /** Header names of the complementary files are compared trimmed and lowercased. */
  function simpleHeaders(headerRow) {
    return (headerRow || []).map((h) => cleanHeader(h).toLowerCase());
  }

  /**
   * Which file is it? Decided by its headers, not by its name.
   * @param {string[]} headerRow first row of the CSV
   * @returns {'jira'|'sus'|'hours'|'whatsapp'|null}
   */
  function detectFileKind(headerRow) {
    const raw = (headerRow || []).map(cleanHeader);
    if (findColumn(raw, COLUMNS.key) >= 0 && findColumn(raw, COLUMNS.type) >= 0) return 'jira';
    const headers = simpleHeaders(headerRow);
    const hasAll = (names) => names.every((n) => headers.includes(n));
    if (hasAll(SUS_COLUMNS)) return 'sus';
    if (hasAll(WHATSAPP_COLUMNS)) return 'whatsapp';
    if (hasAll(HOURS_COLUMNS)) return 'hours';
    return null;
  }

  /** "6.5" or "6,5" -> 6.5; blank or not a number -> null. */
  function parseDecimal(text) {
    const value = String(text === undefined || text === null ? '' : text).trim().replace(',', '.');
    if (!/^-?\d+(\.\d+)?$/.test(value)) return null;
    return Number(value);
  }

  /** "2026-12-14" -> local Date at midnight, or null. */
  function parseIsoDate(text) {
    const match = String(text || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) return null;
    const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    return date.getDate() === Number(match[3]) && date.getMonth() === Number(match[2]) - 1 ? date : null;
  }

  /**
   * Shared skeleton for the complementary files: checks columns, walks the rows and
   * lets `readRow` return a record or a problem (string). Never throws on bad data.
   * @returns {{records: object[], issues: {row: number, reason: string}[], errors: string[]}}
   */
  function readSimpleCsv(rows, required, readRow) {
    const result = { records: [], issues: [], errors: [] };
    if (!Array.isArray(rows) || rows.length === 0) {
      result.errors.push('El archivo está vacío.');
      return result;
    }
    const headers = simpleHeaders(rows[0]);
    const missing = required.filter((name) => !headers.includes(name));
    if (missing.length > 0) {
      result.errors.push(`Faltan las columnas ${missing.join(', ')}.`);
      return result;
    }
    const cellOf = (row) => (name) => String(row[headers.indexOf(name)] || '').trim();

    for (let i = 1; i < rows.length; i++) {
      const row = rows[i];
      if (!Array.isArray(row) || isBlankRow(row)) continue;
      const outcome = readRow(cellOf(row));
      if (typeof outcome === 'string') result.issues.push({ row: i + 1, reason: outcome });
      else result.records.push(outcome);
    }
    return result;
  }

  /**
   * SUS survey: one row per person and day, answers q1..q10 from 1 to 5.
   * Rows with a missing or invalid answer are reported and left out.
   * @returns {{records: {day: number, person: string, role: string, answers: number[]}[], issues: object[], errors: string[]}}
   */
  function parseSusRows(rows) {
    return readSimpleCsv(rows, SUS_COLUMNS, (cell) => {
      const day = parseDecimal(cell('dia'));
      if (day === null || !Number.isInteger(day)) return `Día ilegible: "${cell('dia')}".`;
      if (!cell('rol')) return 'Fila sin rol.';
      const answers = SUS_ITEMS.map((q) => parseDecimal(cell(q)));
      const bad = SUS_ITEMS.filter((q, i) => ![1, 2, 3, 4, 5].includes(answers[i]));
      if (bad.length > 0) {
        return `${cell('persona') || 'Sin nombre'}: respuesta vacía o fuera de 1–5 en ${bad.join(', ')}. No se usa.`;
      }
      return { day, person: cell('persona'), role: cell('rol'), answers };
    });
  }

  /**
   * Maintenance hours: one row per role and week. Accepts decimal point or comma.
   * @returns {{records: {weekStart: Date, weekKey: string, role: string, hours: number}[], issues: object[], errors: string[]}}
   */
  function parseHoursRows(rows) {
    return readSimpleCsv(rows, HOURS_COLUMNS, (cell) => {
      const weekStart = parseIsoDate(cell('semana_inicio'));
      if (!weekStart) return `Semana ilegible: "${cell('semana_inicio')}" (se espera AAAA-MM-DD).`;
      if (!cell('rol')) return 'Fila sin rol.';
      const hours = parseDecimal(cell('horas'));
      if (hours === null || hours < 0) return `Horas ilegibles: "${cell('horas')}".`;
      return { weekStart, weekKey: cell('semana_inicio'), role: cell('rol'), hours };
    });
  }

  /**
   * WhatsApp follow-up messages per week, sorted by week.
   * @returns {{records: {weekStart: Date, weekKey: string, messages: number, note: string}[], issues: object[], errors: string[]}}
   */
  function parseWhatsappRows(rows) {
    const result = readSimpleCsv(rows, WHATSAPP_COLUMNS, (cell) => {
      const weekStart = parseIsoDate(cell('semana_inicio'));
      if (!weekStart) return `Semana ilegible: "${cell('semana_inicio')}" (se espera AAAA-MM-DD).`;
      const messages = parseDecimal(cell('mensajes_seguimiento'));
      if (messages === null || messages < 0 || !Number.isInteger(messages)) {
        return `Mensajes ilegibles: "${cell('mensajes_seguimiento')}".`;
      }
      return { weekStart, weekKey: cell('semana_inicio'), messages, note: cell('nota') };
    });
    result.records.sort((a, b) => a.weekStart - b.weekStart);
    return result;
  }

  // ---------------------------------------------------------------------------
  // Sample data: the fictional files served next to the app (GitHub Pages).
  // ---------------------------------------------------------------------------

  const SAMPLE_FOLDER = 'datos_ficticios/';
  const SAMPLE_FILES = [
    'jira_export_2026-12-14.csv',
    'jira_export_2026-12-17.csv',
    'jira_export_2026-12-21.csv',
    'jira_export_2026-12-24.csv',
    'sus_respuestas.csv',
    'whatsapp_seguimiento.csv',
    'horas_mantenimiento.csv',
  ];

  /**
   * Reads the sample files. All or nothing: rejects if any of them cannot be read
   * (browsers block fetch when index.html is opened from a local file).
   * @param {(url: string) => Promise<{ok: boolean, status: number, text: () => Promise<string>}>} fetchFn
   * @returns {Promise<{name: string, text: string}[]>}
   */
  async function fetchSampleFiles(fetchFn) {
    return Promise.all(SAMPLE_FILES.map(async (name) => {
      const response = await fetchFn(SAMPLE_FOLDER + name);
      if (!response.ok) throw new Error(`${name}: ${response.status}`);
      return { name, text: await response.text() };
    }));
  }

  const api = {
    SAMPLE_FILES,
    fetchSampleFiles,
    PARENT_TO_CITY,
    resolveCityConfig,
    detectFileKind,
    parseDecimal,
    parseSusRows,
    parseHoursRows,
    parseWhatsappRows,
    SESSION_STATUSES,
    REPORT_STATUSES,
    NO_CITY,
    splitCsv,
    parseJiraDate,
    toDatetimeLocalValue,
    parseDatetimeLocalValue,
    normalizeJiraRows,
    exportDateFromFileName,
    siteFromSummary,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else Object.assign(root, api);
})(typeof window !== 'undefined' ? window : this);
