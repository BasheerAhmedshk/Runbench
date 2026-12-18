/* Dependency-free reference inference. Trains in Python, runs in a worker or Node. */
"use strict";
function unpack(bits) {
  const tensors = {};
  let bytes = 0;
  for (const [key,[rows,cols,payload]] of Object.entries(checkpoint.arrays)) {
    const raw = Uint8Array.from(atob(payload), x => x.charCodeAt(0));
    const floats = new Float32Array(raw.buffer);
    // Keep embedding and position lookups in float. Quantize each output channel.
    if (bits === 32 || key === "emb" || key === "pos") {
      tensors[key] = {data:floats, rows, cols, bits:32};
      bytes += raw.length;
      continue;
    }
    const scale = new Float32Array(cols);
    const data = new Uint8Array(rows * Math.ceil(cols * bits / 8));
    const limit = 2 ** (bits - 1) - 1;
    for (let j=0; j<cols; j++) {
      let max=0;
      for(let i=j;i<floats.length;i+=cols) max=Math.max(max, Math.abs(floats[i]));
      scale[j]=(max||1)/limit;
      for(let i=j;i<floats.length;i+=cols) {
        const q = Math.round(floats[i]/scale[j])+limit;
        if(bits===8) data[i]=q;
        else data[Math.floor(i/cols)*Math.ceil(cols/2)+(j>>1)] |= q << ((j&1)*4);
      }
    }
    bytes += data.byteLength + scale.byteLength;
    tensors[key] = {data, scale, rows, cols, bits};
  }
  return {tensors,bytes};
}

function project(x,{data,scale,cols,bits}) {
  const y = new Float32Array(cols);
  for(let i=0,k=0;i<x.length;i++) {
    const a=x[i];
    if(bits===32) for(let j=0;j<cols;j++) y[j]+=a*data[k++];
    else if(bits===8) for(let j=0;j<cols;j++) y[j]+=a*(data[k++]-127);
    else for(let j=0;j<cols;j+=2) {
      const pair=data[k++];
      y[j]+=a*((pair&15)-7);
      if(j+1<cols) y[j+1]+=a*((pair>>4)-7);
    }
  }
  if(scale) for(let j=0;j<cols;j++) y[j]*=scale[j];
  return y;
}

function nextToken(sequence, cache, w) {
  const d = checkpoint.d;
  let x;
  for(let i=cache.length;i<sequence.length;i++) {
    x = new Float32Array(d);
    for(let j=0;j<d;j++) x[j]=w.emb.data[sequence[i]*d+j]+w.pos.data[i*d+j];
    cache.push({key:project(x,w.k),value:project(x,w.v)});
  }
  const q = project(x,w.q);
  const logits = cache.map(({key})=>{
    let s=0;
    for(let j=0;j<d;j++) s+=key[j]*q[j];
    return s/Math.sqrt(d);
  });
  const max=Math.max(...logits);
  const scores = logits.map(s=>Math.exp(s-max));
  const total=scores.reduce((a,b)=>a+b,0);
  cache.forEach(({value},i)=>{
    for(let j=0;j<d;j++) x[j]+=scores[i]/total*value[j];
  });
  const hidden=project(x,w.up);
  for(let i=0;i<hidden.length;i++) hidden[i]=Math.max(0,hidden[i]);
  const out=project(hidden,w.down);
  for(let j=0;j<d;j++) out[j]+=x[j];
  const preds=project(out,w.head);
  return preds.indexOf(Math.max(...preds));
}

function decode(model, cached, prompt) {
  const tokens=prompt.split(" ").map(word=>checkpoint.words.indexOf(word));
  const result=[], cache=[];
  let first;
  const start=performance.now();
  while(tokens.length<=model.tensors.pos.rows) {
    const id=nextToken(tokens,cached?cache:[],model.tensors);
    if(!result.length) first=performance.now();
    tokens.push(id);
    result.push(checkpoint.words[id]);
    if(result.at(-1)===".") break;
  }
  const end=performance.now();
  return {text:result.join(" "), count:result.length, elapsed:end-start, ttft:first-start, generation:end-first};
}

function runSuite(repeats, source, notify=()=>{}) {
  const specs = [
    ["FP32 · KV cache",32,true],["INT8 · KV cache",8,true],
    ["INT4 · KV cache",4,true],["FP32 · No cache",32,false]
  ];
  const pack = specs.map(([name,bits,cached])=>({name,bits,cached,...unpack(bits)}));
  const report={schema:1,source,created:new Date().toISOString(),engine:"Runbench JS",
    model:"DeskMini · 28K", workload:"12 fixed IT support prompts", repeats,
    memory:"Weight storage",hardware:typeof process!=="undefined"?process.platform+" / "+process.arch+" · Node "+process.version:"Browser CPU · "+(navigator.hardwareConcurrency||"unknown")+" logical threads",
    configs:pack.map(m=>({name:m.name,settings:{precision:m.bits===32?"FP32":"INT"+m.bits,kv_cache:m.cached,weight_bytes:m.bytes},runs:[]}))};
  // Warm all kernels before timing. Rotate order to reduce systematic drift.
  for(let i=0;i<16;i++) for(const m of pack) decode(m,m.cached,checkpoint.prompts[i%12]);
  let done=0;
  for(let r=0;r<repeats;r++) for(const [p,prompt] of checkpoint.prompts.entries()) {
    for(let k=0;k<pack.length;k++) {
      const index=(k+p+r)%pack.length, m=pack[index];
      let ttft=0, total=0, decodeTime=0, decoded=0, count=0, text;
      // Aggregate short generations to reduce clock quantization in browsers.
      const batch=8;
      for(let b=0;b<batch;b++) {
        const a=decode(m,m.cached,prompt);
        ttft+=a.ttft; total+=a.elapsed; decodeTime+=a.generation;
        decoded+=a.count-1; count+=a.count; text=a.text;
      }
      const round=x=>Number(x.toFixed(5));
      report.configs[index].runs.push({prompt,trial:r+1,output:text.replace(" .","."),
        tokens:count/batch,ttft_ms:round(ttft/batch),total_ms:round(total/batch),
        tps:round(decoded/Math.max(.001,decodeTime)*1000),memory_bytes:m.bytes,
        match:text===checkpoint.targets[p],batch});
      notify(++done,48*repeats);
    }
  }
  return report;
}
if(typeof module!=="undefined") module.exports={runSuite,unpack,decode};

