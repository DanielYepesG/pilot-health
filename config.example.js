// config.example.js - template for the local configuration. Fictional keys only: this file is public.
// 1. Copy it as config.local.js (git ignores that name).
// 2. In the copy, write the real Parent keys of Jira and their cities.
// If config.local.js exists, its table replaces the fictional one in parse.js completely.

window.PILOT_HEALTH_CONFIG = {
  parentToCity: {
    'IMP-7': 'Chile',
    'IMP-1': 'Medellín',
    'IMP-5': 'Medellín',
    'IMP-4': 'Bogotá',
  },
};
