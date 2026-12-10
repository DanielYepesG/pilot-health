// metrics.js - pure metric calculations over records normalized by parse.js.
// No DOM access, so it runs in the browser and in Node.

(function (root) {
  'use strict';

  // ---------------------------------------------------------------------------
  // Configuration (see "Métricas y fuentes" and "Decisiones v1.1" in the brief)
  // ---------------------------------------------------------------------------

  const TABULATION_BASELINE = 0.84;
  const TABULATION_LIMIT_HOURS = 24;
  const HOUR_MS = 3600000;

  const LABEL_EXCEPTION = 'excepcion-conectividad';
  const LABEL_UNSCHEDULED = 'no-programada';
  const STATUS_CANCELLED = 'Cancelada';
  const STATUS_IN_CORRECTION = 'En corrección';
  const STATUS_RESCHEDULED = 'Reprogramada';
  const SESSION_STATUS_ORDER = [
    'Programada', 'Realizada', 'Tabulada', 'En corrección', 'Validada', 'Reprogramada', 'Cancelada',
  ];

  // "Motivo del cambio" is a fixed dropdown in Jira (decision 2). Anything else is "sin clasificar".
  const REASON_CATALOG = {
    returned: [
      'Enlace lleva al archivo equivocado',
      'Archivo sin codificación',
      'Carpeta con permisos abiertos',
      'Faltan filas de la sesión',
    ],
    rescheduled: ['Cliente movió la fecha', 'Cambio de turno en la estación'],
    cancelled: ['Cliente canceló por operación de fin de año', 'Cierre de la sede', 'Sin participantes disponibles', 'Tarjeta duplicada'],
  };

  // Category codes for the 24 h tabulation, in the order they are checked.
  const TAB = {
    DUPLICATE: 'duplicate',          // excluded
    CANCELLED: 'cancelled',          // excluded
    INCOMPLETE: 'incomplete',        // excluded: Hora realizada/tabulación without hour
    NOT_REALIZED: 'not_realized',    // excluded: no Hora realizada (Programada, Reprogramada)
    EXCEPTION: 'exception',          // shown apart
    RETURNED: 'returned',            // shown apart (decision 5)
    PENDING: 'pending',              // realized, not tabulated, <= 24 h: excluded (decision 4)
    OVERDUE: 'overdue',              // realized, not tabulated, > 24 h: counts as late (decision 4)
    COMPLIANT: 'compliant',          // tabulated within 24 h
    LATE: 'late',                    // tabulated after 24 h
  };

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  function hoursBetween(from, to) {
    return (to.getTime() - from.getTime()) / HOUR_MS;
  }

  /** "returned" | "rescheduled" | "cancelled" | "unclassified" | null (empty reason). */
  function classifyReason(reason) {
    const text = String(reason || '').trim();
    if (!text) return null;
    const found = Object.keys(REASON_CATALOG).find((kind) => REASON_CATALOG[kind].includes(text));
    return found || 'unclassified';
  }

  function isReturned(session) {
    return session.status === STATUS_IN_CORRECTION || classifyReason(session.reason) === 'returned';
  }

  // ---------------------------------------------------------------------------
  // Tabulation within 24 h (HU2)
  // ---------------------------------------------------------------------------

  /**
   * Puts one session in exactly one category of the 24 h tabulation metric.
   * @param {object} session record from normalizeJiraRows
   * @param {Date|null} referenceTime moment of the export, for sessions not yet tabulated
   * @returns {{key: string, category: string, hours: number|null}}
   */
  function classifyTabulation(session, referenceTime) {
    const result = (category, hours = null) => ({
      key: session.key, site: session.site || '', city: session.city, status: session.status, category, hours,
    });
    const labels = session.labels || [];
    const incomplete = session.incompleteTimes || [];

    if (session.isDuplicate) return result(TAB.DUPLICATE);
    if (session.status === STATUS_CANCELLED) return result(TAB.CANCELLED);
    if (incomplete.includes('realizedAt') || incomplete.includes('tabulatedAt')) return result(TAB.INCOMPLETE);
    if (!session.realizedAt) return result(TAB.NOT_REALIZED);

    const tabHours = session.tabulatedAt ? hoursBetween(session.realizedAt, session.tabulatedAt) : null;
    if (labels.includes(LABEL_EXCEPTION)) return result(TAB.EXCEPTION, tabHours);
    if (isReturned(session)) return result(TAB.RETURNED, tabHours);

    if (!session.tabulatedAt) {
      if (!referenceTime) return result(TAB.PENDING);
      const waited = hoursBetween(session.realizedAt, referenceTime);
      return result(waited > TABULATION_LIMIT_HOURS ? TAB.OVERDUE : TAB.PENDING, waited);
    }
    return result(tabHours <= TABULATION_LIMIT_HOURS ? TAB.COMPLIANT : TAB.LATE, tabHours);
  }

  /**
   * 24 h tabulation rate: compliant / (compliant + late + overdue).
   * @param {object[]} sessions
   * @param {Date|null} referenceTime
   * @returns {{
   *   rate: number|null, compliant: number, late: number, overdue: number, denominator: number,
   *   baseline: number, belowBaseline: boolean|null,
   *   exceptions: {total: number, within24h: number},
   *   counts: Object<string, number>, keysByCategory: Object<string, string[]>, items: object[]
   * }}
   */
  function tabulation24h(sessions, referenceTime) {
    const items = (sessions || []).map((s) => classifyTabulation(s, referenceTime));
    const counts = {};
    const keysByCategory = {};
    Object.values(TAB).forEach((c) => { counts[c] = 0; keysByCategory[c] = []; });
    items.forEach((it) => { counts[it.category] += 1; keysByCategory[it.category].push(it.key); });

    const compliant = counts[TAB.COMPLIANT];
    const late = counts[TAB.LATE];
    const overdue = counts[TAB.OVERDUE];
    const denominator = compliant + late + overdue;
    const rate = denominator > 0 ? compliant / denominator : null;

    const exceptionItems = items.filter((it) => it.category === TAB.EXCEPTION && it.hours !== null);

    return {
      rate,
      compliant,
      late,
      overdue,
      denominator,
      baseline: TABULATION_BASELINE,
      belowBaseline: rate === null ? null : rate < TABULATION_BASELINE,
      exceptions: {
        total: counts[TAB.EXCEPTION],
        within24h: exceptionItems.filter((it) => it.hours <= TABULATION_LIMIT_HOURS).length,
      },
      counts,
      keysByCategory,
      items,
    };
  }

  // ---------------------------------------------------------------------------
  // Flow (HU3)
  // ---------------------------------------------------------------------------

  function countBy(items, keyFn) {
    const counts = {};
    items.forEach((it) => { const k = keyFn(it); counts[k] = (counts[k] || 0) + 1; });
    return counts;
  }

  /** [{reason, count}] sorted by count desc, then alphabetically. Empty reasons become "Sin motivo". */
  function reasonRanking(items) {
    const counts = countBy(items, (it) => it.reason || 'Sin motivo');
    return Object.keys(counts)
      .map((reason) => ({ reason, count: counts[reason] }))
      .sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason, 'es'));
  }

  function flowItem(s) {
    return {
      key: s.key, city: s.city, site: s.site || '', status: s.status, reason: s.reason || '',
      isException: (s.labels || []).includes(LABEL_EXCEPTION),
    };
  }

  /**
   * Sessions by city and status. Duplicates are left out (counted apart);
   * "no-programada" sessions stay in the table and are also counted apart.
   */
  function sessionsByCityStatus(sessions) {
    const valid = (sessions || []).filter((s) => !s.isDuplicate);
    const cities = Array.from(new Set(valid.map((s) => s.city))).sort((a, b) => a.localeCompare(b, 'es'));
    const extraStatuses = Array.from(new Set(valid.map((s) => s.status)))
      .filter((st) => !SESSION_STATUS_ORDER.includes(st)).sort();
    const statuses = SESSION_STATUS_ORDER.concat(extraStatuses);

    const table = {};
    cities.forEach((city) => {
      table[city] = {};
      statuses.forEach((st) => { table[city][st] = 0; });
    });
    valid.forEach((s) => { table[s.city][s.status] += 1; });

    const unscheduled = valid.filter((s) => (s.labels || []).includes(LABEL_UNSCHEDULED));
    return {
      cities,
      statuses,
      table,
      byCity: countBy(valid, (s) => s.city),
      byStatus: countBy(valid, (s) => s.status),
      total: valid.length,
      unscheduled: { total: unscheduled.length, byCity: countBy(unscheduled, (s) => s.city), items: unscheduled.map(flowItem) },
      duplicates: (sessions || []).length - valid.length,
    };
  }

  /**
   * Returns, reschedules and cancellations by city and reason.
   * - returned: status "En corrección" or a return reason (it may already be validated).
   * - rescheduled: status "Reprogramada" or a reschedule reason (it may have happened later).
   * - cancelled: status "Cancelada".
   * Duplicates are left out. Reasons outside the catalog are listed as unclassified.
   */
  function flowEvents(sessions) {
    const valid = (sessions || []).filter((s) => !s.isDuplicate);
    const pick = (predicate) => {
      const items = valid.filter(predicate).map(flowItem);
      return { total: items.length, byCity: countBy(items, (it) => it.city), reasons: reasonRanking(items), items };
    };
    return {
      returned: pick(isReturned),
      rescheduled: pick((s) => s.status === STATUS_RESCHEDULED || classifyReason(s.reason) === 'rescheduled'),
      cancelled: pick((s) => s.status === STATUS_CANCELLED),
      unclassified: valid.filter((s) => classifyReason(s.reason) === 'unclassified').map(flowItem),
    };
  }

  function median(values) {
    if (values.length === 0) return null;
    const sorted = values.slice().sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  }

  /**
   * Median of (Hora validación − Hora tabulación) in hours.
   * Returned sessions (status or return reason) are excluded and counted apart, because their
   * Hora tabulación is the re-tabulation and would shorten the time artificially.
   * Duplicates and cancelled cards are ignored; a validation before the tabulation is listed as invalid.
   */
  function validationMedianHours(sessions) {
    const candidates = (sessions || []).filter((s) => !s.isDuplicate && s.status !== STATUS_CANCELLED
      && s.tabulatedAt && s.validatedAt);
    const returned = candidates.filter(isReturned);
    const rest = candidates.filter((s) => !isReturned(s));
    const withHours = rest.map((s) => Object.assign(flowItem(s), { hours: hoursBetween(s.tabulatedAt, s.validatedAt) }));
    const items = withHours.filter((it) => it.hours >= 0);
    const invalid = withHours.filter((it) => it.hours < 0);
    return {
      median: median(items.map((it) => it.hours)),
      count: items.length,
      items: items.sort((a, b) => a.hours - b.hours),
      returned: {
        count: returned.length,
        items: returned.map((s) => Object.assign(flowItem(s), { hours: hoursBetween(s.tabulatedAt, s.validatedAt) })),
      },
      invalid,
    };
  }

  // ---------------------------------------------------------------------------
  // Reference time (decision 8)
  // ---------------------------------------------------------------------------

  /**
   * The export cannot happen before the last update it contains, so the reference
   * time may not be earlier than the latest "Updated" of the file.
   * @param {Date|null} candidate
   * @param {Date|null} latestUpdated
   * @returns {{valid: boolean, reason: null|'invalid'|'before_latest_update'}}
   */
  function checkReferenceTime(candidate, latestUpdated) {
    if (!(candidate instanceof Date) || Number.isNaN(candidate.getTime())) {
      return { valid: false, reason: 'invalid' };
    }
    if (latestUpdated instanceof Date && candidate.getTime() < latestUpdated.getTime()) {
      return { valid: false, reason: 'before_latest_update' };
    }
    return { valid: true, reason: null };
  }

  const api = {
    TABULATION_BASELINE,
    checkReferenceTime,
    TABULATION_LIMIT_HOURS,
    REASON_CATALOG,
    TAB,
    classifyReason,
    classifyTabulation,
    tabulation24h,
    median,
    sessionsByCityStatus,
    flowEvents,
    validationMedianHours,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else Object.assign(root, api);
})(typeof window !== 'undefined' ? window : this);
