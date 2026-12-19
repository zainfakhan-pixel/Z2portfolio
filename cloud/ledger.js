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
let reported=[],market=null,historyRows=[],marketError=''
async function prices(){
 market=null;historyRows=[];marketError=''
 try{
  market=await request('/rest/v1/rpc/z2_market',{})
  historyRows=await request('/rest/v1/z2_history?select=*&order=d.desc,account_name.asc&limit=900')
 }catch{marketError='Price service unavailable. Trade records remain available.'}
 try{reported=await request('/rest/v1/z2_balances?select=d,balances&order=d.desc')}catch{reported=null}
}
function valuation(open,market){
 const bySymbol=new Map((market?.marks||[]).map(x=>[x.symbol,x]))
 let net=0,unreal=0,day=0,gross=0,covered=0,pairs=0,manual=0
 let rows=consolidate(open).map(g=>{
  const q=bySymbol.get(g.symbol),priced=q?.price!=null,units=g.left*(g.side==='SELL'?-1:1)
  const value=priced?units*q.price:null,pnl=priced?round(units*(q.price-g.entry_price)):null
  const move=priced&&q.prev>0?round(units*(q.price-q.prev)):null
  if(priced){net+=value;unreal+=pnl;gross+=Math.abs(value);covered++;if(q.source==='Manual')manual++}
  if(move!=null){day+=move;pairs++}
  return {...g,...{price:q?.price,source:q?.source||'Missing',value,pnl,move}}
 })
 return {rows,net,unreal,day,gross,covered,pairs,manual}
}
function historic(records,account){
 let days=new Map()
 for(const h of records){
  if(account&&h.account_name!==account)continue
  let r=days.get(h.d)||{d:h.d,total:0,priced:0,value:0,daily:0,n50:h.nifty50,n500:h.nifty500}
  r.total+=h.total;r.priced+=h.priced;r.value+=h.net_value
  r.daily=r.daily==null||h.daily==null?null:r.daily+h.daily
  days.set(h.d,r)
 }
 return [...days.values()].sort((a,b)=>b.d.localeCompare(a.d))
}
function currency(n){return n==null?"—":money(n)}
async function setMark(instrument,session_day){
 let raw=prompt('Closing price in INR for '+instrument+' on '+session_day+' across accounts')
 if(raw===null)return
 if(!/^\d+(\.\d{1,8})?$/.test(raw.trim())||+raw>=100000000)return alert('Enter a valid non-negative price.')
 if(!confirm('Use '+money(+raw)+' for '+instrument+' on '+session_day+'?'))return
 try{await request('/rest/v1/rpc/z2_mark',{instrument,session_day,mark:+raw});await load()}catch(e){message(e.message)}
}
$('theme').onclick=()=>{document.body.classList.toggle('night');localStorage.setItem('z2theme',document.body.classList.contains('night')?'night':'light')}
if(localStorage.getItem('z2theme')==='night')document.body.classList.add('night')

let archive=[],us=[],scope='group',sortBy=-1,desc=true,csvRows=[],pending=[]
const usd=n=>n.toLocaleString('en-US',{style:'currency',currency:'USD'}),fmt=(n,c)=>n==null?'—':c==='USD'?usd(n):money(n)
const sum=(a,k)=>a.reduce((n,x)=>n+(x[k]??0),0),tone=n=>n>0?'up':n<0?'down':'',pct=n=>Number.isFinite(n)?n.toFixed(2)+'%':'—',dateLabel=s=>s?new Date(s+'T12:00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'}):'—'
function write(id,value){$(id).textContent=value}
function metric(label,n,sub,color=true){let el=node('article',''),amount=node('b',currency(n));if(color)amount.className=tone(n);el.append(node('span',label),amount,node('small',sub));$('stats').append(el)}
function line(id,name,value,n,sub=''){let el=node('div',''),v=node('b',value);el.className='move';v.className=tone(n);el.append(node('span',name),node('em',sub),v);$(id).append(el)}
function category(l){return l.currency==='USD'?'US market':/option/i.test(l.strategy)?'Options':/ETF/i.test(l.strategy)?'India ETFs':'India stocks'}
function chart(open,n){
 let groups=new Map(),total=0
 for(let l of open){if(l.value==null)continue;let k=$('alloc').value==='Account'?l.account_name:$('alloc').value==='Instrument'?l.symbol:category(l),x=Math.abs(l.value);groups.set(k,(groups.get(k)||0)+x);total+=x}
 let list=[...groups].sort((a,b)=>b[1]-a[1]);if(list.length>6)list=[...list.slice(0,5),['Others',list.slice(5).reduce((a,b)=>a+b[1],0)]]
 let colors=['#4166e9','#15b494','#f6ac46','#986be8','#f27887','#8299b4'],start=0,arcs=[]
 $('legend').replaceChildren();write('count',n)
 list.forEach(([name,v],i)=>{let x=total?v/total*100:0;arcs.push(colors[i]+' '+start+'% '+(start+x)+'%');start+=x;let row=node('div',''),dot=node('i','');dot.style.background=colors[i];row.title=name+' · '+money(v);row.append(dot,node('span',name),node('b',x.toFixed(1)+'%'));$('legend').append(row)})
 $('pie').style.background=total?'conic-gradient('+arcs.join(',')+')':'var(--line)'
}
function groupLots(open){
 let grouped=new Map()
 for(let l of open){let k=[l.currency,l.symbol,l.side].join('|');if(!grouped.has(k))grouped.set(k,[]);grouped.get(k).push(l)}
 return [...grouped.values()].map(a=>{let q=round(sum(a,'left')),cost=sum(a,'cost');return {...a[0],lots:a.length,accounts:new Set(a.map(l=>l.account_name)).size,left:q,cost,entry_price:cost/q,value:a[0].value==null?null:sum(a,'value'),pnl:a[0].pnl==null?null:sum(a,'pnl'),move:a[0].move==null?null:sum(a,'move')}})
}
function render(){
 let acc=$('account').value,keep=l=>!acc||l.account_name===acc,fx=us.find(x=>x.symbol==='INR=X'),rate=fx?.price
 let data=reconcile(lots,sales),marks=market?.marks||[],usDay=us.filter(x=>x.symbol!=='INR=X').map(x=>x.d).sort().at(-1)
 let open=data.open.filter(keep).map(l=>{
 let foreign=l.currency==='USD',m=foreign?us.find(x=>x.symbol===l.symbol):marks.find(x=>x.symbol===l.symbol),mult=foreign?rate:1,units=l.left*(l.side==='SELL'?-1:1)
 let quoteDate=foreign?m?.d:market?.day,price=quoteDate>=l.entry_date&&(!foreign||quoteDate===usDay)?m?.price:null
 let value=price!=null&&mult?units*price*mult:null,pnl=value==null?null:units*(price-l.entry_price)*mult,move=value!=null&&m.prev>0?units*(price-m.prev)*mult:null
 return {...l,price,quoteDate,value,pnl,move,cost:l.left*l.entry_price,source:foreign?'Yahoo':m?.source}
 })
 let closed=[...archive,...data.closed.map(l=>({...l,recorded:l.exit_date,native:l.pnl,pnl:l.currency==='USD'?(rate?l.pnl*rate:null):l.pnl}))].filter(keep)
 let combined=groupLots(open).sort((a,b)=>Math.abs(b.value)-Math.abs(a.value)),priced=combined.filter(r=>r.value!=null),gross=priced.reduce((a,l)=>a+Math.abs(l.value),0),basis=priced.reduce((a,l)=>a+l.cost*(l.currency==='USD'?rate:1),0),real=sum(closed,'pnl'),gain=sum(priced,'pnl'),covered=priced.length===combined.length,changes=priced.filter(l=>l.move!=null)
 let stale=d=>d&&Date.now()-Date.parse(d+'T23:59:59Z')>86400000*([0,1,6].includes(new Date().getDay())?3:1)
 write('stamp',[marketError||'India close · '+dateLabel(market?.day),'US close · '+dateLabel(usDay),rate?'$1 = ₹'+rate.toFixed(4)+' · '+dateLabel(fx.d):'FX unavailable','USD values and costs translated at displayed FX',stale(market?.day)||stale(usDay)||stale(fx?.d)?'Check stale prices':''].filter(Boolean).join('    /    '))
 $('stats').replaceChildren()
 metric((covered?'':'Partial · ')+'Net market value',priced.length?sum(priced,'value'):null,priced.length+' of '+combined.length+' positions priced · '+open.length+' lots',false)
 metric('Open P&L',priced.length?gain:null,pct(gain/basis*100)+' of priced entry cost')
 metric('Realized P&L',real,closed.length+' recorded exits · all dates')
 metric('Combined P&L',gain+real,covered?'Open + realized · all dates':'Excludes missing quotes')
 chart(open,combined.length);$('moves').replaceChildren();write('coverage',changes.length+'/'+combined.length+' priced')
 line('moves','Daily move',currency(changes.length?sum(changes,'move'):null),sum(changes,'move'))
 let ranked=changes.sort((a,b)=>b.move-a.move)
 for(let l of [...ranked.filter(x=>x.move>0).slice(0,2),...ranked.filter(x=>x.move<0).reverse().slice(0,2)])line('moves',l.symbol,money(l.move),l.move)
 $('summary').replaceChildren();write('trades',closed.length+' exits')
 let wins=closed.filter(x=>x.pnl>0),loss=closed.filter(x=>x.pnl<0),wp=sum(wins,'pnl'),lp=sum(loss,'pnl')
 line('summary','Win rate',pct(100*wins.length/closed.length),0,wins.length+' wins')
 line('summary','Gross gains',money(wp),wp);line('summary','Gross losses',money(lp),lp)
 line('summary','Profit factor',lp?(wp/-lp).toFixed(2):'—',0)
 write('review',closed.some(x=>x.source_row&&x.side==='SELL')?'Review the imported SELL row. Its sheet P&L is preserved.':'Imported P&L uses sheet amounts in INR.')
 for(let b of $('nav').children)b.className=b.id===scope?'on':''
 $('importBtn').hidden=archive.length>0
 let rows=[],heads=[],note='',query=$('query').value.toLowerCase().trim()
 const cell=(text,key=text,style='',sub='',fn)=>({text,key,style,sub,fn}),cash=(v,c,sign=false)=>cell(fmt(v,c),v,sign?tone(v):''),name=(l,sub)=>cell(l.symbol,l.symbol,'',sub)
 if(scope==='closed'){
 heads=['Instrument','Account','Recorded','Side','Units','Entry','Exit','Realized ₹','Source']
 note='Recorded date as supplied. Historical rows use INR and the original reported P&L. New USD exits use the displayed exchange rate.'
 for(let l of closed.sort((a,b)=>b.recorded.localeCompare(a.recorded)))rows.push([name(l,l.strategy),cell(l.account_name),cell(dateLabel(l.recorded),l.recorded),cell(l.side),cell(l.units),cash(l.entry_price,l.currency),cash(l.exit_price,l.currency),cash(l.pnl,'INR',true),cell(l.source_row?'Sheet '+l.source_row:'Ledger')])
 }else if(scope==='balances'){
 const data=reported||[],keys=acc?[acc]:[...new Set(data.flatMap(r=>Object.keys(r.balances)))],sumRow=r=>r&&keys.length&&keys.every(k=>Number.isFinite(r.balances[k]))?keys.reduce((s,k)=>s+r.balances[k],0):null
 heads=['Recorded',acc||'Total incl. MF','Change ₹',...acc?[]:keys]
 note=reported?'Reported balances in INR · Change since previous recorded date includes cash flows. All accounts includes mutual funds. Overview cards above use open trades.':'Unable to load reported balances. Refresh to retry.'
 data.forEach((r,i)=>{let v=sumRow(r),p=sumRow(data[i+1]);rows.push([cell(dateLabel(r.d),r.d),cash(v,'INR'),cash(v==null||p==null?null:v-p,'INR',true),...acc?[]:keys.map(k=>cash(r.balances[k]??null,'INR'))])})
 }else if(scope==='past'){
 heads=['India close','Coverage','Net value','Daily move','Nifty 50','Nifty 500']
 note='Indian closing snapshots only. Index columns are levels. Partial dates omit missing prices.'
 for(let r of historic(historyRows,acc).slice(0,90))rows.push([cell(dateLabel(r.d),r.d),cell(r.priced+'/'+r.total),cell((r.priced===r.total?'':'Partial · ')+money(r.value),r.value),cash(r.daily,'INR',true),cell(r.n50??'—'),cell(r.n500??'—')])
 }else{
 let usOnly=scope==='usa',detail=scope==='opened',cc=usOnly?'USD':'INR'
 heads=['Instrument',detail?'Account':'Lots','Quantity','Avg entry','Close','Value '+cc,'P&L '+cc,'Return','Day '+cc,detail?'Entry date':'Weight','Action']
 note=usOnly?'Yahoo Finance · Regular-session closes in USD. USD weights use US holdings only.':detail?'Each purchase is shown separately. Close part or all of a lot from this view.':'Weighted entry and close in local currency. Weight uses absolute value. Select Lots to inspect individual purchases.'
 let list=detail?open:usOnly?combined.filter(l=>l.currency==='USD'):combined
 let denom=usOnly?list.reduce((a,l)=>a+Math.abs(l.value),0):gross
 for(let l of list){
 let convert=v=>v==null?null:usOnly?v/rate:v,ret=l.price==null||!l.entry_price?NaN:100*(l.price/l.entry_price-1)*(l.side==='SELL'?-1:1)
 let action=detail?cell('Close trade',0,'','',()=>show(l)):cell('Lots',0,'','',()=>{switchTab('opened',l.symbol)})
 if(!detail&&l.currency==='INR'&&l.source&&l.source!=='NSE')action=cell(l.price==null?'Set close':'Change',0,'','',()=>setMark(l.symbol,market.day))
 rows.push([name(l,l.side+' · '+category(l)),cell(detail?l.account_name:l.lots),cell(l.left),cash(l.entry_price,l.currency),cash(l.price,l.currency),cash(convert(l.value),cc),cash(convert(l.pnl),cc,true),cell(pct(ret),ret,tone(ret)),cash(convert(l.move),cc,true),detail?cell(dateLabel(l.entry_date),l.entry_date):cell(l.value==null?'—':pct(100*Math.abs(l.value)/denom),Math.abs(l.value)),action])
 }
 }
 rows=rows.filter(row=>row.some(c=>String(c.text).toLowerCase().includes(query)))
 if(sortBy>=0)rows.sort((a,b)=>{let x=a[sortBy].key,y=b[sortBy].key;return (desc?-1:1)*(typeof x==='number'&&typeof y==='number'?x-y:String(x).localeCompare(String(y)))})
 write('note',rows.length+' rows · '+note)
 let tr=node('tr','');heads.forEach((h,i)=>{let th=node('th',h+(i===sortBy?(desc?' ↓':' ↑'):''));th.onclick=()=>{desc=sortBy===i?!desc:true;sortBy=i;render()};tr.append(th)});$('head').replaceChildren(tr);$('rows').replaceChildren()
 csvRows=[heads,...rows.map(row=>row.map(c=>c.fn?'':c.text))]
 for(let row of rows){let tr=node('tr','');for(let c of row){let td=node('td','');td.className=c.style;if(c.fn){let b=node('button',c.text);b.onclick=c.fn;td.append(b)}else td.textContent=c.text;if(c.sub)td.append(node('small',c.sub));tr.append(td)}$('rows').append(tr)}
}
function switchTab(m,q=''){scope=m;sortBy=-1;$('query').value=q;render()}
for(let b of $('nav').children)b.onclick=()=>switchTab(b.id)
$('query').oninput=render;$('alloc').onchange=render
$('export').onclick=()=>{let a=node('a','');a.href=URL.createObjectURL(new Blob(['\ufeff'+csvRows.map(r=>r.map(x=>'"'+String(x).replace(/^[=+@-]/,"'$&").replaceAll('"','""')+'"').join(',')).join('\r\n')],{type:'text/csv'}));a.download='Z2-'+scope+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000)}
$('importBtn').onclick=()=>$('importer').showModal();$('back').onclick=()=>$('importer').close()
$('data').oninput=()=>{
 $('send').disabled=true
 try{pending=$('data').value.trimEnd().split(/\r?\n/).map((line,i)=>{
 const r=line.split('\t'),n=k=>{let s=r[k].replace(/[₹,\s]/g,'');if(!s||!Number.isFinite(+s))throw Error('Invalid number on row '+(i+6));return +s}
 if(r[12]!=='Closed'||!/^\d\d-\d\d-\d{4}$/.test(r[1])||!r[2]||!['BUY','SELL'].includes(r[4]))throw Error('Invalid sheet row '+(i+6))
 return {source_row:i+6,account_name:r[0],recorded:r[1].split('-').reverse().join('-'),symbol:r[2],strategy:r[3],side:r[4],units:n(5),entry_price:n(6),exit_price:n(7),cost:n(8),pnl:n(10)}
 });write('preview',pending.length+' exits · '+money(sum(pending,'pnl')));$('send').disabled=!pending.length
 }catch(e){write('preview',e.message)}
}
$('send').onclick=async()=>{$('send').disabled=true;try{await request('/rest/v1/z2_archive',pending);$('importer').close();$('data').value='';pending=[];await load();switchTab('closed')}catch(e){write('preview',e.message)}}
async function load(){
 let prior=$('account').value
 const [a,b,c,d]=await Promise.all([readAll('exits'),readAll('lots'),request('/rest/v1/z2_archive?select=*&order=source_row'),request('/rest/v1/rpc/z2_us',{}),prices()])
 sales=a;lots=b;archive=c;us=d||[]
 let names=[...new Set([...lots,...archive].map(l=>l.account_name))].sort()
 $('account').replaceChildren(new Option('All accounts',''),...names.map(n=>new Option(n,n)));if(names.includes(prior))$('account').value=prior
 render();$('app').hidden=false;message('')
}
const form=$('trade'),f=form.elements
function show(l){
 active=l;form.reset();f.ccy.value=l?.currency||($('account').value==='IND US'||scope==='usa'?'USD':'INR');$('notice').textContent='Check carefully. Saved entries are permanent.'
 $('details').hidden=!!l;for(let el of $('details').querySelectorAll('input,select'))el.disabled=!!l
 $('fees').hidden=!l;f.broker.value=$('account').value
 f.day.max=f.day.value=new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Kolkata'});f.day.min=l?.entry_date||''
 f.qty.max=l?String(l.left):'';f.qty.value=l?l.left:''
 $('title').textContent=l?'Close '+l.symbol+' ('+l.currency+')'+' · '+l.account_name:'Record a purchase or short'
 $('modal').showModal()
}
$('cancel').onclick=()=>$('modal').close()
form.onsubmit=async ev=>{
 ev.preventDefault();if($('save').disabled)return
 let l=active,common={units:+f.qty.value, ...(!l?{currency:f.ccy.value,symbol:f.symbol.value.trim().toUpperCase(),account_name:f.broker.value.trim(),strategy:f.strategy.value.trim(),side:f.side.value,entry_date:f.day.value,entry_price:+f.price.value}:{lot_id:l.id,exit_date:f.day.value,exit_price:+f.price.value,fees:+f.fee.value})}
 if(!l&&(!common.symbol||!common.account_name||!common.entry_price))return $('notice').textContent='Enter a ticker, account and positive price.'
 $('save').disabled=true;$('cancel').disabled=true
 try{await request('/rest/v1/z2_'+(l?'exits':'lots'),common);$('modal').close();scope=l?'closed':'opened';sortBy=-1;$('query').value='';$('account').value='';await load();message('Saved to your private ledger.')}
 catch(e){$('modal').close();message('Refresh before retrying to check whether the transaction was saved. '+e.message)}
 finally{$('save').disabled=$('cancel').disabled=false}
}
$('add').onclick=()=>show(null);$('account').onchange=render
$('refresh').onclick=()=>load().catch(e=>message(e.message))
$('backup').onclick=()=>{let a=node('a','');a.href=URL.createObjectURL(new Blob([JSON.stringify({lots,sales,archive,market,us,historyRows,reported})],{type:'application/json'}));a.download='Z2Portfolio-all-accounts.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)}
$('login').onsubmit=async e=>{e.preventDefault();let btn=$('login').querySelector('button');btn.disabled=true;try{await request('/auth/v1/otp?redirect_to='+encodeURIComponent(location.origin+'/'),{email:$('email').value.trim(),create_user:false});message('Check your email for a sign-in link.')}catch{message('Check the invited address or wait a minute and try again.')}finally{btn.disabled=false}}
$('logout').onclick=async()=>{sessionStorage.removeItem('session');try{await request('/auth/v1/logout?scope=local',{})}finally{location.replace('/')}}
async function start(){
 let hash=new URLSearchParams(location.hash.slice(1));history.replaceState(null,'','/')
 token=hash.get('access_token')||sessionStorage.getItem('session')||''
 if(!token){$('gate').hidden=false;message(hash.has('error')?'Link expired. Request a fresh one.':'');return}
 $('logout').hidden=false;await request('/auth/v1/user');sessionStorage.setItem('session',token);await load()
}
start().catch(e=>message(e.message))