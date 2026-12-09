// parse.test.js - tests for parse.js (works in Node and in the browser).
(function () {
  'use strict';

  const { parseJiraDate } = typeof require !== 'undefined' ? require('../parse.js') : window;

  function expectDate(text, y, mo, d, h, mi, hasTime) {
    const result = parseJiraDate(text);
    assert.ok(result, `"${text}" debería leerse`);
    const dt = result.date;
    assert.equal(dt.getFullYear(), y, `${text} año`);
    assert.equal(dt.getMonth(), mo, `${text} mes`);
    assert.equal(dt.getDate(), d, `${text} día`);
    assert.equal(dt.getHours(), h, `${text} hora`);
    assert.equal(dt.getMinutes(), mi, `${text} minutos`);
    assert.equal(result.hasTime, hasTime, `${text} hasTime`);
  }

  test('parseJiraDate: formato del brief (10/Dec/26 8:30 AM)', () => {
    expectDate('10/Dec/26 8:30 AM', 2026, 11, 10, 8, 30, true);
  });

  test('parseJiraDate: día de un dígito y hora PM (9/Dec/26 2:30 PM)', () => {
    expectDate('9/Dec/26 2:30 PM', 2026, 11, 9, 14, 30, true);
  });

  test('parseJiraDate: 12 AM es medianoche (22/Dec/26 12:01 AM)', () => {
    expectDate('22/Dec/26 12:01 AM', 2026, 11, 22, 0, 1, true);
  });

  test('parseJiraDate: 12 PM es mediodía (14/Dec/26 12:00 PM)', () => {
    expectDate('14/Dec/26 12:00 PM', 2026, 11, 14, 12, 0, true);
  });

  test('parseJiraDate: fecha sin hora (11/Dec/26) queda marcada', () => {
    expectDate('11/Dec/26', 2026, 11, 11, 0, 0, false);
  });

  test('parseJiraDate: tolera espacios alrededor', () => {
    expectDate('  15/Dec/26 6:30 PM ', 2026, 11, 15, 18, 30, true);
  });

  test('parseJiraDate: vacío o inválido devuelve null', () => {
    ['', '   ', 'mañana', '2026-12-10', '10/Dic/26 8:30 AM', '31/Feb/26', '10/Dec/26 13:00 PM', '10/Dec/26 8:61 AM', null, undefined]
      .forEach((text) => assert.equal(parseJiraDate(text), null, `"${text}"`));
  });

  test('parseJiraDate: diferencia exacta de 24 h entre dos fechas', () => {
    const a = parseJiraDate('10/Dec/26 6:30 PM').date;
    const b = parseJiraDate('11/Dec/26 6:30 PM').date;
    assert.equal((b - a) / 3600000, 24, 'horas');
  });
})();
