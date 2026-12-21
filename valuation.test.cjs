const src=require('node:fs').readFileSync('cloud/ledger.js','utf8')
new Function(src)
const {valuation,historic}=new Function(src.slice(src.indexOf('const money'),src.indexOf('async function request'))+src.slice(src.indexOf('function consolidate'),src.indexOf('function node'))+src.slice(src.indexOf('function valuation'),src.indexOf('function currency'))+';return {valuation,historic}')()
function check(x){if(!x)throw Error('valuation test failed')}
const a={symbol:'A',side:'BUY',entry_price:100,left:4}
const b={...a,left:6,entry_price:120},c={symbol:'C',side:'SELL',left:2,entry_price:30}
let v=valuation([a,b,c],{marks:[{symbol:'A',price:130,prev:128},{symbol:'C',source:'Manual',price:20,prev:25}]})
check(v.net===1260&&v.unreal===200&&v.gross===1340&&v.day===30&&v.covered===2&&v.manual===1)
check(valuation([a],null).rows[0].value===null)
check(valuation([c],{marks:[{symbol:'C',price:0}]}).unreal===60)
check(valuation([a,c],{marks:[{symbol:'A',price:100}]}).pairs===0)
let d={account_name:'First',d:'2026-01-01',total:1,priced:1,net_value:100,daily:2}
let days=[d,{...d,account_name:'Second',daily:null}]
check(historic(days,'')[0].daily===null&&historic(days,'First')[0].value===100)
console.log('valuation tests passed')
const group=new Function(src.slice(src.indexOf('const money'),src.indexOf('async function request'))+src.slice(src.indexOf('const sum='),src.indexOf('function write('))+src.slice(src.indexOf('function groupLots'),src.indexOf('function indiaTime('))+';return groupLots')()
let merged=group([{...a,cost:400,currency:'USD',value:500,pnl:100,move:2},{...b,cost:720,currency:'USD',value:750,pnl:30,move:3},{...a,cost:400,currency:'INR',value:500,pnl:100,move:2}])
check(merged.length===2&&merged[0].entry_price===112&&merged[0].pnl===130&&merged[0].move===5)
