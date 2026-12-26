'use strict';
(() => {
  const $ = id=>document.getElementById(id);
  const node = (tag,text,cls='') => {
    const el = document.createElement(tag); el.textContent=text; el.className=cls; return el;
  };
  const demo = [
    '门店\t订单号\t实收金额\t服务费\t调账\n南店\t00123\t156.80\t6.80\t0\n北店\t00123\t86.00\t4.00\t2\n南店\t00125\t58.00\t3.00\t0\n南店\t00126\t40.00\t2.00\t0\n南店\t00126\t-8.00\t-0.40\t0\n南店\t00127\t75.00\t0\t0\n南店\t00127\t75.00\t0\t0\n北店\t00128\t29.90\t0\t0\n北店\t00129\t74.50\t0\t0',
    '门店\t商户单号\t到账金额\n南店\t00123\t150.00\n北店\t00123\t66.00\n南店\t00126\t30.40\n南店\t00127\t150.00\n北店\t00128\t29.90\n北店\t00129\t74.50\n北店\t00130\t28.00'
  ];
  const offset = [
    '门店\t订单号\t实收金额\t服务费\t调账\n南店\t00123\t156.80\t6.80\t0\n北店\t00123\t86.00\t4.00\t2\n南店\t00126\t40.00\t2.00\t0\n南店\t00126\t-8.00\t-0.40\t0',
    '门店\t商户单号\t到账金额\n南店\t00123\t168.00\n北店\t00123\t66.00\n南店\t00126\t30.40'
  ];
  let state, subset=[], page=0, filter='all', sample=false;
  const size=50;
  function invalidate() {
    $('warn').textContent=''; $('results').hidden=true; state=null; subset=[];
    ['body','stats','filters','summary','total','offset-note'].forEach(id=>$(id).replaceChildren());
    $('offset-note').hidden=true;
  }
  function tip(box,msg,bad=false){
    box.note.textContent=msg; box.note.className=bad?'note error':'note';
  }
  function prepare(box){
    invalidate();
    const prior=box.data && box.selects.map(s=>s.value);
    const headerText=box.data && JSON.stringify(box.data[0].row);
    box.selects.forEach(s=>s.replaceChildren());
    box.data=null;
    if(!box.text.value.trim()){tip(box,'可粘贴或选择 UTF-8 / GB18030 文件');return;}
    try {
      const data=Compare.parse(box.text.value);
      const header=$('header').checked;
      const names=data[0].row.map((name,i)=>header&&name?name:'第 '+(i+1)+' 列');
      for(const select of box.selects) {
        if(select===box.scope) select.add(new Option('不区分','-1'));
        if(select===box.fee||select===box.adjust) select.add(new Option('不使用','-1'));
        names.forEach((name,i)=>select.add(new Option((i+1)+' · '+name.slice(0,70),String(i))));
      }
      let id=names.findIndex(x=>/订单号|单号|流水号|交易号|order[_ ]?id/i.test(x));
      if(id<0) id=0;
      let amount=names.findIndex((x,i)=>i!==id&&/实收|到账|金额|应收|收款|amount|total/i.test(x));
      if(amount<0) amount=id===0?1:0;
      box.id.selectedIndex=id;box.amount.selectedIndex=amount;box.data=data;
      if(sample){
        box.scope.value='0';
        if(box.fee){box.fee.value='3';box.adjust.value='4';}
      } else if(prior && JSON.stringify(data[0].row)===headerText){
        box.selects.forEach((s,i)=>s.value=prior[i]);
      }
      tip(box,(data.length-Number(header))+' 条数据 · '+names.length+' 列，请确认所选字段');
    } catch(e){ tip(box,e.message,true); }
  }
  const boxes=['A','B'].map((side,i)=>{
    const div=node('article','');
    div.innerHTML='<div class="line"><h2><b>'+side+'</b>'+(i?'结算明细':'订单明细')+'</h2><label class="file">选择文件<input type="file" accept=".csv,.tsv,.txt" aria-label="导入表 '+side+'"></label></div>'+
      '<textarea spellcheck="false" autocomplete="off" aria-label="表 '+side+' 数据" placeholder="在此粘贴两列或多列数据&#10;订单号&#9;金额"></textarea>'+
      '<div class="map"><label>单号<select aria-label="表 '+side+' 单号列"></select></label><label>金额<select aria-label="表 '+side+' 金额列"></select></label><label>门店<select aria-label="表 '+side+' 门店列"></select></label></div>'+
      (i?'<p class="note">应结金额 = 表 A 金额 − 扣费 + 调账，与表 B 到账金额逐单核对。</p>':'<div class="map costs"><label>扣费<select aria-label="扣费列"></select></label><label>调账<select aria-label="调账列"></select></label></div>')+
      '<span class="note" role="status"></span>';
    $('inputs').append(div);
    const selects=Array.from(div.querySelectorAll('select'));
    const [id,amount,scope,fee,adjust]=selects;
    const box={selects,id,amount,scope,fee,adjust,text:div.querySelector('textarea'),file:div.querySelector('input'),note:div.querySelector('span.note'),rev:0};
    box.text.oninput=()=>{sample=false;box.rev++;prepare(box);};
    selects.forEach(s=>s.onchange=invalidate);
    box.file.onchange=async()=>{
      const f=box.file.files[0]; if(!f) return;
      const rev=++box.rev;
      box.file.value='';sample=false;box.text.value='';prepare(box);
      try {
        if (f.size>Compare.LIMIT) throw Error('超过 4 MB，请分批导入。');
        const bytes=await f.arrayBuffer(); if(rev!==box.rev) return;
        let s;
        try {s=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}
        catch {s=new TextDecoder('gb18030',{fatal:true}).decode(bytes);}
        if (s.includes('\0')) throw Error('请另存为 CSV UTF-8，或从 Excel 直接复制。');
        box.text.value=s;prepare(box);
      } catch(e){if(rev===box.rev) tip(box,e.message,true);}
    };
    prepare(box);return box;
  });
  $('header').onchange=()=>boxes.forEach(prepare);
  $('split').onchange=invalidate;
  function renderTable(){
    const query=$('query').value.trim().toLowerCase();
    subset=state.rows.filter(r=> (filter==='all'||(filter==='check'?r.status!=='equal':r.status===filter))&&(r.key.toLowerCase().includes(query)||r.store.toLowerCase().includes(query)));
    const tbody=$('body');tbody.replaceChildren();
    for(const r of subset.slice(page*size,(page+1)*size)){
      const tr=node('tr',''); const first=node('td','');
      first.append(node('span',Compare.labels[r.status],'status '+r.status));
      const key=node('td',(r.store?r.store+' / ':'')+(r.key||'—'));key.title=key.textContent;
      tr.append(first,key,...[...r.values,r.gap].map(v=>node('td',v==null?'—':Compare.fmt(v))));
      const detail=node('details',''), source=node('td','');
      detail.append(node('summary',r.sides.map((s,i)=>s.length?(i?'B ':'A ')+s.slice(0,3).map(t=>t.line).join('、')+(s.length>3?'…':'')+' 行':'').filter(Boolean).join(' / ')));
      detail.ontoggle=()=>{
        if (detail.open && detail.childElementCount===1) {
          r.sides.forEach((s,i)=>{
            if(s.length) detail.append(node('p',s.map(t=>(i?'B':'A')+' 第 '+t.line+' 行　'+(t.raw||'空值')+(t.problem?' · '+t.problem:t.costText||t.changeText?' − ('+Compare.fmt(t.cost)+') + ('+Compare.fmt(t.change)+') = '+Compare.fmt(t.amount):'')).join('\n')));
          });
        }
      };
      source.append(detail);tr.append(source);tbody.append(tr);
    }
    $('total').textContent=subset.length?'第 '+(page*size+1)+'–'+Math.min(subset.length,(page+1)*size)+' 组，共 '+subset.length+' 组':'没有符合条件的记录';
    $('prev').disabled=!page;$('next').disabled=(page+1)*size>=subset.length;
    $('export').disabled=!subset.length;
  }
  function run(){
    invalidate();
    try{
      const split=$('split').value;
      const inputs=boxes.map((b,i)=>{
        if(!b.data) throw Error('请先检查表 '+(i?'B':'A')+' 的输入。');
        return {id:+b.id.value,amount:+b.amount.value,scope:+b.scope.value,fee:b.fee?+b.fee.value:-1,adjust:b.adjust?+b.adjust.value:-1,header:$('header').checked,data:b.data};
      });
      state=Compare.compare(inputs,split);
      const {rows,counts,delta,absolute,summed}=state;
      const review=rows.length-counts.equal;
      const stats=[['核对总组数',rows.length],['一致',counts.equal],['待核对',review],['可比金额净差（元）',Compare.fmt(delta)]];
      for(const [name,v] of stats){
        const cell=node('div','');cell.append(node('small',name),node('strong',v));$('stats').append(cell);
      }
      $('badge').hidden=!sample;
      const {shortfall,surplus}=state;
      if (shortfall>0n && surplus>0n) {
        const note=$('offset-note');
        note.textContent=(delta===0n?'净差为零，仍有差异。':'部分差额互相抵消。')+
          '可比订单中，少到账 '+Compare.fmt(shortfall)+' 元，多到账 '+Compare.fmt(surplus)+' 元。点「金额不符」逐单查看。';
        note.hidden=false;
      }
      $('summary').textContent='净差按应结减到账计算。双方可比的 '+(counts.equal+counts.diff)+' 组中，差额绝对值合计 '+Compare.fmt(absolute)+' 元。单边缺失、格式待核和未合并的多笔记录不计入差额。'+(split!=='review'?'已将 '+summed+' 组多笔明细求和，请核实是否存在重复导入。':'');
      filter='all';page=0;
      const filters=$('filters');
      for(const [key,title] of Object.entries({all:'全部',check:'待核对',...Compare.labels})){
        const count=key==='all'?rows.length:key==='check'?review:counts[key];
        if(!count&&key!=='all') continue;
        const btn=node('button',title+' '+count);
        btn.setAttribute('aria-pressed',String(key===filter));
        btn.onclick=()=>{
          filter=key;page=0;
          filters.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b===btn)));
          renderTable();
        };
        filters.append(btn);
      }
      const query=node('input','');query.type='search';query.id='query';query.placeholder='搜索门店或单号';query.autocomplete='off';
      query.setAttribute('aria-label','搜索单号');query.oninput=()=>{page=0;renderTable();};filters.append(query);
      $('results').hidden=false;renderTable();
      if (window.innerWidth<750) $('results').scrollIntoView();
    } catch(e){$('warn').textContent=e.message;}
  }
  $('prev').onclick=()=>{page--;renderTable();};
  $('next').onclick=()=>{page++;renderTable();};
  $('run').onclick=run;
  function fill(rows){
    if(!sample && boxes.some(b=>b.text.value.trim()) &&
       !window.confirm(rows?'示例将替换当前输入，是否继续？':'清空两张表和核对结果？')) return;
    sample=!!rows;$('split').value=rows?'refund':'review';$('header').checked=true;
    boxes.forEach((b,i)=>{b.rev++; b.file.value=''; b.text.value=rows?rows[i]:'';prepare(b);});
    if(rows)run();
  }
  $('demo').onclick=()=>fill(demo);
  $('offset-demo').onclick=()=>fill(offset);
  $('reset').onclick=()=>fill(null);
  if (location.hash==='#offset' && boxes.every(b=>!b.text.value)) {
    fill(offset);
    $('results').scrollIntoView();
  }
  $('export').onclick=()=>{
    if(!subset.length) return;
    const blob=new Blob([Compare.csv(subset)],{type:'text/csv;charset=utf-8'});
    const url=URL.createObjectURL(blob),link=document.createElement('a');
    link.href=url;link.download='逐单核对_'+(sample?'模拟数据_':'')+(filter==='all'?'全部':filter==='check'?'待核对':Compare.labels[filter])+'_'+Date.now()+'.csv';
    link.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
  };
})();
