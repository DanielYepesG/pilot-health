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

  // ---------------------------------------------------------------------------
  // Adoption by role (HU4): SUS, maintenance hours, WhatsApp
  // ---------------------------------------------------------------------------

  const SUS_THRESHOLD = 70;
  const WHATSAPP_BASELINE = 14;
  const WHATSAPP_GOAL_MIN = 5;
  const WHATSAPP_GOAL_MAX = 6;
  // Pilot start: weeks that begin before this day are baseline, not measured against the goal.
  const PILOT_START = '2026-12-10';

  function average(values) {
    return values.length === 0 ? null : values.reduce((a, b) => a + b, 0) / values.length;
  }

  /** Keeps the first-seen order of the values, without repeats. */
  function uniqueInOrder(values) {
    return values.filter((v, i) => values.indexOf(v) === i);
  }

  /**
   * Standard SUS score (0-100): odd items answer - 1, even items 5 - answer, sum x 2.5.
   * @param {number[]} answers ten answers from 1 to 5, q1 first
   * @returns {number|null} null when there are not exactly ten integer answers from 1 to 5
   */
  function susScore(answers) {
    if (!Array.isArray(answers) || answers.length !== 10) return null;
    if (!answers.every((a) => Number.isInteger(a) && a >= 1 && a <= 5)) return null;
    const sum = answers.reduce((acc, a, i) => acc + (i % 2 === 0 ? a - 1 : 5 - a), 0);
    return sum * 2.5;
  }

  /**
   * SUS per person and average per role and day. The alert uses the latest day (decision 7).
   * @param {{day: number, person: string, role: string, answers: number[]}[]} responses
   */
  function susByRole(responses) {
    const people = responses
      .map((r) => ({ day: r.day, person: r.person, role: r.role, score: susScore(r.answers) }))
      .filter((p) => p.score !== null);
    const days = uniqueInOrder(people.map((p) => p.day)).sort((a, b) => a - b);
    const roles = uniqueInOrder(people.map((p) => p.role));
    const latestDay = days.length > 0 ? days[days.length - 1] : null;

    const byRole = {};
    roles.forEach((role) => {
      byRole[role] = {};
      days.forEach((day) => {
        const scores = people.filter((p) => p.role === role && p.day === day).map((p) => p.score);
        const avg = average(scores);
        byRole[role][day] = { average: avg, count: scores.length, below: avg !== null && avg < SUS_THRESHOLD };
      });
    });

    const overall = {};
    days.forEach((day) => {
      const scores = people.filter((p) => p.day === day).map((p) => p.score);
      overall[day] = { average: average(scores), count: scores.length };
    });

    const belowOnLatest = latestDay === null ? [] : roles
      .filter((role) => byRole[role][latestDay].below)
      .map((role) => ({ role, average: byRole[role][latestDay].average, count: byRole[role][latestDay].count }));

    return { threshold: SUS_THRESHOLD, days, latestDay, roles, byRole, overall, people, belowOnLatest };
  }

  /**
   * Maintenance hours per role and week, with totals. Repeated role-week rows are added up.
   * @param {{weekKey: string, role: string, hours: number}[]} entries
   */
  function hoursByRoleWeek(entries) {
    const weeks = uniqueInOrder(entries.map((e) => e.weekKey)).sort();
    const roles = uniqueInOrder(entries.map((e) => e.role));
    const table = {};
    const totalByRole = {};
    const totalByWeek = {};
    roles.forEach((role) => {
      table[role] = {};
      weeks.forEach((w) => { table[role][w] = null; });
      totalByRole[role] = 0;
    });
    weeks.forEach((w) => { totalByWeek[w] = 0; });
    entries.forEach((e) => {
      table[e.role][e.weekKey] = (table[e.role][e.weekKey] || 0) + e.hours;
      totalByRole[e.role] += e.hours;
      totalByWeek[e.weekKey] += e.hours;
    });
    return { weeks, roles, table, totalByRole, totalByWeek };
  }

  /** Roles present in one file and not in the other. */
  function compareRoles(susRoles, hourRoles) {
    return {
      onlyInSus: susRoles.filter((r) => !hourRoles.includes(r)),
      onlyInHours: hourRoles.filter((r) => !susRoles.includes(r)),
    };
  }

  /**
   * WhatsApp follow-up messages per week against the baseline (14) and the goal (5-6).
   * status: "baseline" (week starts before the pilot), "above_goal" (> 6, alert),
   * "in_goal" (5-6), "below_goal" (< 5, better than the goal).
   * `latest` is the most recent pilot week (null if every week is baseline).
   * @param {{weekKey: string, messages: number, note: string}[]} weeks sorted by week
   * @param {string} [pilotStart] "YYYY-MM-DD"
   */
  function whatsappTrend(weeks, pilotStart = PILOT_START) {
    const statusOf = (n, weekKey) => {
      if (weekKey < pilotStart) return 'baseline';
      if (n > WHATSAPP_GOAL_MAX) return 'above_goal';
      if (n >= WHATSAPP_GOAL_MIN) return 'in_goal';
      return 'below_goal';
    };
    const rows = weeks.map((w) => Object.assign({}, w, {
      vsBaseline: w.messages - WHATSAPP_BASELINE,
      status: statusOf(w.messages, w.weekKey),
    }));
    const pilotWeeks = rows.filter((w) => w.status !== 'baseline');
    return {
      pilotStart,
      baseline: WHATSAPP_BASELINE,
      goalMin: WHATSAPP_GOAL_MIN,
      goalMax: WHATSAPP_GOAL_MAX,
      weeks: rows,
      latest: pilotWeeks.length > 0 ? pilotWeeks[pilotWeeks.length - 1] : null,
    };
  }

  // ---------------------------------------------------------------------------
  // Alerts (HU5): a metric crosses its threshold
  // ---------------------------------------------------------------------------

  const ALERT_METRICS = ['tabulation', 'sus', 'whatsapp'];
  const DEFAULT_THRESHOLDS = {
    tabulation: TABULATION_BASELINE, // alert below 84 %
    sus: SUS_THRESHOLD,              // alert below 70, per role, latest day (decision 7)
    whatsapp: WHATSAPP_GOAL_MAX,     // alert above 6 messages, latest week
  };

  /**
   * Builds the alerts of a follow-up. Boundaries do not alert: 84 %, 70 and 6 are fine.
   * @param {{tabulation?: object|null, sus?: object|null, whatsapp?: object|null}} input
   *   results of tabulation24h, susByRole and whatsappTrend; missing ones are skipped
   * @param {{tabulation?: number, sus?: number, whatsapp?: number}} [thresholds]
   * @returns {{alerts: object[], evaluated: string[], notEvaluated: string[]}}
   *   alerts in order tabulation, sus (one per role), whatsapp
   */
  function buildAlerts(input, thresholds) {
    const limits = Object.assign({}, DEFAULT_THRESHOLDS, thresholds);
    const { tabulation, sus, whatsapp } = input || {};
    const alerts = [];
    const evaluated = [];

    if (tabulation && tabulation.rate !== null && tabulation.rate !== undefined) {
      evaluated.push('tabulation');
      if (tabulation.rate < limits.tabulation) {
        alerts.push({
          metric: 'tabulation', value: tabulation.rate, threshold: limits.tabulation,
          compliant: tabulation.compliant, denominator: tabulation.denominator,
        });
      }
    }

    if (sus && sus.latestDay !== null && sus.latestDay !== undefined) {
      evaluated.push('sus');
      sus.roles.forEach((role) => {
        const entry = sus.byRole[role][sus.latestDay];
        if (entry.count > 0 && entry.average < limits.sus) {
          alerts.push({
            metric: 'sus', day: sus.latestDay, role, value: entry.average, count: entry.count, threshold: limits.sus,
            smallSample: entry.count === 1, // one answer: the alert says "n = 1"
          });
        }
      });
    }

    if (whatsapp && whatsapp.latest) {
      evaluated.push('whatsapp');
      const week = whatsapp.latest;
      if (week.messages > limits.whatsapp) {
        alerts.push({
          metric: 'whatsapp', weekKey: week.weekKey, weekStart: week.weekStart, value: week.messages,
          threshold: limits.whatsapp,
        });
      }
    }

    return { alerts, evaluated, notEvaluated: ALERT_METRICS.filter((m) => !evaluated.includes(m)) };
  }

  // ---------------------------------------------------------------------------
  // Comparing Jira exports (HU5)
  // ---------------------------------------------------------------------------

  const FOLLOW_UP_HOUR = 9;     // follow-ups happen at 9:00 a. m. on the export date
  const PERIOD_MIN_FOR_RATE = 15; // below this, the period shows counts only

  /**
   * Proposed reference time of an export: its file-name date at 9:00 a. m.
   * Without a date in the name, the latest Updated (the app says so). The export cannot
   * be earlier than its latest Updated, so a later Updated wins over 9:00.
   * @returns {{time: Date|null, source: 'file_date'|'updated_after_follow_up'|'latest_update'|'none'}}
   */
  function defaultReferenceTime(exportDate, latestUpdated) {
    const updated = latestUpdated instanceof Date ? latestUpdated : null;
    if (exportDate instanceof Date) {
      const followUp = new Date(exportDate.getFullYear(), exportDate.getMonth(), exportDate.getDate(), FOLLOW_UP_HOUR, 0);
      if (updated && updated.getTime() > followUp.getTime()) return { time: updated, source: 'updated_after_follow_up' };
      return { time: followUp, source: 'file_date' };
    }
    if (updated) return { time: updated, source: 'latest_update' };
    return { time: null, source: 'none' };
  }

  /**
   * Loaded exports, oldest first by their proposed reference time (defaultReferenceTime). Exports with the same file-name date (or, without date,
   * the same file name) replace the earlier one in the list.
   * @param {{fileName: string, exportDate: Date|null, referenceTime: Date|null}[]} exportsInLoadOrder
   */
  function orderExports(exportsInLoadOrder) {
    const byId = new Map();
    exportsInLoadOrder.forEach((e) => {
      const id = e.exportDate ? `date:${e.exportDate.getTime()}` : `name:${e.fileName}`;
      byId.delete(id); // keep the newest load
      byId.set(id, e);
    });
    const when = (e) => (defaultReferenceTime(e.exportDate, e.referenceTime).time || new Date(0)).getTime();
    return Array.from(byId.values()).sort((a, b) => when(a) - when(b));
  }

  /**
   * 24 h tabulation for the sessions realized in (from, to], classified as in the current export.
   * Secondary, context only: no percentage when n < 15, no alert.
   */
  function periodTabulation(sessions, reference, from, to) {
    const byKey = new Map(sessions.map((s) => [s.key, s]));
    const inPeriod = tabulation24h(sessions, reference).items.filter((it) => {
      const realized = byKey.get(it.key).realizedAt;
      return realized && realized.getTime() > from.getTime() && realized.getTime() <= to.getTime();
    });
    const keysOf = (category) => inPeriod.filter((it) => it.category === category).map((it) => it.key);
    const keys = { compliant: keysOf(TAB.COMPLIANT), late: keysOf(TAB.LATE), overdue: keysOf(TAB.OVERDUE), pending: keysOf(TAB.PENDING) };
    const total = keys.compliant.length + keys.late.length + keys.overdue.length;
    return {
      from, to, compliant: keys.compliant.length, total, keys,
      minForRate: PERIOD_MIN_FOR_RATE,
      rate: total >= PERIOD_MIN_FOR_RATE ? keys.compliant.length / total : null,
    };
  }

  function snapshotSummary(snapshot) {
    const tab = tabulation24h(snapshot.sessions, snapshot.reference);
    const flow = flowEvents(snapshot.sessions);
    const byCityStatus = sessionsByCityStatus(snapshot.sessions);
    const validation = validationMedianHours(snapshot.sessions);
    return {
      tabulation: { value: tab.rate, detail: { compliant: tab.compliant, denominator: tab.denominator } },
      late: { value: tab.late },
      overdue: { value: tab.overdue },
      pending: { value: tab.counts[TAB.PENDING] || 0 },
      exceptions: { value: tab.exceptions.total },
      returned: { value: flow.returned.total },
      rescheduled: { value: flow.rescheduled.total },
      cancelled: { value: flow.cancelled.total },
      sessions: { value: byCityStatus.total },
      unscheduled: { value: byCityStatus.unscheduled.total },
      validation: { value: validation.median, detail: { count: validation.count } },
    };
  }

  const COMPARED_METRICS = ['tabulation', 'late', 'overdue', 'pending', 'exceptions', 'returned',
    'rescheduled', 'cancelled', 'sessions', 'unscheduled', 'validation'];

  /**
   * Cumulative metrics of two exports side by side, plus the secondary period row.
   * @param {{sessions: object[], reference: Date}} previous older export
   * @param {{sessions: object[], reference: Date}} current newer export
   * @returns {{rows: {id, previous, current, delta, previousDetail?, currentDetail?}[], period: object}}
   *   delta = current - previous (rate as a fraction), null when a side has no value
   */
  function compareSnapshots(previous, current) {
    const before = snapshotSummary(previous);
    const after = snapshotSummary(current);
    const rows = COMPARED_METRICS.map((id) => {
      const p = before[id].value;
      const c = after[id].value;
      const row = { id, previous: p, current: c, delta: p === null || c === null ? null : c - p };
      if (before[id].detail) Object.assign(row, { previousDetail: before[id].detail, currentDetail: after[id].detail });
      return row;
    });
    return { rows, period: periodTabulation(current.sessions, current.reference, previous.reference, current.reference) };
  }

  // ---------------------------------------------------------------------------
  // Chart data: the charts only draw what these functions return
  // ---------------------------------------------------------------------------

  /**
   * Cumulative 24 h tabulation per loaded export, in percent (null = no measurable sessions).
   * @param {{fileName: string, exportDate: Date|null, sessions: object[], reference: Date}[]} snapshots oldest first
   */
  function chartDataTabulation(snapshots) {
    const points = snapshots.map((s) => {
      const tab = tabulation24h(s.sessions, s.reference);
      return {
        fileName: s.fileName,
        exportDate: s.exportDate,
        reference: s.reference,
        value: tab.rate === null ? null : tab.rate * 100,
        compliant: tab.compliant,
        denominator: tab.denominator,
      };
    });
    return { points, baseline: TABULATION_BASELINE * 100, yMin: 0, yMax: 100 };
  }

  /**
   * SUS average per role, one series per day (null = no answers that day).
   * Labels carry n, the people who answered on the latest day: "Facilitador (n = 6)".
   * @param {object} sus result of susByRole
   */
  function chartDataSus(sus) {
    const labels = sus.roles.map((role) => {
      const n = sus.latestDay === null ? 0 : sus.byRole[role][sus.latestDay].count;
      return `${role} (n = ${n})`;
    });
    const series = sus.days.map((day) => ({
      day,
      label: `Día ${day}`,
      values: sus.roles.map((role) => {
        const entry = sus.byRole[role][day];
        return entry.count > 0 ? entry.average : null;
      }),
    }));
    return { labels, series, threshold: sus.threshold, yMin: 0, yMax: 100 };
  }

  /**
   * Axis label of a role on short lines, so it can stay horizontal:
   * "Soporte de implementación (n = 1)" -> ["Soporte de", "implementación", "(n = 1)"].
   * Takes only the label (no width argument), so labels.map(wrapRoleLabel) is safe.
   */
  const ROLE_LABEL_MAX_CHARS = 14;
  function wrapRoleLabel(label) {
    const maxChars = ROLE_LABEL_MAX_CHARS;
    const match = label.match(/^(.*) (\(n = \d+\))$/);
    const role = match ? match[1] : label;
    const lines = [];
    role.split(' ').forEach((word) => {
      const last = lines[lines.length - 1];
      if (last && `${last} ${word}`.length <= maxChars) lines[lines.length - 1] = `${last} ${word}`;
      else lines.push(word);
    });
    return match ? lines.concat(match[2]) : lines;
  }

  const api = {
    wrapRoleLabel,
    chartDataTabulation,
    chartDataSus,
    FOLLOW_UP_HOUR,
    defaultReferenceTime,
    orderExports,
    periodTabulation,
    compareSnapshots,
    buildAlerts,
    SUS_THRESHOLD,
    WHATSAPP_BASELINE,
    WHATSAPP_GOAL_MIN,
    WHATSAPP_GOAL_MAX,
    PILOT_START,
    susScore,
    susByRole,
    hoursByRoleWeek,
    compareRoles,
    whatsappTrend,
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
