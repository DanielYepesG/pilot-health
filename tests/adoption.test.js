// adoption.test.js - tests for SUS, maintenance hours and WhatsApp (HU4). Works in Node and in the browser.
(function () {
  'use strict';

  const isNode = typeof require !== 'undefined';
  const P = isNode ? require('../parse.js') : window;
  const M = isNode ? require('../metrics.js') : window;
  const FIXTURES = isNode ? require('./fixtures.js') : window.FIXTURES;

  const load = (name, parser) => parser(P.splitCsv(FIXTURES[name]));
  const loadSus = () => load('sus_respuestas.csv', P.parseSusRows);
  const loadHours = () => load('horas_mantenimiento.csv', P.parseHoursRows);
  const loadWhatsapp = () => load('whatsapp_seguimiento.csv', P.parseWhatsappRows);
  const fixed = (n, d = 2) => (n === null || n === undefined ? String(n) : n.toFixed(d));

  // --- File kind -------------------------------------------------------------

  test('Tipo de archivo: se reconoce por los encabezados', () => {
    const kind = (name) => P.detectFileKind(P.splitCsv(FIXTURES[name])[0]);
    assert.equal(kind('jira_export_2026-12-24.csv'), 'jira', 'Jira');
    assert.equal(kind('sus_respuestas.csv'), 'sus', 'SUS');
    assert.equal(kind('horas_mantenimiento.csv'), 'hours', 'horas');
    assert.equal(kind('whatsapp_seguimiento.csv'), 'whatsapp', 'WhatsApp');
    assert.equal(P.detectFileKind(['a', 'b']), null, 'desconocido');
    assert.equal(P.detectFileKind([' Semana_Inicio ', 'Mensajes_Seguimiento']), 'whatsapp', 'mayúsculas y espacios');
  });

  test('Números decimales: punto o coma', () => {
    assert.equal(P.parseDecimal('6.5'), 6.5, 'punto');
    assert.equal(P.parseDecimal('6,5'), 6.5, 'coma');
    assert.equal(P.parseDecimal(' 4 '), 4, 'entero');
    assert.equal(P.parseDecimal(''), null, 'vacío');
    assert.equal(P.parseDecimal('seis'), null, 'texto');
  });

  // --- SUS -------------------------------------------------------------------

  test('SUS: fórmula estándar (impares − 1, pares 5 − respuesta, × 2,5)', () => {
    assert.equal(M.susScore([5, 2, 5, 1, 4, 2, 4, 2, 4, 2]), 82.5, 'Líder día 7');
    assert.equal(M.susScore([3, 3, 3, 3, 3, 3, 3, 3, 3, 3]), 50, 'todo neutro');
    assert.equal(M.susScore([5, 1, 5, 1, 5, 1, 5, 1, 5, 1]), 100, 'máximo');
    assert.equal(M.susScore([1, 5, 1, 5, 1, 5, 1, 5, 1, 5]), 0, 'mínimo');
  });

  test('SUS: respuestas inválidas dan null', () => {
    assert.equal(M.susScore([5, 2, 5, 1, 4, 2, 4, 2, 4]), null, '9 respuestas');
    assert.equal(M.susScore([6, 2, 5, 1, 4, 2, 4, 2, 4, 2]), null, 'fuera de 1–5');
    assert.equal(M.susScore([null, 2, 5, 1, 4, 2, 4, 2, 4, 2]), null, 'vacía');
    assert.equal(M.susScore([4.5, 2, 5, 1, 4, 2, 4, 2, 4, 2]), null, 'no entera');
  });

  test('SUS: lectura reporta filas incompletas sin romperse', () => {
    const r = P.parseSusRows(P.splitCsv([
      'dia,persona,rol,q1,q2,q3,q4,q5,q6,q7,q8,q9,q10',
      '7,Ana,Analista,5,2,5,1,4,2,4,2,4,2',
      '7,Beto,Analista,5,2,5,1,4,2,4,2,4,',
      '7,Caro,Analista,5,2,5,1,4,2,4,2,4,9',
      'siete,Dani,Analista,5,2,5,1,4,2,4,2,4,2',
    ].join('\n')));
    assert.equal(r.errors.length, 0, 'sin errores de archivo');
    assert.equal(r.records.length, 1, 'solo la fila completa');
    assert.equal(r.records[0].person, 'Ana', 'persona');
    assert.equal(r.issues.map((i) => i.row).join(','), '3,4,5', 'filas con problemas');
  });

  test('SUS: falta una columna → error claro', () => {
    const r = P.parseSusRows(P.splitCsv('dia,persona,q1\n7,Ana,5'));
    assert.equal(r.records.length, 0, 'sin registros');
    assert.ok(r.errors[0].includes('rol'), 'menciona la columna faltante');
  });

  test('SUS real: promedio por rol, día 7 y día 14', () => {
    const r = M.susByRole(loadSus().records);
    assert.equal(r.days.join(','), '7,14', 'días');
    assert.equal(r.latestDay, 14, 'día más reciente');
    assert.equal(r.roles.join('|'),
      'Líder del equipo|Coordinadora Medellín|Analista Bogotá|Soporte de implementación|Facilitador', 'roles');
    assert.equal(r.byRole['Líder del equipo'][7].average, 82.5, 'Líder día 7');
    assert.equal(r.byRole['Líder del equipo'][14].average, 90, 'Líder día 14');
    assert.equal(r.byRole.Facilitador[7].count, 6, 'facilitadores día 7');
    assert.equal(fixed(r.byRole.Facilitador[7].average), '69.17', 'Facilitador día 7');
    assert.equal(r.byRole.Facilitador[7].below, true, 'Facilitador día 7 bajo 70');
    assert.equal(fixed(r.byRole.Facilitador[14].average), '72.08', 'Facilitador día 14');
    assert.equal(r.byRole.Facilitador[14].below, false, 'Facilitador día 14 sobre 70');
    assert.equal(r.overall[7].average, 65.5, 'promedio general día 7');
    assert.equal(r.overall[14].average, 72.75, 'promedio general día 14');
    assert.equal(r.people.length, 20, 'personas × días');
  });

  test('SUS real: roles bajo 70 en el día más reciente', () => {
    const r = M.susByRole(loadSus().records);
    assert.equal(r.belowOnLatest.map((b) => `${b.role} ${b.average}`).join(' | '),
      'Coordinadora Medellín 55 | Analista Bogotá 60', 'roles en rojo el día 14');
  });

  test('SUS: exactamente 70 no queda bajo el umbral', () => {
    // Odd items 4,4,4,4,3 -> 14; even items 2,2,2,2,3 -> 14; 28 x 2.5 = 70.
    const answers = [4, 2, 4, 2, 4, 2, 4, 2, 3, 3];
    assert.equal(M.susScore(answers), 70, 'puntaje 70');
    const r = M.susByRole([{ day: 7, person: 'Ana', role: 'Analista', answers }]);
    assert.equal(r.byRole.Analista[7].below, false, '70 no está en rojo');
    assert.equal(r.belowOnLatest.length, 0, 'sin roles bajo 70');
  });

  // --- Maintenance hours -----------------------------------------------------

  test('Horas: lectura con coma decimal y filas inválidas', () => {
    const r = P.parseHoursRows(P.splitCsv([
      'semana_inicio,rol,horas',
      '2026-12-14,Líder del equipo,"6,5"',
      '2026-12-14,Analista,abc',
      '14/12/2026,Analista,3',
    ].join('\n')));
    assert.equal(r.records.length, 1, 'una fila válida');
    assert.equal(r.records[0].hours, 6.5, 'coma decimal');
    assert.equal(r.records[0].weekKey, '2026-12-14', 'semana');
    assert.equal(r.issues.map((i) => i.row).join(','), '3,4', 'filas con problemas');
  });

  test('Horas real: tabla por rol y semana con totales', () => {
    const r = M.hoursByRoleWeek(loadHours().records);
    assert.equal(r.weeks.join(','), '2026-12-14,2026-12-21', 'semanas');
    assert.equal(r.roles.length, 5, 'roles');
    assert.equal(r.table['Soporte de implementación']['2026-12-14'], 9.6, 'soporte semana 1');
    assert.equal(r.table['Coordinación Chile']['2026-12-21'], 3.6, 'Chile semana 2');
    assert.equal(fixed(r.totalByWeek['2026-12-14'], 1), '25.5', 'total semana 1');
    assert.equal(fixed(r.totalByWeek['2026-12-21'], 1), '20.6', 'total semana 2');
    assert.equal(fixed(r.totalByRole['Líder del equipo'], 1), '11.1', 'total líder');
  });

  test('Horas: rol repetido en la misma semana se suma', () => {
    const r = M.hoursByRoleWeek([
      { weekKey: '2026-12-14', role: 'Analista', hours: 1 },
      { weekKey: '2026-12-14', role: 'Analista', hours: 2.5 },
    ]);
    assert.equal(r.table.Analista['2026-12-14'], 3.5, 'suma');
  });

  test('Roles que no cruzan entre SUS y horas', () => {
    const sus = M.susByRole(loadSus().records);
    const hours = M.hoursByRoleWeek(loadHours().records);
    const r = M.compareRoles(sus.roles, hours.roles);
    assert.equal(r.onlyInSus.join(','), 'Facilitador', 'solo en SUS');
    assert.equal(r.onlyInHours.join(','), 'Coordinación Chile', 'solo en horas');
  });

  // --- WhatsApp --------------------------------------------------------------

  test('WhatsApp: lectura ordena semanas y reporta filas inválidas', () => {
    const r = P.parseWhatsappRows(P.splitCsv([
      'semana_inicio,mensajes_seguimiento,nota',
      '2026-12-21,6,',
      '2026-12-14,9,Primera semana',
      '2026-12-28,,',
    ].join('\n')));
    assert.equal(r.records.map((w) => w.weekKey).join(','), '2026-12-14,2026-12-21', 'orden');
    assert.equal(r.records[0].note, 'Primera semana', 'nota');
    assert.equal(r.issues.map((i) => i.row).join(','), '4', 'fila sin mensajes');
  });

  test('WhatsApp real: tendencia frente a línea base 14 y meta 5–6', () => {
    const r = M.whatsappTrend(loadWhatsapp().records);
    assert.equal(r.baseline, 14, 'línea base');
    assert.equal(`${r.goalMin}-${r.goalMax}`, '5-6', 'meta');
    assert.equal(r.weeks.map((w) => w.messages).join(','), '14,13,9,6', 'mensajes');
    assert.equal(r.weeks.map((w) => w.vsBaseline).join(','), '0,-1,-5,-8', 'frente a la línea base');
    assert.equal(r.weeks.map((w) => w.status).join(','), 'baseline,baseline,above_goal,in_goal', 'estado');
    assert.equal(r.pilotStart, '2026-12-10', 'inicio del piloto');
    assert.equal(r.latest.weekKey, '2026-12-21', 'semana más reciente');
    assert.equal(r.latest.messages, 6, 'mensajes de la última semana');
  });

  test('WhatsApp: estado en los límites de la meta', () => {
    const status = (n) => M.whatsappTrend([{ weekKey: '2026-12-14', messages: n, note: '' }]).latest.status;
    assert.equal(status(7), 'above_goal', '7');
    assert.equal(status(6), 'in_goal', '6');
    assert.equal(status(5), 'in_goal', '5');
    assert.equal(status(4), 'below_goal', '4');
    assert.equal(M.whatsappTrend([]).latest, null, 'sin semanas');
  });

  test('WhatsApp: semanas que empiezan antes del 10-dic son línea base', () => {
    const r = M.whatsappTrend([
      { weekKey: '2026-12-07', messages: 13, note: '' },
      { weekKey: '2026-12-10', messages: 8, note: '' },
    ]);
    assert.equal(r.weeks.map((w) => w.status).join(','), 'baseline,above_goal', '7-dic base, 10-dic piloto');
    assert.equal(r.latest.weekKey, '2026-12-10', 'última semana del piloto');
  });

  test('WhatsApp: solo semanas de línea base → sin semana del piloto para alertar', () => {
    const r = M.whatsappTrend([{ weekKey: '2026-11-30', messages: 14, note: '' }]);
    assert.equal(r.weeks[0].status, 'baseline', 'estado');
    assert.equal(r.latest, null, 'sin semana del piloto');
    assert.equal(M.buildAlerts({ whatsapp: r }).notEvaluated.join(','), 'tabulation,sus,whatsapp', 'no revisada');
  });

  test('SUS real: n por rol y promedio general como contexto', () => {
    const r = M.susByRole(loadSus().records);
    assert.equal(r.roles.map((role) => r.byRole[role][14].count).join(','), '1,1,1,1,6', 'n por rol el día 14');
    assert.equal(r.overall[14].count, 10, 'n general');
    assert.equal(r.overall[14].below, undefined, 'el promedio general no lleva marca de alerta');
  });
})();
