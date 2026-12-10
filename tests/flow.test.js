// flow.test.js - tests for the flow metrics in metrics.js (HU3). Works in Node and in the browser.
(function () {
  'use strict';

  const isNode = typeof require !== 'undefined';
  const { normalizeJiraRows, splitCsv } = isNode ? require('../parse.js') : window;
  const { sessionsByCityStatus, flowEvents, validationMedianHours, median } = isNode ? require('../metrics.js') : window;
  const FIXTURES = isNode ? require('./fixtures.js') : window.FIXTURES;

  const TAB = new Date(2026, 11, 11, 10, 0);
  const plusHours = (h) => new Date(TAB.getTime() + h * 3600000);

  function session(key, overrides) {
    return Object.assign({
      key, city: 'Chile', site: 'Sede', status: 'Validada', tabulatedAt: TAB, validatedAt: plusHours(10),
      labels: [], reason: '', isDuplicate: false,
    }, overrides);
  }

  function load24() {
    const name = 'jira_export_2026-12-24.csv';
    return normalizeJiraRows(splitCsv(FIXTURES[name]), name);
  }

  test('Mediana: impar, par y vacía', () => {
    assert.equal(median([5, 1, 3]), 3, 'impar');
    assert.equal(median([4, 1, 3, 2]), 2.5, 'par');
    assert.equal(median([]), null, 'vacía');
  });

  test('Validación: excluye devueltas por estado o por motivo y las cuenta aparte', () => {
    const r = validationMedianHours([
      session('A', { validatedAt: plusHours(2) }),
      session('B', { validatedAt: plusHours(6) }),
      session('C', { validatedAt: plusHours(30) }),
      session('D', { reason: 'Faltan filas de la sesión', validatedAt: plusHours(1) }),
      session('E', { status: 'En corrección', validatedAt: plusHours(1) }),
      session('F', { status: 'Tabulada', validatedAt: null }),
      session('G', { isDuplicate: true, status: 'Cancelada' }),
      session('H', { reason: 'Cambio de turno en la estación', validatedAt: plusHours(8) }),
    ]);
    assert.equal(r.count, 4, 'sesiones en el cálculo');
    assert.equal(r.median, 7, 'mediana de 2, 6, 8, 30');
    assert.equal(r.returned.count, 2, 'devueltas aparte');
    assert.equal(r.returned.items.map((i) => i.key).join(','), 'D,E', 'claves devueltas');
  });

  test('Validación: una validación anterior a la tabulación se lista como inválida', () => {
    const r = validationMedianHours([session('A', { validatedAt: plusHours(-1) }), session('B')]);
    assert.equal(r.count, 1, 'solo la válida');
    assert.equal(r.invalid.map((i) => i.key).join(','), 'A', 'inválida');
  });

  test('Flujo: devueltas, reprogramadas y canceladas por motivo; duplicadas fuera', () => {
    const r = flowEvents([
      session('A', { status: 'En corrección', reason: 'Archivo sin codificación' }),
      session('B', { reason: 'Archivo sin codificación', city: 'Bogotá' }),
      session('C', { status: 'Reprogramada', reason: 'Cliente movió la fecha' }),
      session('D', { reason: 'Cambio de turno en la estación' }),
      session('E', { status: 'Cancelada', reason: 'Cierre de la sede' }),
      session('F', { status: 'Cancelada', reason: 'Tarjeta duplicada', isDuplicate: true }),
      session('G', { reason: 'Motivo nuevo' }),
    ]);
    assert.equal(r.returned.total, 2, 'devueltas');
    assert.equal(r.returned.byCity.Bogotá, 1, 'devueltas en Bogotá');
    assert.equal(r.returned.reasons[0].reason, 'Archivo sin codificación', 'motivo principal');
    assert.equal(r.returned.reasons[0].count, 2, 'conteo del motivo');
    assert.equal(r.rescheduled.total, 2, 'reprogramadas (estado o motivo)');
    assert.equal(r.cancelled.total, 1, 'canceladas sin duplicadas');
    assert.equal(r.unclassified.map((i) => i.key).join(','), 'G', 'sin clasificar');
  });

  test('Sesiones por ciudad y estado: duplicadas fuera, no-programadas aparte', () => {
    const r = sessionsByCityStatus([
      session('A'), session('B', { city: 'Bogotá', status: 'Programada' }),
      session('C', { labels: ['no-programada'] }),
      session('D', { isDuplicate: true, status: 'Cancelada' }),
    ]);
    assert.equal(r.total, 3, 'total');
    assert.equal(r.duplicates, 1, 'duplicadas');
    assert.equal(r.cities.join(','), 'Bogotá,Chile', 'ciudades');
    assert.equal(r.table.Chile.Validada, 2, 'Chile validadas');
    assert.equal(r.unscheduled.total, 1, 'no programadas');
  });

  test('Flujo real 24-dic: conteos por ciudad y estado', () => {
    const r = sessionsByCityStatus(load24().sessions);
    assert.equal(r.total, 48, 'sesiones sin duplicadas');
    assert.equal(r.duplicates, 2, 'duplicadas');
    assert.equal(r.byCity.Chile, 43, 'Chile');
    assert.equal(r.byCity.Medellín, 3, 'Medellín');
    assert.equal(r.byCity.Bogotá, 2, 'Bogotá');
    assert.equal(r.byStatus.Validada, 37, 'validadas');
    assert.equal(r.unscheduled.items.map((i) => i.key).join(','), 'IMP-102,IMP-110,IMP-113,IMP-120', 'no programadas');
  });

  test('Flujo real 24-dic: devoluciones, reprogramaciones y cancelaciones', () => {
    const r = flowEvents(load24().sessions);
    const keys = (kind) => r[kind].items.map((i) => i.key).join(',');
    assert.equal(keys('returned'), 'IMP-108,IMP-111,IMP-117', 'devueltas');
    assert.equal(keys('rescheduled'), 'IMP-109,IMP-130,IMP-133,IMP-146', 'reprogramadas');
    assert.equal(keys('cancelled'), 'IMP-110,IMP-114,IMP-125', 'canceladas');
    assert.equal(r.rescheduled.reasons[0].reason, 'Cambio de turno en la estación', 'motivo principal reprogramación');
    assert.equal(r.unclassified.length, 0, 'sin clasificar');
  });

  test('Validación real 24-dic: mediana 14,68 h con 34 sesiones, 3 devueltas aparte', () => {
    const r = validationMedianHours(load24().sessions);
    assert.equal(r.count, 34, 'sesiones en el cálculo');
    assert.equal(r.median.toFixed(2), '14.68', 'mediana');
    assert.equal(r.returned.items.map((i) => i.key).join(','), 'IMP-108,IMP-111,IMP-117', 'devueltas');
    assert.equal(r.invalid.length, 0, 'inválidas');
    assert.equal(r.items[16].key, 'IMP-118', 'posición 17');
    assert.equal(r.items[17].key, 'IMP-121', 'posición 18');
  });
})();
