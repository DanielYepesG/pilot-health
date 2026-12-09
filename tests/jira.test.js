// jira.test.js - tests for normalizeJiraRows (works in Node and in the browser).
(function () {
  'use strict';

  const isNode = typeof require !== 'undefined';
  const { normalizeJiraRows } = isNode ? require('../parse.js') : window;
  const { splitCsv } = isNode ? require('./csv.js') : window;
  const FIXTURES = isNode ? require('./fixtures.js') : window.FIXTURES;

  const HEADER = '﻿Summary,Issue key,Issue id,Issue Type,Status,Assignee,Reporter,Created,Updated,Parent,'
    + 'Custom field (Fecha de sesión),Custom field (Hora realizada),Custom field (Hora tabulación),'
    + 'Custom field (Hora validación),Custom field (Enlace datos Drive),Custom field (Motivo del cambio),Labels,Labels';

  const MINI = [
    HEADER,
    'Cliente Energía – Sede Central – 2026-12-11 – S1,IMP-1001,1001,Sesión,Validada,F1,R1,8/Dec/26 2:00 PM,15/Dec/26 5:53 AM,IMP-1,11/Dec/26 3:00 PM,11/Dec/26 6:00 PM,12/Dec/26 8:25 AM,15/Dec/26 5:53 AM,,,no-programada,excepcion-conectividad',
    'X – Sede – 2026-12-11 – S2,IMP-1002,1002,Sesión,Validada,F1,R1,8/Dec/26 2:00 PM,9/Dec/26 2:00 PM,IMP-4,11/Dec/26,11/Dec/26,12/Dec/26 8:25 AM,,,,,',
    'X – Sede – 2026-12-11 – S3,IMP-1003,1003,Sesión,Cancelada,F1,R1,8/Dec/26 2:00 PM,8/Dec/26 3:00 PM,IMP-99,11/Dec/26 3:00 PM,,,,,Tarjeta duplicada,duplicada,',
    'X – Sede – 2026-12-11 – S4,IMP-1004,1004,Sesión,Volando,F1,R1,mañana,8/Dec/26 3:00 PM,IMP-7,11/Dec/26 3:00 PM,,,,,,,',
    '"Informe, con coma",IMP-2001,2001,Informe,En análisis,A1,R1,9/Dec/26 3:00 PM,20/Dec/26 3:00 PM,IMP-4,,,,,,,,',
    'Épica,IMP-3001,3001,Epic,Abierta,A1,R1,9/Dec/26 3:00 PM,9/Dec/26 3:00 PM,,,,,,,,,',
    '',
  ].join('\r\n');

  function issuesFor(result, key) {
    return result.issues.filter((i) => i.key === key).map((i) => i.reason).join(' | ');
  }

  test('Jira mini: BOM, columnas Custom field y dos columnas Labels', () => {
    const r = normalizeJiraRows(splitCsv(MINI), 'jira_export_2026-12-14.csv');
    assert.equal(r.errors.length, 0, 'errores');
    assert.equal(r.sessions.length, 4, 'sesiones');
    assert.equal(r.reports.length, 1, 'informes');
    const s = r.sessions[0];
    assert.equal(s.labels.join(','), 'no-programada,excepcion-conectividad', 'labels unidas');
    assert.equal(s.city, 'Medellín', 'ciudad');
    assert.equal(s.site, 'Sede Central', 'sede');
    assert.equal(s.realizedAt.getHours(), 18, 'hora realizada');
    assert.ok(r.notices.some((n) => n.includes('Labels aparece 2 veces')), 'aviso Labels');
  });

  test('Jira mini: fecha del export y referencia', () => {
    const r = normalizeJiraRows(splitCsv(MINI), 'jira_export_2026-12-14.csv');
    assert.equal(r.exportDate.getDate(), 14, 'día del export');
    assert.equal(r.referenceTime.getDate(), 20, 'referencia = Updated más reciente');
  });

  test('Jira mini: filas con problemas se listan con motivo, sin romper', () => {
    const r = normalizeJiraRows(splitCsv(MINI), 'export.csv');
    assert.ok(issuesFor(r, 'IMP-1002').includes('Fecha de sesión sin hora'), 'fecha sin hora');
    assert.ok(issuesFor(r, 'IMP-1002').includes('Hora realizada sin hora'), 'realizada sin hora');
    const s2 = r.sessions.find((s) => s.key === 'IMP-1002');
    assert.equal(s2.realizedAt, null, 'realizada sin hora no se usa');
    assert.equal(s2.incompleteTimes.join(','), 'realizedAt', 'incompleteTimes');
    assert.ok(issuesFor(r, 'IMP-1003').includes('duplicada'), 'duplicada');
    assert.ok(issuesFor(r, 'IMP-1003').includes('sin ciudad'), 'parent sin ciudad');
    assert.equal(r.sessions.find((s) => s.key === 'IMP-1003').city, 'Sin ciudad', 'Sin ciudad');
    assert.ok(issuesFor(r, 'IMP-1004').includes('Created ilegible'), 'fecha ilegible');
    assert.ok(issuesFor(r, 'IMP-1004').includes('Estado de sesión desconocido'), 'estado desconocido');
    assert.ok(issuesFor(r, 'IMP-3001').includes('Tipo de tarjeta desconocido'), 'tipo desconocido');
    assert.ok(r.notices.some((n) => n.includes('no trae la fecha')), 'aviso sin fecha');
  });

  test('Jira: archivo vacío o que no es de Jira da error claro', () => {
    assert.ok(normalizeJiraRows([], 'x.csv').errors[0].includes('vacío'), 'vacío');
    const r = normalizeJiraRows(splitCsv('semana_inicio,rol,horas\n2026-12-14,Líder,6.5'), 'horas.csv');
    assert.ok(r.errors[0].includes('No parece un export de Jira'), 'otro archivo');
    assert.equal(r.sessions.length, 0, 'sin sesiones');
  });

  test('Jira real 24-dic: conteos y casos raros', () => {
    const r = normalizeJiraRows(splitCsv(FIXTURES['jira_export_2026-12-24.csv']), 'jira_export_2026-12-24.csv');
    assert.equal(r.errors.length, 0, 'errores');
    assert.equal(r.sessions.length, 49, 'tarjetas de sesión');
    assert.equal(r.reports.length, 4, 'informes');
    assert.equal(r.sessions.filter((s) => s.isDuplicate).map((s) => s.key).join(','), 'IMP-148,IMP-149', 'duplicadas');
    assert.equal(r.sessions.find((s) => s.key === 'IMP-110').labels.join(','), 'no-programada,excepcion-conectividad', 'IMP-110');
    assert.ok(issuesFor(r, 'IMP-107').includes('Fecha de sesión sin hora'), 'IMP-107 sin hora');
    assert.ok(issuesFor(r, 'IMP-118').includes('Fecha de sesión sin hora'), 'IMP-118 sin hora');
    assert.ok(issuesFor(r, 'IMP-110').includes('Created es posterior a Updated'), 'IMP-110 Created > Updated');
    assert.equal(r.sessions.filter((s) => s.city === 'Sin ciudad').length, 0, 'todas con ciudad');
    assert.equal(r.referenceTime.getDate(), 24, 'referencia día');
    assert.equal(r.referenceTime.getHours(), 6, 'referencia hora');
    assert.equal(r.referenceTime.getMinutes(), 50, 'referencia minutos');
    const keysWithIssues = [...new Set(r.issues.map((i) => i.key))].sort().join(',');
    assert.equal(keysWithIssues, 'IMP-107,IMP-110,IMP-118,IMP-148,IMP-149', 'solo estas filas con problemas');
  });

  test('Jira reales: los 4 exports se leen sin errores', () => {
    ['2026-12-14', '2026-12-17', '2026-12-21', '2026-12-24'].forEach((d) => {
      const name = `jira_export_${d}.csv`;
      const r = normalizeJiraRows(splitCsv(FIXTURES[name]), name);
      assert.equal(r.errors.length, 0, `${name} errores`);
      assert.equal(r.reports.length, 4, `${name} informes`);
      assert.ok(r.sessions.length > 0, `${name} sesiones`);
    });
  });
})();
