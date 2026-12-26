'use strict';
const fs = require('node:fs');
const source = path=>fs.readFileSync(__dirname+'/src/'+path,'utf8').replace(/\r\n/g,'\n');
const page = source('page.html')
  .replace('/* ENGINE */',()=>source('compare.js'))
  .replace('/* INTERFACE */',()=>source('ui.js'));
fs.writeFileSync(__dirname+'/index.html',page);
