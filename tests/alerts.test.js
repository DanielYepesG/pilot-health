// alerts.test.js - tests for the alerts banner (HU5, first half). Works in Node and in the browser.
(function () {
  'use strict';

  const isNode = typeof require !== 'undefined';
  const P = isNode ? require('../parse.js') : window;
  const M = isNode ? require('../metrics.js') : window;
  const FIXTURES = isNode ? require('./fixtures.js') : window.FIXTURES;

  const tab = (compliant, denominator) => ({
    rate: denominator > 0 ? compliant / denominator : null, compliant, denominator,
  });
  // One person per role and day; `score` / 2.5 = sum. answersFor builds answers with that sum.
  function answersFor(score) {
    let sum = score / 2.5; // 0..40, each item contributes 0..4
    return Array.from({ length: 10 }, (_, i) => {
      const part = Math.min(4, sum);
      sum -= part;
      return i % 2 === 0 ? part + 1 : 5 - part; // odd items: answer - 1; even items: 5 - answer
    });
  }
  const susOf = (rows) => M.susByRole(rows.map(([day, role, score]) => ({
    day, person: `${role} ${day}`, role, answers: answersFor(score),
  })));
  const weeks = (counts) => M.whatsappTrend(counts.map((messages, i) => ({
    weekKey: `2026-12-${String(7 + i * 7).padStart(2, '0')}`, weekStart: new Date(2026, 11, 7 + i * 7), messages, note: '',
  })));
  const metrics = (alerts) => alerts.map((a) => a.metric).join(',');

  test('Alertas: tabulación en 84 % exacto no alerta; por debajo sí', () => {
    assert.equal(M.buildAlerts({ tabulation: tab(21, 25) }).alerts.length, 0, '21/25 = 84 %');
    const r = M.buildAlerts({ tabulation: tab(20, 25) });
    assert.equal(metrics(r.alerts), 'tabulation', '20/25 = 80 %');
    assert.equal(r.alerts[0].value, 0.8, 'valor');
    assert.equal(r.alerts[0].threshold, 0.84, 'umbral');
  });

  test('Alertas: SUS en 70 exacto no alerta; por debajo sí, por rol', () => {
    assert.equal(M.susScore(answersFor(70)), 70, 'ayudante de la prueba');
    assert.equal(M.buildAlerts({ sus: susOf([[14, 'Analista', 70]]) }).alerts.length, 0, '70');
    const r = M.buildAlerts({ sus: susOf([[14, 'Analista', 67.5], [14, 'Líder', 90], [14, 'Soporte', 50]]) });
    assert.equal(r.alerts.map((a) => `${a.role} ${a.value}`).join(' | '), 'Analista 67.5 | Soporte 50', 'roles bajo 70');
    assert.equal(r.alerts[0].day, 14, 'día');
    assert.equal(M.buildAlerts({ sus: susOf([[14, 'Analista', 60], [14, 'Analista', 60]]) }).alerts[0].smallSample, false, 'n = 2');
  });

  test('Alertas: SUS usa solo el día más reciente', () => {
    const r = M.buildAlerts({ sus: susOf([[7, 'Analista', 50], [14, 'Analista', 75]]) });
    assert.equal(r.alerts.length, 0, 'bajo 70 el día 7, sobre 70 el día 14');
  });

  test('Alertas: mensajes en 6 no alertan; 7 sí; solo cuenta la última semana', () => {
    assert.equal(M.buildAlerts({ whatsapp: weeks([14, 9, 6]) }).alerts.length, 0, 'última semana 6');
    const r = M.buildAlerts({ whatsapp: weeks([5, 7]) });
    assert.equal(metrics(r.alerts), 'whatsapp', 'última semana 7');
    assert.equal(r.alerts[0].value, 7, 'valor');
    assert.equal(r.alerts[0].weekKey, '2026-12-14', 'semana');
  });

  test('Alertas: métricas sin datos quedan como no revisadas', () => {
    const r = M.buildAlerts({ tabulation: tab(0, 0), sus: null });
    assert.equal(r.alerts.length, 0, 'sin alertas');
    assert.equal(r.evaluated.join(','), '', 'nada revisado');
    assert.equal(r.notEvaluated.join(','), 'tabulation,sus,whatsapp', 'no revisadas');
    assert.equal(M.buildAlerts({ whatsapp: weeks([]) }).notEvaluated.includes('whatsapp'), true, 'sin semanas');
  });

  test('Alertas: umbrales configurables', () => {
    const r = M.buildAlerts({ tabulation: tab(22, 25) }, { tabulation: 0.9 });
    assert.equal(r.alerts.length, 1, '88 % con umbral 90 %');
  });

  test('Alertas reales: export 24-dic, SUS y WhatsApp', () => {
    const name = 'jira_export_2026-12-24.csv';
    const data = P.normalizeJiraRows(P.splitCsv(FIXTURES[name]), name);
    const r = M.buildAlerts({
      tabulation: M.tabulation24h(data.sessions, data.referenceTime),
      sus: M.susByRole(P.parseSusRows(P.splitCsv(FIXTURES['sus_respuestas.csv'])).records),
      whatsapp: M.whatsappTrend(P.parseWhatsappRows(P.splitCsv(FIXTURES['whatsapp_seguimiento.csv'])).records),
    });
    assert.equal(metrics(r.alerts), 'tabulation,sus,sus', 'alertas');
    assert.equal(r.alerts[0].value.toFixed(3), '0.757', 'tabulación 28/37');
    assert.equal(r.alerts.slice(1).map((a) => `${a.role} ${a.value}`).join(' | '),
      'Coordinadora Medellín 55 | Analista Bogotá 60', 'roles SUS día 14');
    assert.equal(r.alerts.slice(1).map((x) => x.count).join(','), '1,1', 'n = 1 en cada rol con alerta');
    assert.equal(r.alerts.slice(1).every((x) => x.smallSample), true, 'marcadas como muestra de una persona');
    assert.equal(r.evaluated.join(','), 'tabulation,sus,whatsapp', 'todo revisado');
  });

  test('Alertas reales: export 14-dic (88,9 %) no alerta por tabulación', () => {
    const name = 'jira_export_2026-12-14.csv';
    const data = P.normalizeJiraRows(P.splitCsv(FIXTURES[name]), name);
    const r = M.buildAlerts({ tabulation: M.tabulation24h(data.sessions, data.referenceTime) });
    assert.equal(r.alerts.length, 0, 'sin alertas');
    assert.equal(r.evaluated.join(','), 'tabulation', 'revisada');
  });
})();
