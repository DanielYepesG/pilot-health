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
  const STATUS_CANCELLED = 'Cancelada';
  const STATUS_IN_CORRECTION = 'En corrección';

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
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else Object.assign(root, api);
})(typeof window !== 'undefined' ? window : this);
