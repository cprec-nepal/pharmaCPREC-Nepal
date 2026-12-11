const fs = require('fs'), vm = require('vm'), assert = require('assert');
const code = fs.readFileSync('StudySets.gs', 'utf8');
const context = vm.createContext({});
assert.strictEqual('window' in context, false);
vm.runInContext(code, context, {filename:'StudySets.gs'});
assert.ok(Array.isArray(context.STUDY_SETS_DATA_) && context.STUDY_SETS_DATA_.length > 400);
assert.ok(context.STUDY_SETS_DATA_.some(q => /effective HIV vaccine/.test(q.q)));
assert.strictEqual('window' in context, false, 'server data must not create or require a browser window');
console.log('StudySets.gs loads without browser globals; data available to Apps Script');
