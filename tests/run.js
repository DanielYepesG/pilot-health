// run.js - runs every tests/*.test.js file with Node: `node tests/run.js`.
'use strict';

const fs = require('fs');
const path = require('path');

require('./harness.js');

const testFiles = fs.readdirSync(__dirname).filter((f) => f.endsWith('.test.js')).sort();
testFiles.forEach((file) => require(path.join(__dirname, file)));

globalThis.runAll().then((results) => {
  results.forEach((r) => {
    console.log(`${r.passed ? 'OK   ' : 'FALLA'} ${r.name}${r.passed ? '' : `\n      ${r.error}`}`);
  });

  const failed = results.filter((r) => !r.passed).length;
  console.log(`\n${results.length - failed} de ${results.length} pruebas pasaron.`);
  process.exitCode = failed > 0 ? 1 : 0;
});
