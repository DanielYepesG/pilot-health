// charts.test.js - tests for the chart data functions (HU4, HU5). The charts only draw what these return.
(function () {
  'use strict';

  const isNode = typeof require !== 'undefined';
  const P = isNode ? require('../parse.js') : window;
  const M = isNode ? require('../metrics.js') : window;
  const FIXTURES = isNode ? require('./fixtures.js') : window.FIXTURES;

  function snapshot(name) {
    const data = P.normalizeJiraRows(P.splitCsv(FIXTURES[name]), name);
    return {
      fileName: name,
      exportDate: data.exportDate,
      sessions: data.sessions,
      reference: M.defaultReferenceTime(data.exportDate, data.referenceTime).time,
    };
  }
  const loadSus = () => M.susByRole(P.parseSusRows(P.splitCsv(FIXTURES['sus_respuestas.csv'])).records);

  test('Gráfico tabulación: un punto por export, en %, con línea base 84', () => {
    const r = M.chartDataTabulation(['14', '17', '21', '24'].map((d) => snapshot(`jira_export_2026-12-${d}.csv`)));
    assert.equal(r.points.map((p) => p.value.toFixed(1)).join(','), '88.9,93.3,76.9,75.7', 'valores');
    assert.equal(r.points.map((p) => `${p.compliant}/${p.denominator}`).join(','), '8/9,14/15,20/26,28/37', 'cumplidas/medibles');
    assert.equal(r.points[3].fileName, 'jira_export_2026-12-24.csv', 'export');
    assert.equal(r.baseline, 84, 'línea base');
    assert.equal(`${r.yMin}-${r.yMax}`, '0-100', 'eje Y');
  });

  test('Gráfico tabulación: export sin sesiones medibles deja un hueco (null)', () => {
    const r = M.chartDataTabulation([{ fileName: 'vacio.csv', exportDate: null, sessions: [], reference: new Date(2026, 11, 10, 9) }]);
    assert.equal(r.points[0].value, null, 'sin valor');
    assert.equal(M.chartDataTabulation([]).points.length, 0, 'sin exports');
  });

  test('Gráfico SUS: etiquetas con n, una serie por día y umbral 70', () => {
    const r = M.chartDataSus(loadSus());
    assert.equal(r.labels.join(' | '), 'Líder del equipo (n = 1) | Coordinadora Medellín (n = 1) | Analista Bogotá (n = 1) | '
      + 'Soporte de implementación (n = 1) | Facilitador (n = 6)', 'etiquetas');
    assert.equal(r.series.map((s) => s.label).join(','), 'Día 7,Día 14', 'series');
    assert.equal(r.series[0].values.map((v) => v.toFixed(1)).join(','), '82.5,52.5,50.0,55.0,69.2', 'día 7');
    assert.equal(r.series[1].values.map((v) => v.toFixed(1)).join(','), '90.0,55.0,60.0,90.0,72.1', 'día 14');
    assert.equal(r.threshold, 70, 'umbral');
    assert.equal(`${r.yMin}-${r.yMax}`, '0-100', 'eje Y');
  });

  test('Gráfico SUS: con un solo día, una sola serie', () => {
    const records = P.parseSusRows(P.splitCsv(FIXTURES['sus_respuestas.csv'])).records.filter((r) => r.day === 7);
    const r = M.chartDataSus(M.susByRole(records));
    assert.equal(r.series.length, 1, 'una serie');
    assert.equal(r.series[0].label, 'Día 7', 'día 7');
    assert.equal(r.labels[4], 'Facilitador (n = 6)', 'n del único día');
  });

  test('Etiqueta de rol: líneas cortas, también usada directo en map()', () => {
    const labels = ['Líder del equipo (n = 1)', 'Soporte de implementación (n = 1)', 'Facilitador (n = 6)'];
    const expected = 'Líder del/equipo/(n = 1) | Soporte de/implementación/(n = 1) | Facilitador/(n = 6)';
    // map() passes the index as the second argument: it must not change the result.
    assert.equal(labels.map(M.wrapRoleLabel).map((l) => l.join('/')).join(' | '), expected, 'con map directo');
    assert.equal(labels.map((l) => M.wrapRoleLabel(l)).map((l) => l.join('/')).join(' | '), expected, 'una por una');
    assert.equal(M.wrapRoleLabel('Sin n').join('/'), 'Sin n', 'sin (n = ...)');
  });

  test('Gráfico SUS: rol sin respuestas en un día deja un hueco (null)', () => {
    const answers = [5, 1, 5, 1, 5, 1, 5, 1, 5, 1];
    const r = M.chartDataSus(M.susByRole([
      { day: 7, person: 'Ana', role: 'Analista', answers },
      { day: 14, person: 'Beto', role: 'Líder', answers },
    ]));
    assert.equal(r.series[0].values.join(','), '100,', 'Líder sin día 7');
    assert.equal(r.labels.join(' | '), 'Analista (n = 0) | Líder (n = 1)', 'n del día más reciente');
  });
})();
