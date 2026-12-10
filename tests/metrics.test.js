// metrics.test.js - tests for metrics.js (works in Node and in the browser).
(function () {
  'use strict';

  const isNode = typeof require !== 'undefined';
  const { normalizeJiraRows, splitCsv } = isNode ? require('../parse.js') : window;
  const { tabulation24h, classifyTabulation, classifyReason, checkReferenceTime, TAB } = isNode ? require('../metrics.js') : window;
  const FIXTURES = isNode ? require('./fixtures.js') : window.FIXTURES;

  const REALIZED = new Date(2026, 11, 10, 18, 0);
  const plusHours = (h) => new Date(REALIZED.getTime() + h * 3600000);
  const REFERENCE = plusHours(48);

  function session(key, overrides) {
    return Object.assign({
      key, city: 'Chile', status: 'Tabulada', realizedAt: REALIZED, tabulatedAt: plusHours(10),
      labels: [], reason: '', isDuplicate: false, incompleteTimes: [],
    }, overrides);
  }
  const category = (s, ref = REFERENCE) => classifyTabulation(s, ref).category;

  test('Tabulación: exactamente 24 h cumple, 24 h + 1 min no', () => {
    assert.equal(category(session('A', { tabulatedAt: plusHours(24) })), TAB.COMPLIANT, '24 h');
    assert.equal(category(session('B', { tabulatedAt: plusHours(24 + 1 / 60) })), TAB.LATE, '24 h + 1 min');
  });

  test('Tabulación: duplicadas y canceladas quedan fuera aunque tengan horas', () => {
    assert.equal(category(session('A', { isDuplicate: true, status: 'Cancelada' })), TAB.DUPLICATE, 'duplicada');
    assert.equal(category(session('B', { status: 'Cancelada', labels: ['excepcion-conectividad'] })), TAB.CANCELLED, 'cancelada con excepción');
  });

  test('Tabulación: excepción va aparte y gana sobre devuelta', () => {
    assert.equal(category(session('A', { labels: ['excepcion-conectividad'], tabulatedAt: plusHours(30) })), TAB.EXCEPTION, 'excepción');
    assert.equal(category(session('B', { labels: ['excepcion-conectividad'], reason: 'Archivo sin codificación' })), TAB.EXCEPTION, 'excepción + devuelta');
  });

  test('Tabulación: devueltas por estado o por motivo van aparte', () => {
    assert.equal(category(session('A', { status: 'En corrección' })), TAB.RETURNED, 'En corrección');
    assert.equal(category(session('B', { status: 'Validada', reason: 'Faltan filas de la sesión' })), TAB.RETURNED, 'motivo de devolución');
    assert.equal(category(session('C', { status: 'Validada', reason: 'Cliente movió la fecha' })), TAB.COMPLIANT, 'reprogramada y luego hecha sí cuenta');
  });

  test('Tabulación: sin tabular, vencida si pasaron más de 24 h desde la Hora realizada', () => {
    const pending = session('A', { status: 'Realizada', tabulatedAt: null });
    assert.equal(category(pending, plusHours(24)), TAB.PENDING, '24 h: en plazo');
    assert.equal(category(pending, plusHours(25)), TAB.OVERDUE, '25 h: vencida');
    assert.equal(category(pending, null), TAB.PENDING, 'sin referencia: en plazo');
  });

  test('Tabulación: sin Hora realizada o con hora incompleta queda fuera', () => {
    assert.equal(category(session('A', { status: 'Programada', realizedAt: null, tabulatedAt: null })), TAB.NOT_REALIZED, 'programada');
    assert.equal(category(session('B', { realizedAt: null, incompleteTimes: ['realizedAt'] })), TAB.INCOMPLETE, 'realizada sin hora');
    assert.equal(category(session('C', { tabulatedAt: null, incompleteTimes: ['tabulatedAt'] })), TAB.INCOMPLETE, 'tabulación sin hora');
  });

  test('Tabulación: porcentaje = cumplidas / (cumplidas + tarde + vencidas)', () => {
    const r = tabulation24h([
      session('A'), session('B'), session('C', { tabulatedAt: plusHours(30) }),
      session('D', { status: 'Realizada', tabulatedAt: null }), // overdue at REFERENCE (48 h)
      session('E', { status: 'Cancelada' }),
      session('F', { labels: ['excepcion-conectividad'], tabulatedAt: plusHours(20) }),
    ], REFERENCE);
    assert.equal(r.compliant, 2, 'cumplidas');
    assert.equal(r.late, 1, 'tarde');
    assert.equal(r.overdue, 1, 'vencidas');
    assert.equal(r.denominator, 4, 'denominador');
    assert.equal(r.rate, 0.5, 'porcentaje');
    assert.equal(r.belowBaseline, true, 'bajo la línea base');
    assert.equal(r.exceptions.total, 1, 'excepciones');
    assert.equal(r.exceptions.within24h, 1, 'excepciones en 24 h');
  });

  test('Tabulación: sin sesiones medibles el porcentaje es null', () => {
    const r = tabulation24h([session('A', { status: 'Cancelada' })], REFERENCE);
    assert.equal(r.rate, null, 'rate');
    assert.equal(r.belowBaseline, null, 'belowBaseline');
  });

  test('Motivos: catálogo y sin clasificar', () => {
    assert.equal(classifyReason('Cierre de la sede'), 'cancelled', 'cancelación');
    assert.equal(classifyReason('Cambio de turno en la estación'), 'rescheduled', 'reprogramación');
    assert.equal(classifyReason('Archivo sin codificación'), 'returned', 'devolución');
    assert.equal(classifyReason('Otra cosa'), 'unclassified', 'sin clasificar');
    assert.equal(classifyReason(''), null, 'vacío');
  });

  function load24() {
    const name = 'jira_export_2026-12-24.csv';
    return normalizeJiraRows(splitCsv(FIXTURES[name]), name);
  }

  test('Tabulación real 24-dic: 28 / 37 = 75,7 % con el desglose acordado', () => {
    const data = load24();
    const r = tabulation24h(data.sessions, data.referenceTime);
    const keys = (c) => r.keysByCategory[c].join(',');
    assert.equal(r.compliant, 28, 'cumplidas');
    assert.equal(r.late, 8, 'incumplidas');
    assert.equal(r.overdue, 1, 'pendientes vencidas');
    assert.equal(keys(TAB.OVERDUE), 'IMP-150', 'vencida');
    assert.equal(r.denominator, 37, 'denominador');
    assert.equal(r.rate.toFixed(3), '0.757', 'porcentaje');
    assert.equal(keys(TAB.LATE), 'IMP-109,IMP-121,IMP-123,IMP-126,IMP-129,IMP-131,IMP-135,IMP-142', 'incumplidas');
    assert.equal(keys(TAB.PENDING), 'IMP-143,IMP-145', 'pendientes en plazo');
    assert.equal(keys(TAB.EXCEPTION), 'IMP-108,IMP-116', 'excepciones');
    assert.equal(keys(TAB.RETURNED), 'IMP-111,IMP-117', 'devueltas');
    assert.equal(keys(TAB.CANCELLED), 'IMP-110,IMP-114,IMP-125', 'canceladas');
    assert.equal(keys(TAB.DUPLICATE), 'IMP-148,IMP-149', 'duplicadas');
    assert.equal(keys(TAB.NOT_REALIZED), 'IMP-146,IMP-147', 'sin realizar');
    assert.equal(r.counts[TAB.INCOMPLETE], 0, 'incompletas');
    assert.equal(r.exceptions.within24h, 0, 'excepciones en 24 h');
  });

  test('Referencia: no puede ser anterior al último Updated', () => {
    const latest = new Date(2026, 11, 24, 6, 50);
    assert.equal(checkReferenceTime(new Date(2026, 11, 24, 6, 50), latest).valid, true, 'igual al último Updated');
    assert.equal(checkReferenceTime(new Date(2026, 11, 24, 18, 0), latest).valid, true, 'posterior');
    assert.equal(checkReferenceTime(new Date(2026, 11, 24, 6, 49), latest).reason, 'before_latest_update', 'un minuto antes');
    assert.equal(checkReferenceTime(null, latest).reason, 'invalid', 'vacía');
    assert.equal(checkReferenceTime(new Date('x'), latest).reason, 'invalid', 'inválida');
    assert.equal(checkReferenceTime(new Date(2020, 0, 1), null).valid, true, 'sin Updated en el archivo');
  });

  test('Tabulación real 24-dic: referencia 24-dic 6:00 PM no cambia el desglose', () => {
    const data = load24();
    // IMP-143 (realized 23/Dec 6:30 PM) and IMP-145 (7:30 PM) are still under 24 h at 6:00 PM.
    const r = tabulation24h(data.sessions, new Date(2026, 11, 24, 18, 0));
    assert.equal(r.keysByCategory[TAB.OVERDUE].join(','), 'IMP-150', 'vencidas');
    assert.equal(r.keysByCategory[TAB.PENDING].join(','), 'IMP-143,IMP-145', 'en plazo');
    assert.equal(r.rate.toFixed(3), '0.757', '28 / 37');
  });

  test('Tabulación real 24-dic: referencia 24-dic 8:00 PM vence IMP-143 e IMP-145', () => {
    const data = load24();
    const r = tabulation24h(data.sessions, new Date(2026, 11, 24, 20, 0));
    assert.equal(r.keysByCategory[TAB.OVERDUE].join(','), 'IMP-143,IMP-145,IMP-150', 'vencidas');
    assert.equal(r.keysByCategory[TAB.PENDING].length, 0, 'en plazo');
    assert.equal(r.denominator, 39, 'denominador');
    assert.equal(r.rate.toFixed(3), '0.718', '28 / 39');
  });

  test('Tabulación: cada tarjeta clasificada trae sede y estado', () => {
    const item = load24().sessions.find((s) => s.key === 'IMP-150');
    const r = classifyTabulation(item, new Date(2026, 11, 24, 6, 50));
    assert.equal(r.site, 'Estación Norte', 'sede');
    assert.equal(r.status, 'Realizada', 'estado');
    assert.equal(r.hours.toFixed(1), '37.8', 'horas sin tabular');
  });
})();
