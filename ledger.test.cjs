const assert=require('node:assert/strict')
const fs=require('node:fs')
const script=fs.readFileSync('pro.html','utf8').split('<script>').pop().split('</script>')[0]
new Function(script)
const split=new Function(script.slice(script.indexOf('function splitTrade'),script.indexOf('let selectedLot'))+';return splitTrade')()
let r=['Demo','2026-01-01','TEST','', 'BUY',100,200,215,20000,21500,0,1500,'Open','']
const exit=(row,q,p,d='2026-02-01')=>split(row,q,p,d,10,'2026-03-01')
let [left,sold]=exit(r,40,220)
assert.equal(left[5],60);assert.equal(left[11],900);assert.equal(sold[10],790);assert.equal(sold[14],'2026-02-01')
assert.equal(r[5],100);assert.equal(exit(left,60,190)[0][10],-610)
assert.throws(()=>exit(left,61,220));assert.throws(()=>exit(sold,1,220));assert.throws(()=>exit(r,1,200,'2025-12-01'))
assert.throws(()=>exit(r,1,200,'2027-01-01'));assert.throws(()=>exit(r,0,200))
r[4]='SELL';r[5]=-100;assert.equal(exit(r,100,190)[0][10],990)
console.log('Ledger checks passed')