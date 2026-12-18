"use strict";
const $=id=>document.getElementById(id);
const local=document.documentElement.dataset.local==="true";
const repo="https://github.com/BasheerAhmedshk/Runbench";
const paths={
  overview:"M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  samples:"M9 5h12M9 12h12M9 19h12M3 5h1M3 12h1M3 19h1",
  compare:"M4 4h6v16H4zM14 4h6v10h-6z",
  hardware:"M5 5h14v14H5zM9 9h6v6H9zM9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3M19 9h3m-3 6h3",
  play:"M6 4l13 8-13 8z",book:"M12 6C9 4 6 4 2 5v14c4-1 7-1 10 1 3-2 6-2 10-1V5c-4-1-7-1-10 1v14",
  github:"M9 22v-4c-4 1.3-4-2-6-2.5M15 22v-4.2a3.5 3.5 0 0 0-1-2.6c3-.3 6-1.5 6-6A4.6 4.6 0 0 0 19 6c.5-1.1.5-2.5-.1-3.7C17.5 2.2 16 3 15 3.8a13 13 0 0 0-6 0C7.9 3 6.4 2.2 5 2.3A5.1 5.1 0 0 0 5 6a4.6 4.6 0 0 0-1 3.2c0 4.5 3 5.7 6 6a3.6 3.6 0 0 0-1 2.6",
  upload:"M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5",
  download:"M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5",down:"m6 9 6 6 6-6",close:"m6 6 12 12M18 6 6 18",
  speed:"M3 18a10 10 0 1 1 18 0H3zm9-5 5-5M12 13v.1",clock:"M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0",
  bolt:"M14 2 4 14h7l-1 8 10-12h-7z",stack:"M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5",
  check:"m4 12 5 5L20 6",tick:"M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M8 12l3 3 5-6",
  bars:"M4 20V9m5 11V4m5 16v-7m5 7V6",right:"m10 6 6 6-6 6",time:"M9 2h6m-3 3v2m7 0 2-2m-9 8 4-4M20 13a8 8 0 1 1-16 0 8 8 0 1 1 16 0"
};
const icon=k=>`<svg aria-hidden="true" viewBox="0 0 24 24" fill="${k==="play"?"currentColor":"none"}" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[k]}"/></svg>`;
document.querySelectorAll("[data-i]").forEach(i=>i.innerHTML=icon(i.dataset.i));
const ic=k=>'<i>'+icon(k)+'</i>';
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const options=(items,selected)=>items.map(([k,v])=>`<option value="${esc(k)}" ${String(selected)===String(k)?"selected":""}>${esc(v)}</option>`).join("");
const palette=["#ff8752","#63c6fc","#b197fc","#5dd9af","#ffc053","#fa7298","#6b8afc","#d5ca8a"];
const dot=i=>`<span class="dot" style="--c:${palette[i]}"></span>`;
const names={overview:"Overview",samples:"Samples",compare:"Compare",hardware:"Environment"};
const num=(v,d=0)=>v.toLocaleString("en-US",{maximumFractionDigits:d,minimumFractionDigits:d});
const speed=v=>num(v,v<100?2:v<1000?1:0);
const ms=v=>num(v,v<.01?4:v<1?3:v<100?2:1);
function bytes(n){
  const i=Math.min(4,Math.floor(Math.log(Math.max(n,1))/Math.log(1024)));
  return num(n/1024**i,1)+" "+["B","KiB","MiB","GiB","TiB"][i];
}
function median(xs){
  const a=[...xs].sort((x,y)=>x-y);
  return (a[Math.floor(a.length/2)]+a[Math.floor((a.length-1)/2)])/2;
}
const fields=["tps","ttft_ms","total_ms","memory_bytes"];
const measure=(k,v)=>k==="tps"?speed(v)+" tok/s":k==="memory_bytes"?bytes(v):ms(v)+" ms";
const kv=(k,v)=>`<div class="kv"><span>${esc(k)}</span><b>${esc(v)}</b></div>`;
const reports=[window.exampleReport];
let report,configs,rows,best,page="overview",metric="tps",hidden=new Set(),sampleFilter="",search="",offset=0;
let timer,observer,worker,interval;
function toast(msg){
  $("toast").textContent=msg;$("toast").hidden=false;
  clearTimeout(timer);timer=setTimeout(()=>$("toast").hidden=true,4500);
}
function validate(d){
  if(!d||d.schema!==1||!Array.isArray(d.configs)||!d.configs.length||d.configs.length>8||
   !Number.isFinite(Date.parse(d.created))||!["source","engine","model","workload","memory","hardware"].every(k=>typeof d[k]==="string")||
   !Number.isInteger(d.repeats)||d.repeats<1) throw Error("Choose a Runbench report JSON file.");
  for(const c of d.configs){
    if(typeof c.name!=="string"||!c.settings||!Array.isArray(c.runs)||!c.runs.length||c.runs.length>1000||
       !c.runs.every(r=>r&&typeof r.prompt==="string"&&typeof r.output==="string"&&
       ["tokens","trial",...fields].every(k=>Number.isFinite(r[k])&&r[k]>=0&&r[k]<1e16)&&r.tps>0&&
       (r.cpu_percent==null||Number.isFinite(r.cpu_percent))&&(r.vram_bytes==null||Number.isFinite(r.vram_bytes)))) throw Error("Report contains invalid samples.");
  }
  return d;
}
function activate(d){
  report=validate(d);
  configs=d.configs.map((c,i)=>({...c,i,...Object.fromEntries(fields.map(k=>[k,median(c.runs.map(r=>r[k]))]))}));
  best=configs.reduce((a,b)=>a.tps>=b.tps?a:b);
  rows=configs.flatMap(c=>c.runs.map(r=>({...r,i:c.i})));
  hidden=new Set();metric="tps";sampleFilter=search="";offset=0;
  render();
}
function addReport(d){
  validate(d);reports.push(d);
  if(location.hash!=="#overview")location.hash="overview";
  page="overview";activate(d);
  toast("Report loaded. Export JSON to keep a copy.");
}
function render(){
  observer?.disconnect();
  page=Object.keys(names).includes(location.hash.slice(1))?location.hash.slice(1):"overview";
  $("nav").innerHTML=Object.entries(names).map(([k,v])=>`<a href="#${k}" class="${page===k?"active":""}">${ic(k)}${v}</a>`).join("");
  $("title").textContent={overview:"Inference benchmarks",samples:"Benchmark samples",compare:"Compare configurations",hardware:"Environment"}[page];
  const sep='<span class="sep">/</span>';
  $("meta").innerHTML=`<span class="tag">${ic("tick")} Measured</span>
    ${reports.length===1?esc(report.model):`<select id="dataset" aria-label="Report">${options(reports.map((r,i)=>[i,(i+1)+". "+r.model+" · "+r.source]),reports.indexOf(report))}</select>`}
    ${sep}${esc(report.source)}${sep}${new Date(report.created).toLocaleString("en-GB",{day:"numeric",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit"})}`;
  if($("dataset"))$("dataset").onchange=e=>activate(reports[Number(e.target.value)]);
  ({overview,samples,compare,hardware})[page]();
}
function spark(values,i){
  const low=Math.min(...values),range=Math.max(.00001,Math.max(...values)-low);
  const pts=values.map((v,j)=>[j*100/Math.max(1,values.length-1),31-(v-low)*25/range]);
  if(i===3)return `<svg class="spark" viewBox="0 0 100 36" preserveAspectRatio="none" aria-hidden="true">${pts.map(([x,y])=>`<rect x="${x*.97}" y="${y-3}" width="3" height="${38-y}" rx="1.4" fill="var(--c)" opacity=".84"/>`).join("")}</svg>`;
  const d="M"+pts.map(p=>p.join(",")).join(" L");
  return `<svg class="spark" viewBox="0 0 100 36" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="s${i}" x2="0" y2="1"><stop stop-color="var(--c)" stop-opacity=".35"/><stop offset="1" stop-color="var(--c)" stop-opacity="0"/></linearGradient></defs><path d="${d} L100,36 H0Z" fill="url(#s${i})"/><path d="${d}" fill="none" stroke="var(--c)" stroke-width="1.7" stroke-linejoin="round"/></svg>`;
}
function overview(){
  const data=[
    ["speed","Throughput",speed(best.tps),"tok/s","Fastest median","tps"],
    ["bolt","First token",ms(best.ttft_ms),"ms","Median latency","ttft_ms"],
    ["time","Response time",ms(best.total_ms),"ms","Median duration","total_ms"],
    ["stack","Total samples",num(rows.length),"",configs.length+" configuration"+(configs.length>1?"s":""),"tokens"]
  ];
  $("view").innerHTML=`<div class="cards">${data.map(([k,title,v,u,sub,f],i)=>`<div class="panel card" style="--c:${palette[i]}" title="${esc(i===3?"Bars show generated token counts":"Samples from "+best.name)}"><div class="klabel">${ic(k)}${title}</div><div class="value">${v}<small>${u}</small></div><div class="note">${sub}</div>${spark(best.runs.slice(-20).map(r=>r[f]),i)}</div>`).join("")}</div>
  <div class="mainpanels"><div class="panel plot">
  <div class="row"><h2 id="chartname"></h2><select id="metric" aria-label="Chart metric">${options([["tps","Throughput"],["ttft_ms","First token"],["total_ms","Response time"]],metric)}</select></div>
  <div class="legend" id="legend"></div>
  <div class="plotarea" id="graph" tabindex="0" role="img" aria-label="Inference performance by sample. Use arrow keys to inspect values."></div>
  </div>${ranking()}</div>
  <div class="panel"><div class="row tabletop"><div class="titleline"><h2>Configurations</h2><span class="pill">${configs.length}</span></div><a href="#samples" class="link">View samples</a></div>
  <div class="scroll"><table><thead><tr><th>Configuration</th><th>Throughput</th><th>First token</th><th>Response time</th><th>${esc(report.memory)}</th><th>Samples</th><th></th></tr></thead>
  <tbody>${configs.map(c=>`<tr data-c="${c.i}" tabindex="0"><td>${dot(c.i)}${esc(c.name)}${best===c?'<span class="badge">Fastest</span>':""}</td><td class="${best===c?"best":""}">${measure("tps",c.tps)}</td><td>${ms(c.ttft_ms)} ms</td><td>${ms(c.total_ms)} ms</td><td>${bytes(c.memory_bytes)}</td><td>${c.runs.length}</td><td>${ic("right")}</td></tr>`).join("")}</tbody></table></div></div>
  <p class="copy tiny">${report.engine==="Runbench JS"?"DeskMini is a 28,512-parameter teaching model trained on 12 fixed prompts. Its speed does not predict full-size LLM performance. ":""}Latency cards use the fastest configuration. All summary metrics are medians.</p>`;
  $("metric").onchange=e=>{metric=e.target.value;plot()};
  observer=new ResizeObserver(plot);observer.observe($("graph"));plot();
}
function ranking(){
  const order=[...configs].sort((a,b)=>a.memory_bytes-b.memory_bytes);
  const max=order.at(-1).memory_bytes, min=order[0].memory_bytes;
  let insight=report.memory==="Weight storage"?`<strong>${num(100*(1-min/max),1)}% smaller</strong> weight storage with ${esc(order[0].name.split(" · ")[0])} compared with FP32.`:"Host memory includes other active applications.";
  if(!max||order.length<2||!Number.isFinite(100*(1-min/max))) insight="Memory is shown for the selected runtime.";
  return `<div class="panel ranking"><h2>${esc(report.memory)}</h2><div class="note">${report.memory==="Weight storage"?"Model weights and quantization scales":"Median peak host usage during inference"}</div>
  <div class="bars">${order.map(c=>`<div style="--c:${palette[c.i]}"><div class="row"><span class="long" title="${esc(c.name)}">${esc(c.name)}</span><strong>${bytes(c.memory_bytes)}</strong></div>
  <div class="track"><div style="width:${c.memory_bytes/Math.max(max,1)*100}%"></div></div></div>`).join("")}</div>
  <div class="insight">${ic("bolt")}<span>${insight}</span></div></div>`;
}
function plot(){
  const el=$("graph"); if(!el)return;
  $("chartname").textContent=metric==="tps"?"Token throughput":metric==="ttft_ms"?"Time to first token":"Response time";
  $("legend").innerHTML=configs.map(c=>`<button class="legenditem ${hidden.has(c.i)?"off":""}" data-toggle="${c.i}" aria-pressed="${!hidden.has(c.i)}">${dot(c.i)}${esc(c.name)}</button>`).join("");
  const visible=configs.filter(c=>!hidden.has(c.i));
  const values=visible.flatMap(c=>c.runs.map(r=>r[metric]));
  const w=el.clientWidth,h=el.clientHeight;
  if(w<100)return;
  const max=Math.max(.001,...values),base=10**Math.floor(Math.log10(max/5));
  const step=[1,1.5,2,2.5,3,4,5,6,8,10].find(v=>v*base*5>=max)*base;
  const n=Math.max(...visible.map(c=>c.runs.length));
  const left=51,right=w-12,top=22,bottom=h-28;
  const X=j=>left+j*(right-left)/Math.max(1,n-1),Y=v=>bottom-(bottom-top)*v/(step*5);
  const label=v=>v>=1000?+(v/1000).toFixed(1)+"k":+v.toFixed(5);
  let svg=`<text x="0" y="10">${metric==="tps"?"tok/s":"ms"}</text>`;
  for(let j=0;j<=5;j++)svg+=`<text x="${left-11}" y="${Y(step*j)+4}" text-anchor="end">${label(step*j)}</text><path d="M${left} ${Y(step*j)}H${right}" stroke="#34353e" stroke-dasharray="3 4"/>`;
  const ticks=Math.min(n,w>520?7:4);
  for(let j=0;j<ticks;j++){
    const a=Math.round((n-1)*j/Math.max(1,ticks-1));
    svg+=`<text x="${X(a)}" y="${h-4}" text-anchor="middle">${String(a+1).padStart(2,"0")}</text>`;
  }
  for(const c of visible.slice().reverse()){
    const pts=c.runs.map((r,j)=>[X(j),Y(r[metric])]);
    let d="M"+pts[0].join(" ");
    for(let j=1;j<pts.length;j++){
      const [x,y]=pts[j], [a,b]=pts[j-1],m=(a+x)/2;
      d+=`C${m} ${b} ${m} ${y} ${x} ${y}`;
    }
    svg+=`<defs><linearGradient id="g${c.i}" x2="0" y2="1"><stop stop-color="${palette[c.i]}" stop-opacity=".14"/><stop offset="1" stop-color="${palette[c.i]}" stop-opacity="0"/></linearGradient></defs><path d="${d} V${bottom} H${left} Z" fill="url(#g${c.i})"/><path d="${d}" fill="none" stroke="${palette[c.i]}" stroke-width="2.1"/><circle cx="${pts.at(-1)[0]}" cy="${pts.at(-1)[1]}" r="3" fill="${palette[c.i]}"/>`;
  }
  el.innerHTML=`<svg>${svg}<g id="cross"></g></svg><div class="tip" id="tip" hidden></div>`;
  let pos=0;
  function focus(j){
    pos=Math.min(n-1,Math.max(0,j));
    const x=X(pos),cs=visible.filter(c=>c.runs[pos]);
    $("cross").innerHTML=`<path d="M${x} ${top}V${bottom}" stroke="#9499ab" stroke-dasharray="4 4"/>`+cs.map(c=>`<circle cx="${x}" cy="${Y(c.runs[pos][metric])}" r="4" stroke="#131419" stroke-width="1.5" fill="${palette[c.i]}"/>`).join("");
    const t=$("tip");t.hidden=false;
    t.innerHTML="<strong>Sample "+(pos+1)+"</strong>"+cs.map(c=>`<div>${dot(c.i)}${esc(c.name)} &nbsp; ${measure(metric,c.runs[pos][metric])}</div>`).join("");
    t.style.left=Math.max(0,x+t.offsetWidth+14>w?x-t.offsetWidth-12:x+12)+"px";
  }
  el.onpointermove=e=>focus(Math.round((e.clientX-el.getBoundingClientRect().left-left)/(right-left)*(n-1)));
  el.onpointerleave=el.onblur=()=>{$("cross").innerHTML="";$("tip").hidden=true};
  el.onkeydown=e=>{if(["ArrowRight","ArrowLeft"].includes(e.key)){e.preventDefault();focus(pos+(e.key==="ArrowRight"?1:-1))}};
}

function modal(title,content){
  $("modalTitle").textContent=title;$("modal").innerHTML=content;
  $("dialog").showModal();$("dialog").scrollTop=0;
}
function configDetail(i){
  const c=configs[i];
  modal(c.name,kv("Median throughput",measure("tps",c.tps))+kv("Median first token",ms(c.ttft_ms)+" ms")+
    kv("Median response",ms(c.total_ms)+" ms")+kv(report.memory,bytes(c.memory_bytes))+
    Object.entries(c.settings).map(([k,v])=>kv(k.replaceAll("_"," "),v)).join("")+
    (c.runs[0].match!=null?kv("Training answer matches",c.runs.filter(r=>r.match).length+" / "+c.runs.length):"")+
    '<button class="primary" id="goSamples">Inspect samples</button>');
  $("goSamples").onclick=()=>{sampleFilter=String(i);search="";offset=0;$("dialog").close();location.hash="samples"};
}
function samples(){
  $("view").innerHTML=`<div class="panel"><div class="row tabletop"><h2>All samples</h2><div class="combo">
    <input type="search" id="search" placeholder="Search prompts or outputs" aria-label="Search samples" value="${esc(search)}">
    <select id="filter" aria-label="Configuration">${options([["","All configurations"],...configs.map(c=>[c.i,c.name])],sampleFilter)}</select></div></div>
    <div class="scroll"><table><thead><tr><th>Prompt</th><th>Configuration</th><th>Trial</th><th>Tokens</th><th>Throughput</th><th>First token</th><th></th></tr></thead><tbody id="results"></tbody></table></div>
    <div class="row tabletop"><span class="note" id="count"></span><div class="actions"><button id="prev">Previous</button><button id="next">Next</button></div></div></div>`;
  $("search").oninput=e=>{search=e.target.value;offset=0;list()};
  $("filter").onchange=e=>{sampleFilter=e.target.value;offset=0;list()};
  $("prev").onclick=()=>{offset-=12;list()};$("next").onclick=()=>{offset+=12;list()};list();
}
function list(){
  const a=rows.filter(r=>(sampleFilter===""||String(r.i)===sampleFilter)&&(r.prompt+" "+r.output).toLowerCase().includes(search.toLowerCase()));
  $("results").innerHTML=a.slice(offset,offset+12).map(r=>`<tr tabindex="0" data-r="${rows.indexOf(r)}"><td><div class="long">${esc(r.prompt.replace("suggest a first diagnostic step for ",""))}</div></td><td>${dot(r.i)}${esc(configs[r.i].name)}</td><td>${r.trial}</td><td>${r.tokens}</td><td>${measure("tps",r.tps)}</td><td>${ms(r.ttft_ms)} ms</td><td>${ic("right")}</td></tr>`).join("");
  $("count").textContent=a.length?(offset+1)+"–"+Math.min(offset+12,a.length)+" of "+a.length:"No matching samples";
  $("prev").disabled=!offset;$("next").disabled=offset+12>=a.length;
}
function sampleDetail(index){
  const r=rows[index];
  modal("Sample details",`<p>${esc(configs[r.i].name)} · Trial ${r.trial}</p><h3>Prompt</h3><p>${esc(r.prompt)}</p>
    <h3>Model output</h3><pre>${esc(r.output||"(No visible text)")}</pre>`+
    kv("Tokens generated",r.tokens)+fields.map(k=>kv(({tps:"Throughput",ttft_ms:"Time to first token",total_ms:"Total response",memory_bytes:report.memory})[k],measure(k,r[k]))).join("")+
    (r.cpu_percent!=null?kv("Host CPU",r.cpu_percent+"%"):"")+(r.vram_bytes!=null?kv("Model VRAM",bytes(r.vram_bytes)):"")+
    (r.match!=null?kv("Exact training answer",r.match?"Yes":"No"):""));
}
function compare(){
  if(configs.length<2){$("view").innerHTML='<div class="panel pad">Run or import a report with at least two configurations to compare.</div>';return}
  const opts=configs.map(c=>[c.i,c.name]);
  $("view").innerHTML=`<div class="two">${["Baseline","Candidate"].map((name,i)=>`<div class="panel pad"><h2>${name}</h2><label class="field"><select id="cfg${i}" aria-label="${name}">${options(opts,i?best.i:configs.findLast(c=>c!==best).i)}</select></label></div>`).join("")}</div><div class="two" id="diff"></div><div class="panel pad" id="quality"></div>`;
  $("cfg0").onchange=$("cfg1").onchange=diff;diff();
}
function diff(){
  const [a,b]=[$("cfg0"),$("cfg1")].map(s=>configs[s.value]);
  const labels=["Throughput","Time to first token","Response time",report.memory];
  $("diff").innerHTML=fields.map((k,j)=>{
    const delta=a[k]?(b[k]-a[k])*100/a[k]:null;
    return `<div class="panel pad"><h2>${esc(labels[j])}</h2><div class="comp">${measure(k,b[k])}</div><span class="${delta*(j===0?1:-1)>0?"best":"note"}">${delta==null?"No baseline":(delta>0?"+":"")+num(delta,1)+"%"}</span> <span class="note">vs. ${measure(k,a[k])} baseline</span></div>`;
  }).join("");
  const pairs=a.runs.map(r=>[r,b.runs.find(s=>s.prompt===r.prompt&&s.trial===r.trial)]).filter(p=>p[1]);
  const matches=pairs.filter(([a,b])=>a.output===b.output).length;
  $("quality").innerHTML=`<h2>Output consistency</h2><p>${matches} of ${pairs.length} paired samples returned identical text. Exact agreement does not measure correctness.</p><p>Median throughput ratio <strong>${num(b.tps/a.tps,2)}×</strong> for the candidate relative to the baseline.</p>`;
}
function hardware(){
  $("view").innerHTML=`<div class="two"><div class="panel pad"><h2>Measurement environment</h2>
  ${kv("Source",report.source)+kv("Worker",report.hardware)+kv("Engine",report.engine)+kv("Model",report.model)+kv("Workload",report.workload)+kv("Trials per prompt",report.repeats)+kv("Recorded UTC",new Date(report.created).toISOString())}</div>
  <div class="panel pad"><h2>Execution setup</h2><p>${local?"The dashboard is connected to a local Python runner.":"This hosted dashboard runs DeskMini in a browser worker. Imported reports stay in this tab."}</p>
  <h3>Full-size models</h3><p>Start the Python runner beside Ollama or llama.cpp on a laptop or VM. Use the runner’s dashboard, or import its JSON here.</p>
  <pre>docker compose up -d --build
docker compose exec ollama ollama pull qwen2.5:0.5b</pre>
  <p>Open http://127.0.0.1:8000 on the runner host.</p><a href="${repo}" target="_blank" rel="noopener">View setup instructions</a></div></div>
  <div class="panel pad"><h2>Configuration settings</h2>${configs.map(c=>`<h3>${dot(c.i)} ${esc(c.name)}</h3><p>${esc(Object.entries(c.settings).map(([k,v])=>k+" = "+v).join("  ·  "))}</p>`).join("")}</div>`;
}
function guide(){
  modal("Measurement guide",`<h3>Run a benchmark</h3><p>Use the browser test for a quick CPU comparison. The included DeskMini model is a small, single-head transformer, trained on 12 support prompts. All tests use greedy decoding. Each sample averages eight generations, after 16 warm-ups per configuration.</p>
  <h3>Reading the results</h3><p>Each chart line follows one configuration in sample order. Select a legend label to hide a line. Rates are tokens per second. The browser timer excludes the first token from decode speed. Server reports use runtime token and duration counters.</p>
  <p>First-token latency starts at generation or HTTP request and ends at the first token or nonempty streamed fragment, including reasoning. Response time includes the first token. Very short browser timings can be limited by clock resolution.</p>
  <h3>What changes?</h3><p>KV caching reuses earlier keys and values. INT8 and INT4 compress the projection weights, with floating-point accumulation. Weight storage excludes the KV cache, temporary arrays and process memory. The local runner samples total host memory separately.</p>
  <h3>Run a larger model</h3><p>Use the <a href="${repo}" target="_blank" rel="noopener">Python or Docker setup</a> to benchmark local models and import a report here. Export before closing the tab. This dashboard keeps reports in memory only.</p>`);
}
$("method").onclick=$("guide").onclick=guide;
$("close").onclick=()=>$("dialog").close();
$("dialog").onclose=()=>{worker?.terminate();clearInterval(interval)};
$("view").onclick=e=>{
  const t=e.target.closest("[data-c],[data-r],[data-toggle]");if(!t)return;
  if(t.hasAttribute("data-toggle")){
    const i=Number(t.dataset.toggle);
    if(hidden.has(i))hidden.delete(i);else if(hidden.size<configs.length-1)hidden.add(i);else hidden.clear();
    plot();document.querySelector('[data-toggle="'+i+'"]').focus();
  }else if(t.hasAttribute("data-c"))configDetail(Number(t.dataset.c));else sampleDetail(Number(t.dataset.r));
};
$("view").onkeydown=e=>{if(e.key==="Enter"&&e.target.matches("tr"))e.target.click()};
function csv(){
  const fields=["configuration","prompt","trial","tokens","tps","ttft_ms","total_ms","memory_bytes","cpu_percent","vram_bytes","match","output"];
  const quote=x=>{let s=String(x??"");if(/^[\s]*[=+@-]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"'};
  return [fields.join(","),...rows.map(r=>fields.map(k=>quote(k==="configuration"?configs[r.i].name:r[k])).join(","))].join("\r\n");
}
function menu(open){
  $("exports").hidden=!open;$("export").setAttribute("aria-expanded",open);
}
document.addEventListener("click",e=>{
  const k=e.target.closest("[data-save]")?.dataset.save;
  menu(!!e.target.closest("#export")&&$("exports").hidden);
  if(!k)return;
  if(k==="print"){window.print();return}
  const link=document.createElement("a");
  link.href=URL.createObjectURL(new Blob([k==="json"?JSON.stringify(report,null,2):csv()],{type:k==="json"?"application/json":"text/csv;charset=utf-8"}));
  link.download="runbench-"+new Date(report.created).toISOString().slice(0,10)+"."+k;
  link.click();setTimeout(()=>URL.revokeObjectURL(link.href),5000);
});
document.addEventListener("keydown",e=>{if(e.key==="Escape")menu(false)});
$("import").onclick=()=>$("file").click();
$("file").onchange=async e=>{
  const f=e.target.files[0];e.target.value="";if(!f)return;
  try{if(f.size>12e6)throw Error("Choose a report under 12 MB.");addReport(JSON.parse(await f.text()))}
  catch(err){toast(err instanceof SyntaxError?"Invalid JSON file.":err.message)}
};

async function api(url,body){
  const res=await fetch("/api/"+url,{method:body?"POST":"GET",headers:{"X-Runbench":"1","Content-Type":"application/json"},body:body?JSON.stringify(body):undefined});
  const data=await res.json();
  if(!res.ok)throw Error(typeof data.detail==="string"?data.detail:"Check your benchmark settings.");
  return data;
}
function finish(data){
  $("dialog").close();addReport(data);
}
function failed(message){
  $("modal").innerHTML='<p class="error">'+esc(message)+'</p><button class="primary" id="retry">Back to setup</button>';
  $("retry").onclick=setup;
}
function busy(label){
  $("modal").innerHTML='<p id="progressLabel">'+esc(label)+'</p><progress id="progress" max="100" value="0"></progress><p id="hint"></p>';
}
async function poll(){
  try{
    const s=await api("status");if(!$("dialog").open)return;
    if(s.status==="running"){
      $("progress").value=100*s.done/s.total;$("progressLabel").textContent=s.label+" · "+s.done+" / "+s.total;return;
    }
    clearInterval(interval);
    if(s.status==="complete")finish(s.report);else failed(s.error||"No active benchmark.");
  }catch(e){clearInterval(interval);failed(e.message)}
}
async function settings(){
  const type=$("runtime").value;
  $("start").disabled=false;
  if(type==="browser"){
    $("params").innerHTML='<p>Run DeskMini on this device. Compare cached FP32, INT8 and INT4 against uncached FP32 across 12 prompts.</p>'+kv("Compute","Browser CPU")+kv("Model size","28,512 parameters");
  }else if(!local){
    $("params").innerHTML=`<p>The hosted dashboard cannot reach your local model server. Start Runbench on the same machine as ${esc(type)} and open the local dashboard.</p><pre>python -m pip install -r requirements.txt
python -m uvicorn app:app --port 8000</pre><p>Open http://127.0.0.1:8000 to run a benchmark. You can import the exported JSON here.</p><p><a href="${repo}" target="_blank" rel="noopener">Get the project and instructions</a></p>`;
  }else{
    $("params").innerHTML="<p>Loading installed models…</p>";$("start").disabled=true;
    try{
      const list=await api("models/"+type);
      if($("runtime")?.value!==type)return;
      if(!list.length)throw Error("No local models found. Load a model and try again.");
      $("params").innerHTML=`<label class="field">Model<select id="model">${options(list.map(m=>[m,m]),list[0])}</select></label><label class="field">Maximum output tokens<input id="tokens" type="number" value="64" min="8" max="512" required></label>`+
        (type==="ollama"?'<label class="field">CPU threads per test, separated by commas<input id="threads" placeholder="Auto, or enter 2,4,8"></label><label class="field">Context length<input id="context" type="number" min="256" max="32768" value="2048" required></label>':"");
      $("start").disabled=false;
    }catch(e){if($("runtime")?.value===type)$("params").innerHTML='<p class="error">'+esc(e.message)+'</p>'}
  }
  $("trials").hidden=$("start").hidden=type!=="browser"&&!local;
}
function setup(){
  modal("Run benchmark",`<form id="setup"><label class="field">Runtime<select id="runtime"><option value="browser">DeskMini · Browser CPU</option><option value="ollama">Ollama · Local runner</option><option value="llama.cpp">llama.cpp · Local runner</option></select></label><div id="params"></div>
  <div id="trials"><label class="field">Trials per prompt<select id="repeats"><option value="1">1 trial</option><option value="3">3 trials</option><option value="5">5 trials</option></select></label></div>
  <button class="primary" id="start">${ic("play")} Start benchmark</button></form>`);
  $("runtime").onchange=settings;settings();
  $("setup").onsubmit=async e=>{
    e.preventDefault();
    const engine=$("runtime").value,repeats=Number($("repeats").value);
    if(engine==="browser"){
      busy("Warming up the browser CPU…");
      $("hint").textContent="Keep this tab active. Close to cancel.";
      try{
        worker=new Worker("worker.js");
        worker.onmessage=e=>{
          if(e.data.report)finish(e.data.report);
          else {$("progress").value=100*e.data.done/e.data.total;$("progressLabel").textContent="Running sample "+e.data.done+" of "+e.data.total}
        };
        worker.onerror=()=>failed("The browser worker could not start. Use the hosted page or localhost.");
        worker.postMessage({repeats});
      }catch(err){failed(err.message)}
    }else{
      const input=$("threads")?.value.trim();
      const body={engine,repeats,models:[$("model").value],tokens:Number($("tokens").value),threads:input?input.split(",").map(Number):[],context:Number($("context")?.value||2048)};
      busy("Starting the local runner…");$("hint").textContent="If you close this window, the runner will still save results to disk.";
      try{await api("run",body);if($("dialog").open)interval=setInterval(poll,1000)}catch(err){failed(err.message)}
    }
  };
}
$("new").onclick=setup;
window.addEventListener("hashchange",()=>{render();window.scrollTo(0,0)});
activate(window.exampleReport);

