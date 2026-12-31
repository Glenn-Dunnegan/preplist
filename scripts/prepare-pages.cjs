const fs = require('node:fs');
const path = require('node:path');

fs.copyFileSync(path.join('dist', 'index.html'), path.join('dist', '404.html'));
