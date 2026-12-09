// csv.js - minimal CSV splitter for the tests only (the app uses PapaParse).
// Handles quoted fields, escaped quotes ("") and CRLF line endings.
(function (root) {
  'use strict';

  function splitCsv(text) {
    const rows = [];
    let row = [];
    let field = '';
    let inQuotes = false;

    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inQuotes) {
        if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
        else if (ch === '"') inQuotes = false;
        else field += ch;
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(field); field = '';
      } else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(field); rows.push(row); row = []; field = '';
      } else {
        field += ch;
      }
    }
    if (field !== '' || row.length > 0) { row.push(field); rows.push(row); }
    return rows;
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { splitCsv };
  else root.splitCsv = splitCsv;
})(typeof window !== 'undefined' ? window : this);
