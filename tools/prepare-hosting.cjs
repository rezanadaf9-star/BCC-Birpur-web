'use strict';

const fs = require('node:fs');
const path = require('node:path');
const publicFiles = require('./hosting-files.json');

const root = path.resolve(__dirname, '..');
const destination = path.join(root, 'hosting-dist');
const realRoot = fs.realpathSync(root);

fs.rmSync(destination, { recursive: true, force: true });
fs.mkdirSync(destination);
for (const file of publicFiles) {
    const source = path.join(root, file);
    const target = path.join(destination, file);
    if (!fs.realpathSync(source).startsWith(realRoot + path.sep)
        || !target.startsWith(destination + path.sep)
        || !fs.lstatSync(source).isFile()) {
        throw new Error('Invalid Hosting path: ' + file);
    }
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(source, target);
}
console.log(`Prepared ${publicFiles.length} Hosting assets in hosting-dist.`);
