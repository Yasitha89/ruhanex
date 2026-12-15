import assert from 'node:assert/strict';
import axios from 'axios';
import {getDesignsReport} from '../src/api/designsReportApi.js';
import {canAccessPage} from '../src/utils/permissions.js';
import {filterDesignSizes,uniqueDesignSizeBreakdown} from '../src/utils/designsReport.js';
const breakdown=uniqueDesignSizeBreakdown([
  {tileSize:'60x30',designs:[{designCode:'A'},{designCode:'B'},{designCode:'B'}]},
  {tileSize:'60x60',designs:[{designCode:'B'},{designCode:'C'}]},
  {tileSize:'120x80',designs:[{designCode:'B'},{designCode:'D'}]},
]);
assert.deepEqual(breakdown,{sizes:[{tileSize:'60x30',count:1},{tileSize:'60x60',count:1},{tileSize:'120x80',count:1}],multipleSizes:1});
assert.equal(breakdown.sizes.reduce((n,group)=>n+group.count,0)+breakdown.multipleSizes,4);
assert.deepEqual(uniqueDesignSizeBreakdown([]),{sizes:[],multipleSizes:0});
const groups=[{tileSize:'60x30',designs:[{designCode:'1TJ.PL'},{designCode:'1TJ.PL2'}]},{tileSize:'80x80',designs:[{designCode:'1TJ.PL'},{designCode:'6TM.MA'}]},{tileSize:'60x60',designs:[{designCode:'OTHER'}]}];
assert.deepEqual(filterDesignSizes(groups,' tj.pl ').map(g=>g.designs.length),[2,1]);
assert.deepEqual(filterDesignSizes(groups,'1tj.pl',true).map(g=>g.designs.map(d=>d.designCode)),[['1TJ.PL'],['1TJ.PL']]);
assert.deepEqual(filterDesignSizes(groups,'missing'),[]);assert.equal(filterDesignSizes(groups,'  '),groups);
assert.equal(groups[0].designs.length,2);
let request,response={success:true,month:'2026-12',totals:{designCount:0},sizes:[]};
axios.defaults.adapter=async config=>{request=config;return {data:response,status:200,statusText:'OK',headers:{},config};};
assert.equal((await getDesignsReport('2026-12')).totals.designCount,0);
assert.equal(request.url,'/api/api/reports/designs');assert.equal(request.withCredentials,true);assert.equal(request.params.month,'2026-12');
const controller=new AbortController();await getDesignsReport('2026-12',controller.signal);assert.equal(request.signal,controller.signal);
response={...response,month:'2026-11'};await assert.rejects(()=>getDesignsReport('2026-12'),/Invalid/);
response={success:false,error:'Unavailable'};await assert.rejects(()=>getDesignsReport('2026-12'),/Unavailable/);
for(const role of ['Admin','Manager'])assert.equal(canAccessPage(role,'/designs_report'),true);
for(const role of ['Engineer','Line Supervisor','JE','Glaze Operator','Keda Operator','Kiln Operator'])assert.equal(canAccessPage(role,'/designs_report'),false);
console.log('PASS: monthly authenticated API request, cancellation, stale/invalid response rejection and report role access. No network calls.');
