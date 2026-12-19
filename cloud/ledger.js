'use strict'
const $=id=>document.getElementById(id),api='https://ekypjcfytzyglaohniqb.supabase.co',key='sb_publishable_n8vlYQaddztNp_F1cVfDuQ_pSxmOI4A'
let token='',lots=[],sales=[],mode='opened',active=null
const money=n=>n.toLocaleString('en-IN',{style:'currency',currency:'INR'}),round=n=>Number(n.toFixed(8)),message=s=>$('msg').textContent=s
async function request(path,body){
 const headers={apikey:key,'Content-Type':'application/json'}
 if(token)headers.Authorization='Bearer '+token
 let res=await fetch(api+path,{headers,method:body?'POST':'GET',body:body?JSON.stringify(body):undefined,cache:'no-store'})
 if(res.status===401&&token){sessionStorage.removeItem('session');location.replace('/');throw Error('Sign in again')}
 if(!res.ok)throw Error(res.status===429?'Too many requests. Wait before retrying.':'Request unsuccessful. Refresh and check the ledger before retrying.')
 let text=await res.text();return text?JSON.parse(text):null
}
async function readAll(name){
 let a=[]
 for(;;){let page=await request('/rest/v1/z2_'+name+'?select=*&order=created_at.desc,id.desc&limit=500&offset='+a.length);a.push(...page);if(page.length<500)return a}
}
function reconcile(entries,exits){
 const map=new Map(entries.map(l=>[l.id,{...l,left:l.units}]))
 const closed=exits.map(e=>{let l=map.get(e.lot_id);if(!l)throw Error('Refresh to load the latest purchases.');l.left=round(l.left-e.units);if(l.left<0)throw Error('Quantity mismatch');return {...l,...e,pnl:round((e.exit_price-l.entry_price)*e.units*(l.side==='BUY'?1:-1)-e.fees)}})
 return {open:[...map.values()].filter(l=>l.left>0),closed}
}
function consolidate(open){
 let groups=new Map()
 for(let l of open){let k=JSON.stringify([l.symbol,l.side]),g=groups.get(k)||{symbol:l.symbol,side:l.side,left:0,cost:0};g.left=round(g.left+l.left);g.cost+=l.left*l.entry_price;groups.set(k,g)}
 return [...groups.values()].map(g=>({...g,entry_price:g.cost/g.left}))
}
function node(tag,text){let el=document.createElement(tag);el.textContent=text;return el}
function render(){
 let filter=l=>!$('account').value||l.account_name===$('account').value
 let {open,closed}=reconcile(lots,sales);open=open.filter(filter);closed=closed.filter(filter)
 $('cards').replaceChildren()
 for(let [label,value] of [['Open lots',open.length],['Open entry cost¹',money(open.reduce((s,l)=>s+l.left*l.entry_price,0))],['Recorded exits',closed.length],['Realized P&L',money(closed.reduce((s,e)=>s+e.pnl,0))]]){
 let card=node('article',label);card.append(node('b',value));$('cards').append(card)}
 $('cards').children[1].append(node('small','¹ Gross, including shorts'))
 for(let m of ['opened','closed','group'])$(m).className=m===mode?'primary':''
 let done=mode==='closed',grouped=mode==='group',list=done?closed:grouped?consolidate(open):open
 let tr=node('tr','');for(let h of ['Instrument','Units','Entry',...(done?['Exit date','Exit','Fees','Net P&L']:grouped?['Gross cost']:['Entry date','Gross cost',''])])tr.append(node('th',h))
 $('head').replaceChildren(tr);$('rows').replaceChildren();$('empty').hidden=!!list.length
 for(let l of list){let row=node('tr',''),first=node('td',l.symbol+' · '+l.side);if(!grouped)first.append(node('small',l.account_name+' · '+(l.strategy||'—')+(done?' · Entered '+(l.entry_date||'—'):'')));row.append(first)
 for(let v of [done?l.units:l.left,money(l.entry_price),...(done?[l.exit_date,money(l.exit_price),money(l.fees),money(l.pnl)]:grouped?[money(l.cost)]:[l.entry_date||'—',money(l.left*l.entry_price)])])row.append(node('td',v))
 if(!done&&!grouped){let td=node('td',''),btn=node('button','Close trade');btn.onclick=()=>show(l);td.append(btn);row.append(td)}
 $('rows').append(row)}
}
async function load(){
 let prior=$('account').value
 let a=await readAll('exits'),b=await readAll('lots');sales=a;lots=b
 let names=[...new Set(lots.map(l=>l.account_name))];$('account').replaceChildren(new Option('All accounts',''),...names.map(n=>new Option(n,n)));if(names.includes(prior))$('account').value=prior
 render();$('app').hidden=false;message('')
}
const form=$('trade'),f=form.elements
function show(l){
 active=l;form.reset();$('notice').textContent='Check carefully. Saved entries are permanent.'
 $('details').hidden=!!l;for(let el of $('details').querySelectorAll('input,select'))el.disabled=!!l
 $('fees').hidden=!l;f.broker.value=$('account').value
 f.day.max=f.day.value=new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Kolkata'});f.day.min=l?.entry_date||''
 f.qty.max=l?String(l.left):'';f.qty.value=l?l.left:''
 $('title').textContent=l?'Close '+l.symbol+' · '+l.account_name:'Record a purchase or short'
 $('modal').showModal()
}
$('cancel').onclick=()=>$('modal').close()
form.onsubmit=async ev=>{
 ev.preventDefault();if($('save').disabled)return
 let l=active,common={units:+f.qty.value, ...(!l?{symbol:f.symbol.value.trim().toUpperCase(),account_name:f.broker.value.trim(),strategy:f.strategy.value.trim(),side:f.side.value,entry_date:f.day.value,entry_price:+f.price.value}:{lot_id:l.id,exit_date:f.day.value,exit_price:+f.price.value,fees:+f.fee.value})}
 if(!l&&(!common.symbol||!common.account_name||!common.entry_price))return $('notice').textContent='Enter a ticker, account and positive price.'
 $('save').disabled=true;$('cancel').disabled=true
 try{await request('/rest/v1/z2_'+(l?'exits':'lots'),common);$('modal').close();mode=l?'closed':'opened';$('account').value='';await load();message('Saved to your private ledger.')}
 catch(e){$('modal').close();message('Refresh before retrying to check whether the transaction was saved. '+e.message)}
 finally{$('save').disabled=$('cancel').disabled=false}
}
$('add').onclick=()=>show(null);$('account').onchange=render
for(let m of ['opened','closed','group'])$(m).onclick=()=>{mode=m;render()}
$('refresh').onclick=()=>load().catch(e=>message(e.message))
$('backup').onclick=()=>{let a=node('a','');a.href=URL.createObjectURL(new Blob([JSON.stringify({lots,sales})],{type:'application/json'}));a.download='Z2Portfolio-all-accounts.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)}
$('login').onsubmit=async e=>{e.preventDefault();let btn=$('login').querySelector('button');btn.disabled=true;try{await request('/auth/v1/otp?redirect_to='+encodeURIComponent(location.origin+'/'),{email:$('email').value.trim(),create_user:false});message('Check your email for a sign-in link.')}catch{message('Check the invited address or wait a minute and try again.')}finally{btn.disabled=false}}
$('logout').onclick=async()=>{sessionStorage.removeItem('session');try{await request('/auth/v1/logout?scope=local',{})}finally{location.replace('/')}}
async function start(){
 let hash=new URLSearchParams(location.hash.slice(1));history.replaceState(null,'','/')
 token=hash.get('access_token')||sessionStorage.getItem('session')||''
 if(!token){$('gate').hidden=false;message(hash.has('error')?'Link expired. Request a fresh one.':'');return}
 $('logout').hidden=false;await request('/auth/v1/user');sessionStorage.setItem('session',token);await load()
}
start().catch(e=>message(e.message))