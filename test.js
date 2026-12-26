'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {parse,money,fmt,compare,csv}=require('./src/compare');
const make=(rows)=>({header:true,id:0,amount:1,data:parse('id,amount\n'+rows)});
const run=(a,b,split)=>compare([make(a),make(b)], split);
test('integer cents, refunds, large totals, invalid data',()=>{
  assert.equal(money('￥1,235.67'),123567n);
  assert.equal(money('0.1')+money('0.20'),30n);
  assert.equal(fmt(money('-88000000123456.67')),'-88,000,000,123,456.67');
  for (const v of ['12,34','0.000','','+5','12.9元','1e2','Infinity','NaN','=1+3']) assert.equal(money(v),null);
});
test('physical source lines, quotes, BOM and line endings',()=>{
  const rows=parse('\uFEFFid,total,comment\r\n"a,b",5,"ab""cd\r\nef"\r\n003,2,');
  assert.deepEqual(rows[1],{line:2,row:['a,b','5','ab"cd\nef']});
  assert.equal(rows[2].line,4);
  assert.throws(()=>parse('a,b\n"abc,12'));
  assert.throws(()=>parse('a,b\n"abc"c,12'));
  assert.equal(parse('key\tamt\n00001\t-2.50')[1].row[0],'00001');
});
test('same key on three lines stays blocked, unless split is explicit',()=>{
  const a='009,40\n009,-8\n009,9\n2,20', b='009,41\n2,2';
  const blocked=run(a,b); assert.equal(blocked.counts.duplicate,1);
  assert.equal(blocked.rows.find(r=>r.key==='009').sides[0].length,3);
  assert.equal(blocked.delta,1800n);
  assert.equal(run(a,b,true).counts.equal,1);
});
test('opposite differences do not hide each other',()=>{
  const r=run('a,10\nb,20\nc,19','a,9.9\nb,20.1\nd,19');
  assert.equal(r.delta,0n);assert.equal(r.absolute,20n);
  assert.equal(r.shortfall,10n);assert.equal(r.surplus,10n);
  assert.deepEqual(r.counts,{diff:2,left:1,right:1,duplicate:0,invalid:0,equal:0});
});
test('opposite gaps by store stay distinct even when net and gross totals match',()=>{
  const a={id:1,scope:0,amount:2,fee:3,adjust:4,header:true,data:parse('store,id,amount,fee,adj\nS,00123,156.80,6.80,0\nN,00123,86.00,4.00,2\nS,00126,40,2,0\nS,00126,-8,-0.40,0')};
  const b={id:1,scope:0,amount:2,header:true,data:parse('store,id,paid\nS,00123,168\nN,00123,66\nS,00126,30.4')};
  const r=compare([a,b],'refund');
  assert.deepEqual([r.counts.diff,r.counts.equal,r.delta,r.absolute,r.shortfall,r.surplus],[2,1,0n,3600n,1800n,1800n]);
  assert.equal(r.summed,1);
});
test('shortfall and surplus exclude unmatched records and preserve single cents',()=>{
  const cases=[['x,1.01','x,1.00',1n,0n],['x,0','x,0.11',0n,11n],['x,0.10\ny,0.13','x,0.11\ny,0.1',3n,1n],['m,25','n,3',0n,0n]];
  for (const [a,b,missing,extra] of cases){
    const r=run(a,b);
    assert.deepEqual([r.shortfall,r.surplus,r.delta,r.absolute],[missing,extra,missing-extra,missing+extra]);
  }
});
test('blank IDs, malformed lines and scientific notation are not matches',()=>{
  const r=run(',5\n1e12,42\n001,10\nx,1,2\nz,abc',',5\n1e12,42\n1,10\nx,1\nz,1');
  assert.equal(r.counts.invalid,5);assert.equal(r.counts.equal,0);
  assert.equal(r.counts.left,1);assert.equal(r.counts.right,1);
});
test('export: neutral text, one amount per group, every original row',()=>{
  const r=run('=x,-2\n@t,1\n001,5','=x,-3\n@t,1\n001,5');
  const data=parse(csv(r.rows));
  assert.equal(data.length,7);assert.equal(data[1].row[1],"'=x");assert.equal(data[1].row[2],'-2.00');
  assert.equal(data[2].row[2],'');assert.equal(data[2].row[7],"'-3");
  assert.equal(data[5].row[1],"'001");
});
test('empty body and same-column selection are refused',()=>{
  assert.throws(()=>run('','x,5'));
  assert.throws(()=>compare([{...make('id,6'),amount:0},make('x,5')]));
});
test('30k rows per side keep the exact group count',()=>{
  const a=Array.from({length:30000},(_,i)=>i+',0.10').join('\n');
  assert.equal(run(a,a).counts.equal,30000);
  assert.throws(()=>make(a+'\n30000,5'));
});
test('stores have separate IDs, fee returns and signed adjustments reconcile to cents',()=>{
  const a={id:1,scope:0,amount:2,fee:3,adjust:4,header:true,data:parse('store,id,amount,fee,adj\nS,10,40,2,0\nS,10,-8,-0.4,0\nN,10,86,4,2')};
  const b={id:1,scope:0,amount:2,header:true,data:parse('store,id,paid\nN,10,66\nS,10,30.4')};
  const r=compare([a,b],'refund');
  assert.equal(r.counts.equal,1);assert.equal(r.summed,1);assert.equal(r.delta,1800n);
  assert.equal(r.rows[0].store,'N');
  assert.throws(()=>compare([a,{...b,scope:-1}]));
  assert.throws(()=>compare([{...a,fee:2},b]));
});
test('refund mode leaves duplicate sales, over-refunds and 3+ entries unresolved',()=>{
  for(const s of ['x,75\nx,75','x,30\nx,-31','x,12\nx,-1\nx,-1']){
    assert.equal(run(s,'x,150','refund').counts.duplicate,1);
  }
  assert.equal(run('x,5\nx,-5','x,0','refund').counts.equal,1);
});
test('empty fee and missing stores are not treated as zero or substitutes',()=>{
  const a={id:1,amount:2,scope:0,fee:3,header:true,data:parse('store,id,amount,fee\nS,10,40,\n,11,12,0')};
  const b={id:1,amount:2,scope:0,header:true,data:parse('store,id,paid\nS,10,40\n,11,12')};
  assert.equal(compare([a,b],'refund').counts.invalid,3);
});
