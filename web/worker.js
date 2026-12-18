importScripts("weights.js","engine.js");
self.onmessage=event=>{
  const report=runSuite(event.data.repeats,"Browser CPU",(done,total)=>postMessage({done,total}));
  postMessage({report});
};
