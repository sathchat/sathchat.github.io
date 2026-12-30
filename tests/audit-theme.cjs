// Run with: node tests/audit-theme.cjs
const assert = require('node:assert/strict');
const Theme = require('../assets/theme.js');
let count=0;const unique=new Set();
for(let d=new Date(Date.UTC(2026,0,1));d<new Date(Date.UTC(2029,0,1));d.setUTCDate(d.getUTCDate()+1)){
 const day=d.toISOString().slice(0,10);
 for(const s of ['site','nba','letterboxd','jobs','music']) for(const mode of ['light','dark']){
  const t=Theme.generate(s,day,mode);count++;
  const key=s+mode+JSON.stringify(t.palette);assert(!unique.has(key), 'Repeated palette '+day);unique.add(key);
  for(const [a,b,threshold] of Theme.RULES)
   assert(Theme.contrast(t.oklch[a],t.oklch[b])>=threshold-0.00001, `${day} ${s} ${mode} ${a} on ${b}`);
  const buttonFg=t.oklch[mode==='light'?'surface':'paper'];
  assert(Theme.contrast(buttonFg,t.oklch.accent)>=4.5-0.00001, `${day} ${s} ${mode} button`);
 }
}
assert.equal(count,10960);
console.log('PASS',count,'distinct palettes and all declared contrast rules');
