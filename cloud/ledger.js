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
const referenceLevels=[{"d":"2026-12-18","n50":25728.55,"n500":24122.05},{"d":"2026-12-17","n50":25660.25,"n500":24029.6},{"d":"2026-12-16","n50":25666.7,"n500":24001.4},{"d":"2026-12-15","n50":25900.6,"n500":24200.5},{"d":"2026-12-14","n50":25931.5,"n500":24223.1},{"d":"2026-12-11","n50":25921.8,"n500":24227.25},{"d":"2026-12-10","n50":25719.45,"n500":24111.9},{"d":"2026-12-09","n50":25963.35,"n500":24307.75},{"d":"2026-12-08","n50":25935.35,"n500":24287.6},{"d":"2026-12-07","n50":25921.2,"n500":24236.9},{"d":"2026-12-04","n50":25698.9,"n500":24066.25},{"d":"2026-12-03","n50":25648.5,"n500":24049.25},{"d":"2026-12-02","n50":25670,"n500":24054.3},{"d":"2026-12-01","n50":25893.25,"n500":24248.8},{"d":"2026-11-30","n50":26150.55,"n500":24389.8},{"d":"2026-11-27","n50":25607.2,"n500":23949.35},{"d":"2026-11-26","n50":25884.5,"n500":24086.5},{"d":"2026-11-20","n50":25800.6,"n500":24088.8},{"d":"2026-11-19","n50":25514.3,"n500":23897.15},{"d":"2026-11-17","n50":25387.4,"n500":23822.3},{"d":"2026-11-13","n50":25144.3,"n500":23734.2},{"d":"2026-11-11","n50":25255.05,"n500":23779.3},{"d":"2026-11-09","n50":25044.65,"n500":23567},{"d":"2026-11-06","n50":25030.35,"n500":23456.95},{"d":"2026-11-05","n50":24536.6,"n500":23224.7},{"d":"2026-11-04","n50":23960.6,"n500":22769.2},{"d":"2026-11-03","n50":23810.85,"n500":22520.35},{"d":"2026-10-29","n50":22936.75,"n500":21941.5},{"d":"2026-10-27","n50":22749.75,"n500":21734.9},{"d":"2026-10-23","n50":22600,"n500":21427.6},{"d":"2026-11-23","n50":25349.65,"n500":23748.15}]
let bench=[]
let reported=[],market=null,historyRows=[],marketError=''
async function prices(){
 market=null;historyRows=[];marketError=''
 try{
  market=await request('/rest/v1/rpc/z2_market',{})
  historyRows=await request('/rest/v1/z2_history?select=*&order=d.desc,account_name.asc&limit=900')
 }catch{marketError='Price service unavailable. Trade records remain available.'}
 try{reported=await request('/rest/v1/z2_balances?select=d,balances&order=d.desc');for(let r of reported)for(let k of Object.keys(r.balances))if(/\bMF\b|mutual fund/i.test(k))delete r.balances[k]}catch{reported=null}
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
function indiaDate(now=new Date()){
 return new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(now)
}
function setMark(instrument){
 const dialog=node('dialog',''), form=node('form',''), date=node('input',''), price=node('input','')
 const note=node('p',''),cancel=node('button','Cancel'),save=node('button','Save price')
 dialog.setAttribute('aria-label','Closing price')
 date.type='date';date.required=true;date.max=date.value=indiaDate()
 price.type='number';price.step='any';price.min='0';price.required=true
 cancel.type='button';save.type='submit';save.className='primary'
 const dl=node('label','Price date (India)'),pl=node('label','Closing price or premium (₹)')
 dl.append(date);pl.append(price);note.setAttribute('role','status')
 form.append(node('h2',instrument),node('small','Applies across accounts. Latest India close: '+market.day),dl,pl,note,cancel,save)
 dialog.append(form);document.body.append(dialog)
 cancel.onclick=()=>dialog.close()
 dialog.onclose=()=>dialog.remove()
 dialog.oncancel=e=>{if(save.disabled)e.preventDefault()}
 function hint(){
  note.textContent=date.value>market.day?'Waiting for this trading session. Retry after the India close updates.':date.value<indiaDate()?'Historical date. Saving can replace a previous premium.':''
 }
 date.oninput=hint;hint()
 form.onsubmit=async e=>{
  e.preventDefault()
  const session_day=date.value,raw=price.value
  if(!session_day||session_day>indiaDate()){note.textContent='Choose today or an earlier date.';return}
  if(!/^\d+(\.\d{1,8})?$/.test(raw)||+raw>=100000000){note.textContent='Enter a non-negative premium with up to 8 decimals.';return}
  if(save.disabled)return
  save.disabled=cancel.disabled=date.disabled=price.disabled=true
  try{
   if(session_day>market.day){
    const latest=await request('/rest/v1/rpc/z2_market',{})
    if(!latest?.day||session_day>latest.day){note.textContent='No close available yet for '+session_day+'. Nothing saved. Retry later.';return}
   }
   if(!confirm((session_day<indiaDate()?'Historical date. ':'')+'Save ₹'+raw+' for '+instrument+' on '+session_day+' across accounts? This replaces any existing price for that date.'))return
   await request('/rest/v1/rpc/z2_mark',{instrument,session_day,mark:+raw})
  }catch(err){note.textContent='Save could not be confirmed. Check the trading date and refresh before retrying. '+err.message;return}
  finally{save.disabled=cancel.disabled=date.disabled=price.disabled=false}
  dialog.close()
  try{await load();message('Price saved for '+session_day)}catch(err){alert('Price saved. Refresh to reload the dashboard.')}
 }
 dialog.showModal()
}
const tableAccount=node('select','')
tableAccount.setAttribute('aria-label','Filter holdings by account')
$('query').before(tableAccount)
tableAccount.onchange=()=>{$('account').value=tableAccount.value;render()}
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
 list.forEach(([name,v],i)=>{let x=total?v/total*100:0;arcs.push(colors[i]+' '+start+'% '+(start+x)+'%');start+=x;let row=node('div',''),dot=node('i','');dot.style.background=colors[i];row.title=masked?name:name+' · '+money(v);row.append(dot,node('span',name),node('b',x.toFixed(1)+'%'));$('legend').append(row)})
 $('pie').style.background=total?'conic-gradient('+arcs.join(',')+')':'var(--line)'
}
function groupLots(open){
 let grouped=new Map()
 for(let l of open){let k=[l.currency,l.symbol,l.side].join('|');if(!grouped.has(k))grouped.set(k,[]);grouped.get(k).push(l)}
 return [...grouped.values()].map(a=>{let q=round(sum(a,'left')),cost=sum(a,'cost');return {...a[0],lots:a.length,brokers:[...new Set(a.map(l=>l.account_name))].join(', '),strategies:[...new Set(a.map(l=>l.strategy||'Unclassified'))].join(', '),accounts:new Set(a.map(l=>l.account_name)).size,left:q,cost,entry_price:cost/q,value:a[0].value==null?null:sum(a,'value'),pnl:a[0].pnl==null?null:sum(a,'pnl'),move:a[0].move==null?null:sum(a,'move')}})
}

let quotes=[],pendingQuote=false
function indiaTime(ms=Date.now()){return new Date(ms+19800000).toISOString()}
function trading(ms=Date.now()){
 const ist=indiaTime(ms),hm=ist.slice(11,16)
 return ![0,6].includes(new Date(ist).getUTCDay())&&hm>='09:15'&&hm<='15:30'
}
function freshQuotes(rows,now=Date.now()){
 return rows.filter(q=>q.price>0&&q.prev>0&&Number.isFinite(q.ts)&&q.ts*1000<=now+30000&&q.ts*1000>=now-300000&&indiaTime(q.ts*1000).slice(0,10)===indiaTime(now).slice(0,10))
}
async function tick(){
 if(!token||document.hidden||pendingQuote||$('app').hidden)return
 if(!trading()){
  if(quotes.length||($('stamp').textContent.includes('NSE intraday'))){quotes=[];await load()}
  return
 }
 pendingQuote=true
 try{quotes=await request('/rest/v1/rpc/z2_intraday',{})||[]}catch{quotes=[]}
 finally{pendingQuote=false}
 render()
}
setInterval(tick,60000)
document.addEventListener('visibilitychange',tick)
function render(){
 tableAccount.replaceChildren(...Array.from($('account').options,o=>new Option(o.text,o.value)))
 tableAccount.value=$('account').value
 let acc=$('account').value,keep=l=>!acc||l.account_name===acc,fx=us.find(x=>x.symbol==='INR=X'),rate=fx?.price
 let data=reconcile(lots,sales),marks=market?.marks||[],usDay=us.filter(x=>x.symbol!=='INR=X').map(x=>x.d).sort().at(-1)
 const intraday=trading()&&market?.day!==indiaTime().slice(0,10)
 const latest=intraday?freshQuotes(quotes):[]
 const liveMap=new Map(latest.map(q=>[q.symbol,{...q,source:'NSE',intraday:true}]))
 const oldest=latest.length?Math.min(...latest.map(q=>q.ts))*1000:0
 const status=latest.length?'NSE via Yahoo · '+latest.length+' quotes · oldest '+indiaTime(oldest).slice(11,19)+' IST'+(Date.now()-oldest>120000?' · Delayed':'')+' · Other India prices at close':intraday?'NSE intraday unavailable · Using saved prices':''
 let open=data.open.filter(keep).map(l=>{
 let foreign=l.currency==='USD',m=foreign?us.find(x=>x.symbol===l.symbol):liveMap.get(l.symbol)||marks.find(x=>x.symbol===l.symbol),mult=foreign?rate:1,units=l.left*(l.side==='SELL'?-1:1)
 let quoteDate=foreign?m?.d:m?.intraday?indiaTime().slice(0,10):market?.day,price=quoteDate>=l.entry_date&&(!foreign||quoteDate===usDay)?m?.price:null
 let value=price!=null&&mult?units*price*mult:null,pnl=value==null?null:units*(price-l.entry_price)*mult,move=(!intraday||m?.intraday)&&value!=null&&m.prev>0?units*(price-m.prev)*mult:null
 return {...l,price,quoteDate,value,pnl,move,cost:l.left*l.entry_price,source:foreign?'Yahoo':m?.source}
 })
 let closed=[...archive,...data.closed.map(l=>({...l,recorded:l.exit_date,native:l.pnl,pnl:l.currency==='USD'?(rate?l.pnl*rate:null):l.pnl}))].filter(keep)
 breakdown(open,closed,rate,false);breakdown(open,closed,rate,true)
 let combined=groupLots(open).sort((a,b)=>Math.abs(b.value)-Math.abs(a.value)),priced=combined.filter(r=>r.value!=null),gross=priced.reduce((a,l)=>a+Math.abs(l.value),0),basis=priced.reduce((a,l)=>a+l.cost*(l.currency==='USD'?rate:1),0),real=sum(closed,'pnl'),gain=sum(priced,'pnl'),covered=priced.length===combined.length,changes=priced.filter(l=>l.move!=null)
 let stale=d=>d&&Date.now()-Date.parse(d+'T23:59:59Z')>86400000*([0,1,6].includes(new Date().getDay())?3:1)
 write('stamp',[status,marketError||'India close · '+dateLabel(market?.day),'US close · '+dateLabel(usDay),rate?'$1 = ₹'+rate.toFixed(4)+' · '+dateLabel(fx.d):'FX unavailable','USD values and costs translated at displayed FX',stale(market?.day)||stale(usDay)||stale(fx?.d)?'Check stale prices':''].filter(Boolean).join('    /    '))
 $('stats').replaceChildren()
 metric((covered?'':'Partial · ')+'Net market value',priced.length?sum(priced,'value'):null,priced.length+' of '+combined.length+' positions priced · '+open.length+' lots',false)
 metric('Open P&L',priced.length?gain:null,pct(gain/basis*100)+' of priced entry cost')
 metric('Realized P&L',real,closed.length+' recorded exits · all dates')
 metric('Combined P&L',gain+real,covered?'Open + realized · all dates':'Excludes missing quotes')
 chart(open,combined.length);$('moves').replaceChildren();write('coverage',changes.length+'/'+combined.length+' priced')
 line('moves',intraday?'NSE day move':'Daily move',currency(changes.length?sum(changes,'move'):null),sum(changes,'move'))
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
 heads=['Recorded',acc||'Total INR','Change ₹',...acc?[]:keys]
 note=reported?'Reported balances in INR · Change since previous recorded date includes cash flows. India and US trading accounts only. Overview cards above use open trades.':'Unable to load reported balances. Refresh to retry.'
 data.forEach((r,i)=>{let v=sumRow(r),p=sumRow(data[i+1]);rows.push([cell(dateLabel(r.d),r.d),cash(v,'INR'),cash(v==null||p==null?null:v-p,'INR',true),...acc?[]:keys.map(k=>cash(r.balances[k]??null,'INR'))])})
 }else if(scope==='past'){
 heads=['India close','Coverage','Net value','Daily move','Nifty 50','Nifty 500']
 note='Indian closing snapshots only. Index columns are levels. Partial dates omit missing prices.'
 for(let r of historic(historyRows,acc).slice(0,90))rows.push([cell(dateLabel(r.d),r.d),cell(r.priced+'/'+r.total),cell((r.priced===r.total?'':'Partial · ')+money(r.value),r.value),cash(r.daily,'INR',true),cell(r.n50??'—'),cell(r.n500??'—')])
 }else{
 let usOnly=scope==='usa',detail=scope==='opened',cc=usOnly?'USD':'INR'
 heads=['Instrument',detail?'Account':'Lots','Quantity','Avg entry','Price','Value '+cc,'P&L '+cc,'Return','Day '+cc,detail?'Entry date':'Weight','Action']
 note=usOnly?'Yahoo Finance · Regular-session closes in USD. USD weights use US holdings only.':detail?'Use Add price for missing premiums. Close trade records an exit.':'Weighted entry and latest available price in local currency. Weight uses absolute value. Select Lots to inspect individual purchases.'
 let list=detail?open:usOnly?combined.filter(l=>l.currency==='USD'):combined
 let denom=usOnly?list.reduce((a,l)=>a+Math.abs(l.value),0):gross
 if(!detail)heads=['Ticker','Accounts','Strategy','Total qty','Invested '+cc,'Current '+cc,'P&L '+cc,'ROI','Avg entry','Price','Day '+cc,'Weight','Lots','Action']
 for(let l of list){
 let convert=v=>v==null?null:usOnly?v/rate:v,ret=l.price==null||!l.entry_price?NaN:100*(l.price/l.entry_price-1)*(l.side==='SELL'?-1:1)
 let action=detail?cell('Close trade',0,'','',()=>show(l)):cell('Lots',0,'','',()=>{switchTab('opened',l.symbol)})
 if(market?.day&&l.currency==='INR'&&['Manual','Missing'].includes(l.source)){
  const edit=cell(l.price==null?'Add price':'Edit price',0,'','',()=>setMark(l.symbol))
  if(detail)action.priceButton=edit
  else action=edit
 }
 if(!detail){
 let invested=l.currency==='USD'&&!usOnly?(rate?l.cost*rate:null):l.cost
 rows.push([name(l,l.side+' · '+category(l)),cell(l.brokers,l.brokers,'wrap'),cell(l.strategies,l.strategies,'wrap'),cell(l.left),cash(invested,cc),cash(convert(l.value),cc),cash(convert(l.pnl),cc,true),cell(pct(ret),ret,tone(ret)),cash(l.entry_price,l.currency),cash(l.price,l.currency),cash(convert(l.move),cc,true),cell(l.value==null?'—':pct(100*Math.abs(l.value)/denom),Math.abs(l.value)),cell(l.lots),action])
 continue
 }
 rows.push([name(l,l.side+' · '+category(l)),cell(detail?l.account_name:l.lots),cell(l.left),cash(l.entry_price,l.currency),cash(l.price,l.currency),cash(convert(l.value),cc),cash(convert(l.pnl),cc,true),cell(pct(ret),ret,tone(ret)),cash(convert(l.move),cc,true),detail?cell(dateLabel(l.entry_date),l.entry_date):cell(l.value==null?'—':pct(100*Math.abs(l.value)/denom),Math.abs(l.value)),action])
 }
 }
 rows=rows.filter(row=>row.some(c=>String(c.text).toLowerCase().includes(query)))
 if(sortBy>=0)rows.sort((a,b)=>{let x=a[sortBy].key,y=b[sortBy].key;return (desc?-1:1)*(typeof x==='number'&&typeof y==='number'?x-y:String(x).localeCompare(String(y)))})
 write('note',rows.length+' rows · '+note)
 let tr=node('tr','');heads.forEach((h,i)=>{let th=node('th',h+(i===sortBy?(desc?' ↓':' ↑'):''));if(h==="Accounts"||h==="Strategy")th.className="wrap";th.onclick=()=>{desc=sortBy===i?!desc:true;sortBy=i;render()};tr.append(th)});$('head').replaceChildren(tr);$('rows').replaceChildren()
 csvRows=[heads,...rows.map(row=>row.map(c=>c.fn?'':c.text))]
 for(let row of rows){let tr=node('tr','');for(let c of row){let td=node('td','');td.className=c.style;if(c.fn){if(c.priceButton){let p=node('button',c.priceButton.text);p.onclick=c.priceButton.fn;td.append(p,' ')}let b=node('button',c.text);b.onclick=c.fn;td.append(b)}else td.textContent=c.text;if(c.sub)td.append(node('small',c.sub));tr.append(td)}$('rows').append(tr)}
 wrapCash($('app'))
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
 });write('preview',pending.length+' exits · '+money(sum(pending,'pnl')));wrapCash($('preview'));$('send').disabled=!pending.length
 }catch(e){write('preview',e.message)}
}
$('send').onclick=async()=>{$('send').disabled=true;try{await request('/rest/v1/z2_archive',pending);$('importer').close();$('data').value='';pending=[];await load();switchTab('closed')}catch(e){write('preview',e.message)}}
async function load(){
 let prior=$('account').value
 const [a,b,c,d]=await Promise.all([readAll('exits'),readAll('lots'),request('/rest/v1/z2_archive?select=*&order=source_row'),request('/rest/v1/rpc/z2_us',{}),prices()])
 sales=a;lots=b;archive=c;us=d||[]
 let names=[...new Set([...lots,...archive].map(l=>l.account_name))].sort()
 $('account').replaceChildren(new Option('All accounts',''),...names.map(n=>new Option(n,n)));if(names.includes(prior))$('account').value=prior
 bench=[...referenceLevels,...historyRows.filter(h=>h.nifty50&&h.nifty500).map(h=>({d:h.d,n50:h.nifty50,n500:h.nifty500}))].sort((a,b)=>b.d.localeCompare(a.d))
 render();$('app').hidden=false;drawSnapshots();message('');void tick()
}
function drawSnapshots(){
 const data=[...(reported||[])].reverse(),select=$('series'),choice=select.value
 $('trend').hidden=data.length<2
 if(data.length<2)return
 const keys=[...new Set(data.flatMap(r=>Object.keys(r.balances)))].sort()
 select.replaceChildren(new Option('India + US accounts',''),...keys.map(k=>new Option(k,k)))
 if(keys.includes(choice))select.value=choice
 const accounts=choice?[choice]:keys
 let rows=data.filter(r=>accounts.every(k=>Number.isFinite(r.balances[k]))).map(r=>{
 const ref=bench.find(b=>b.d<=r.d&&Date.parse(r.d)-Date.parse(b.d)<5*86400000)
 return {d:r.d,b:r.balances,v:accounts.reduce((s,k)=>s+r.balances[k],0),ref,raw:[0,ref?.n50,ref?.n500]}
 })
 if(rows.length<2){$('period').textContent='At least two comparable dates required';for(let id of ['plot','point','returns','insights'])$(id).replaceChildren();$('cursor').hidden=true;return}
 const start=rows[0],end=rows.at(-1),names=['Balance','Nifty 50','Nifty 500'],colors=['var(--blue)','var(--up)','#da9025']
 for(let r of rows){r.raw[0]=r.v;r.y=r.raw.map((v,j)=>v!=null&&start.raw[j]>0?100*(v/start.raw[j]-1):null)}
 $('period').textContent=dateLabel(start.d)+' – '+dateLabel(end.d)+' · '+rows.length+' snapshots · '+money(start.v)+' → '+money(end.v)
 $('returns').replaceChildren(...names.map((n,j)=>{let el=node('b','● '+n+'  '+pct(end.y[j]));el.style.color=colors[j];return el}))
 const svg=$('plot'),W=Math.max(300,Math.round(svg.getBoundingClientRect().width||1000)),H=245,vals=rows.flatMap(r=>r.y).filter(Number.isFinite),lo=Math.min(0,...vals),hi=Math.max(1,...vals),x=r=>50+(W-68)*(Date.parse(r.d)-Date.parse(start.d))/(Date.parse(end.d)-Date.parse(start.d)),y=v=>16+(hi-v)*190/(hi-lo)
 svg.replaceChildren();svg.setAttribute('viewBox','0 0 '+W+' '+H)
 function add(tag,a,t){let el=document.createElementNS(svg.namespaceURI,tag);for(let k in a)el.setAttribute(k,a[k]);if(t)el.textContent=t;svg.append(el);return el}
 for(let i=0;i<=4;i++){let v=lo+i*(hi-lo)/4;add('line',{x1:50,x2:W-18,y1:y(v),y2:y(v),stroke:'var(--line)'});add('text',{x:0,y:y(v)+4,fill:'var(--muted)','font-size':11},v.toFixed(1)+'%')}
 let last=-200
 for(let r of rows)if(r===end||x(r)-last>85&&x(end)-x(r)>85){add('text',{x:x(r),y:232,'text-anchor':r===end?'end':'middle',fill:'var(--muted)','font-size':11},dateLabel(r.d).slice(0,-5));last=x(r)}
 for(let j of [2,1,0]){let path='',pen='M';for(let r of rows){if(r.y[j]==null){pen='M';continue}path+=pen+x(r)+' '+y(r.y[j]);pen='L'}
 add('path',{d:path,fill:'none',stroke:colors[j],'stroke-width':j?2:3,'stroke-linejoin':'round','stroke-dasharray':j===2?'5 3':'none'})}
 const moves=rows.slice(1).map((r,i)=>({r,p:rows[i],delta:r.v-rows[i].v})).sort((a,b)=>b.delta-a.delta)
 const notes=$('insights');notes.replaceChildren()
 function card(title,body,cls){let e=node('div',''),h=node('strong',title);h.className=cls;e.append(h,body);notes.append(e)}
 for(let m of [moves[0],moves.at(-1)]){let {r,p,delta}=m;if(!delta)continue
 let k=accounts.slice().sort((a,b)=>Math.sign(delta)*((r.b[b]-p.b[b])-(r.b[a]-p.b[a])))[0]
 let diff=r.b[k]-p.b[k]
 card((delta>0?'Largest rise  ':'Largest fall  ')+money(delta),dateLabel(p.d).slice(0,-5)+' → '+dateLabel(r.d).slice(0,-5)+' · '+pct(delta/p.v*100)+(choice?'':' · '+k+' '+money(diff))+(r.ref&&p.ref?' · Nifty 500 '+pct((r.ref.n500/p.ref.n500-1)*100):''),tone(delta))}
 if(end.y.every(Number.isFinite))card('Change vs indices',names.slice(1).map((n,j)=>{let g=end.y[0]-end.y[j+1];return Math.abs(g).toFixed(2)+' percentage points '+(g>=0?'above ':'below ')+n}).join(' · '),'')
 const guide=add('line',{y1:10,y2:211,stroke:'var(--muted)','stroke-dasharray':'3 3'}),dot=add('circle',{r:5,fill:colors[0],stroke:'var(--surface)','stroke-width':2}),slider=$('cursor')
 slider.hidden=false;slider.max=rows.length-1
 function focusRow(i){let r=rows[i];slider.value=i;guide.setAttribute('x1',x(r));guide.setAttribute('x2',x(r));dot.setAttribute('cx',x(r));dot.setAttribute('cy',y(r.y[0]??0));$('point').textContent=dateLabel(r.d)+' · '+money(r.v)+' · '+names.map((n,j)=>n+' '+pct(r.y[j])).join('   /   ')+(r.ref&&r.ref.d!==r.d?' · Index close '+dateLabel(r.ref.d):'');wrapCash($('point'))}
 slider.oninput=()=>focusRow(+slider.value);svg.onpointermove=svg.onclick=e=>{let px=e.clientX-svg.getBoundingClientRect().left;focusRow(rows.reduce((a,r,i)=>Math.abs(x(r)-px)<Math.abs(x(rows[a])-px)?i:a,0))};focusRow(rows.length-1);wrapCash($('trend'))
}
$('series').onchange=drawSnapshots
window.addEventListener('resize',()=>{if(!$('app').hidden)drawSnapshots()})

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
let masked=localStorage.getItem('z2mask')==='1'
function wrapCash(root){
 const nodes=[],walk=document.createTreeWalker(root,NodeFilter.SHOW_TEXT)
 while(walk.nextNode()){
  const n=walk.currentNode
  if(/[₹$]\s*\d/.test(n.data)&&!n.parentElement.closest('.cashBlur,svg,option,textarea'))nodes.push(n)
 }
 for(const n of nodes){
  const frag=document.createDocumentFragment()
  for(const chunk of n.data.split(/([-+−]?[₹$]\s*\d[\d,]*(?:\.\d+)?)/g)){
   if(/[₹$]/.test(chunk)&&/\d/.test(chunk)){const e=node('span',chunk);e.className='cashBlur';frag.append(e)}
   else frag.append(chunk)
  }
  n.replaceWith(frag)
 }
}
function privacyUI(){
 document.body.classList.toggle('masked',masked)
 write('privacy',masked?'Show values':'Hide values')
 $('privacy').setAttribute('aria-pressed',String(masked))
}
privacyUI()
$('privacy').onclick=()=>{masked=!masked;localStorage.setItem('z2mask',masked?'1':'0');privacyUI();render()}
function breakdown(open,closed,rate,strategy){
 const field=strategy?'strategy':'account_name',grid=$(strategy?'stGrid':'acGrid'),groups=new Map(),palette=['#6574ed','#17b89b','#9364e9','#e55488','#4596ea','#dfa03b','#2ba9be']
 function collect(l,key){
 let n=l[field]?.trim()||'Unclassified',id=n.toLowerCase()
 if(!groups.has(id))groups.set(id,{n,o:[],c:[]})
 groups.get(id)[key].push(l)
 }
 open.forEach(l=>collect(l,'o'));if(strategy)closed.forEach(l=>collect(l,'c'))
 function summary({n,o,c}){
 const basis=o.some(l=>l.currency==='USD'&&!rate)?null:o.reduce((s,l)=>s+l.cost*(l.currency==='USD'?rate:1),0)
 const ok=o.every(l=>l.value!=null),p=ok?sum(o,'pnl'):null,r=c.every(l=>l.pnl!=null)?sum(c,'pnl'):null
 return {n,count:o.length,basis,v:ok?sum(o,'value'):null,p,roi:p!=null&&basis?p/basis*100:NaN,g:ok?o.reduce((s,l)=>s+Math.abs(l.value),0):null,r,total:r!=null&&p!=null?r+p:null,ex:c.length,win:r!=null&&c.length?100*c.filter(l=>l.pnl>0).length/c.length:NaN}
 }
 let all=summary({n:strategy?'All strategies':'Total',o:open,c:closed}),rows=[...groups.values()].map(summary).sort((a,b)=>b.g-a.g)
 write(strategy?'stCount':'acCount',rows.length+(strategy?' strategies':' accounts'))
 let header=grid.createTHead();grid.replaceChildren(header);header.replaceChildren()
 let tr=header.insertRow()
 for(let h of [strategy?'Strategy':'Account','Open lots','Invested ₹','Current ₹','Unrealized P&L','Open return',...strategy?['Exits','Win rate','Realized P&L','Total P&L']:['Weight']])tr.append(node('th',h))
 let body=grid.createTBody()
 function paint(a,i,total=false){
 const row=(total?grid.createTFoot():body).insertRow()
 row.style.setProperty('--accent',total?'var(--blue)':palette[i%palette.length])
 function put(t,v){let d=row.insertCell();d.textContent=t;if(v!=null)d.className=tone(v);return d}
 let label=row.insertCell();if(!total)label.append(node('i',''));label.append(a.n)
 put(a.count);put(fmt(a.basis,'INR'));put(fmt(a.v,'INR'));put(fmt(a.p,'INR'),a.p)
 let ret=put('',a.roi);ret.append(Object.assign(node('span',pct(a.roi)),{className:'roi'}))
 if(strategy){put(a.ex);put(pct(a.win));put(fmt(a.r,'INR'),a.r);put(fmt(a.total,'INR'),a.total)}
 else{let w=all.g?a.g/all.g*100:NaN,d=put(pct(w));if(!total&&Number.isFinite(w)){let bar=node('span',''),b=node('b','');bar.className='weightbar';b.style.width=w+'%';bar.append(b);d.append(bar)}}
 }
 rows.forEach((a,i)=>paint(a,i));paint(all,0,true)
}

async function start(){
 let hash=new URLSearchParams(location.hash.slice(1));history.replaceState(null,'','/')
 token=hash.get('access_token')||sessionStorage.getItem('session')||''
 if(!token){$('gate').hidden=false;message(hash.has('error')?'Link expired. Request a fresh one.':'');return}
 try{await request('/auth/v1/user')}catch(e){sessionStorage.removeItem('session');token='';$('gate').hidden=false;message('Could not verify this session. Request a fresh sign-in link.');return}
 $('logout').hidden=false;sessionStorage.setItem('session',token);await load()
}
start().catch(e=>message(e.message))