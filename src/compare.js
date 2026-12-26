'use strict';
// The comparison engine is shared by the standalone page and the Node tests.
const Compare = (() => {
  const LIMIT = 4 * 1024 * 1024;
  const MAX_ROWS = 30000;
  const MAX_COLS = 100;
  const labels = {
    diff:'金额不符', left:'仅 A 有', right:'仅 B 有',
    duplicate:'多笔待核', invalid:'格式待核', equal:'一致'
  };
  const clean = v => String(v ?? '').trim();
  function parse(text) {
    if (text.length > LIMIT) throw Error('内容超过 4 MB，请分批核对。');
    text = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    if (!text.trim()) throw Error('请先粘贴数据或选择文件。');
    const delim = text.split('\n',1)[0].includes('\t') ? '\t' : ',';
    let row = [], field = '', quote = false, closed = false, line = 1, start = 1;
    const out = [];
    for (let i=0;i<=text.length;i++) {
      const c = i===text.length ? '\n' : text[i];
      if (quote) {
        if (c === '"') {
          if (text[i+1]==='"') { field+='"'; i++; }
          else { quote=false; closed=true; }
        } else { field+=c; if(c==='\n') line++; }
        continue;
      }
      if (c===delim || c==='\n') {
        row.push(clean(field));
        if (row.length>MAX_COLS) throw Error('超过 100 列，请只复制相关列。');
        field='';closed=false;
        if (c==='\n') {
          if (row.some(Boolean) || row.length>1) out.push({line:start, row});
          if (out.length>MAX_ROWS+1) throw Error('数据超过三万行，请分批核对。');
          row=[];start=++line;
        }
      } else if (c==='"' && !field && !closed) quote=true;
      else if (closed && /[ \u3000]/.test(c)) continue;
      else if (closed || c==='"') throw Error('第 '+line+' 行的引号格式不完整，请检查分隔符。');
      else field+=c;
    }
    if (quote) throw Error('第 '+start+' 行的引号未闭合。');
    if (!out.length || out[0].row.length<2) throw Error('至少需要订单号与金额两列，请用制表符或逗号分隔。');
    return out;
  }

  function money(text) {
    const s = clean(text).replace(/^[￥¥]\s*/, '').replace(/^−/, '-');
    if(!/^-?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(s)) return null;
    const [yuan, frac=''] = s.replaceAll(',','').replace(/^-/,'').split('.');
    if (yuan.length>14) return null;
    return (BigInt(yuan)*100n+BigInt(frac.padEnd(2,'0')))*(s.startsWith('-')?-1n:1n);
  }
  function fmt(v, grouped=true) {
    if (v==null) return '';
    const abs = v<0n?-v:v;
    let whole = (abs/100n).toString();
    if (grouped) whole=whole.replace(/\B(?=(\d{3})+(?!\d))/g,',');
    return (v<0n?'-':'')+whole+'.'+String(abs%100n).padStart(2,'0');
  }

  // Every record for an ambiguous key stays together, including later rows.
  function compare(inputs, split=false) {
    const groups = new Map(), rows = [], counts = {};
    for(const key of Object.keys(labels)) counts[key]=0;
    const scoped = inputs.map(x=>x.scope>=0);
    if (scoped[0]!==scoped[1]) throw Error('请同时为两张表选择门店列，或都选择“不区分”。');
    inputs.forEach(({data, id, amount, header, scope=-1, fee=-1, adjust=-1}, side)=>{
      const cols=[id,amount,scope,fee,adjust].filter(n=>n>=0);
      if (new Set(cols).size!==cols.length) throw Error('表 '+(side?'B':'A')+' 的多个字段选中了同一列，请调整。');
      const width=data[0].row.length, records=data.slice(header?1:0);
      if (!records.length) throw Error('表 '+(side?'B':'A')+' 缺少数据行。');
      if (records.length>MAX_ROWS) throw Error('数据超过三万行，请分批核对。');
      for(const {line,row} of records) {
        const key = clean(row[id]), raw = clean(row[amount]), store=clean(row[scope]);
        const cost=fee<0?0n:money(row[fee]), change=adjust<0?0n:money(row[adjust]);
        const entry = {line,raw,base:money(raw),cost,change,costText:clean(row[fee]),changeText:clean(row[adjust])};
        if(row.length!==width) entry.problem='列数不符';
        else if(!key) entry.problem='缺单号';
        else if(scope>=0&&!store) entry.problem='缺门店';
        else if(/^[+-]?\d+(?:\.\d+)?[eE][+-]?\d+$/.test(key)) entry.problem='单号为科学计数法';
        else if(entry.base==null) entry.problem='金额格式异常';
        else if(cost===null) entry.problem='扣费为空或格式异常';
        else if(change===null) entry.problem='调账为空或格式异常';
        else entry.amount=entry.base-cost+change;
        // An empty key can never connect two different transactions.
        const group=key&&(scope<0||store)?JSON.stringify([store,key]):Symbol();
        if (!groups.has(group)) groups.set(group, {key,store, sides:[[],[]]});
        groups.get(group).sides[side].push(entry);
      }
    });
    let delta=0n, absolute=0n, summed=0;
    for (const {key,store,sides} of groups.values()) {
      const [a,b]=sides;
      const bad=sides.some(s=>s.some(v=>v.problem));
      const many=a.length>1 || b.length>1;
      const nettable=s=>s.length<=1||(s.length===2&&s.some(r=>r.base>0n)&&s.some(r=>r.base<0n)&&s[0].base+s[1].base>=0n);
      const combine=split===true||split==='all'||(split==='refund'&&!bad&&sides.every(nettable));
      const values=sides.map(s=>s.length && !s.some(v=>v.problem) && (combine||s.length===1)
        ? s.reduce((sum,v)=>sum+v.amount,0n) : null);
      const [x,y]=values;
      let status=bad?'invalid':many&&!combine?'duplicate':!a.length?'right':!b.length?'left':x===y?'equal':'diff';
      if (many && combine && !bad) summed++;
      const gap=status==='diff'||status==='equal' ? x-y : null;
      if (gap!=null) { delta+=gap; absolute+=gap<0n?-gap:gap; }
      rows.push({key,store,status,sides,values,gap});
      counts[status]++;
    }
    const rank=Object.keys(labels);
    rows.sort((a,b)=>rank.indexOf(a.status)-rank.indexOf(b.status));
    const shortfall = (absolute + delta) / 2n;
    const surplus = (absolute - delta) / 2n;
    return {rows, counts, delta, absolute, shortfall, surplus, summed};
  }
  function csv(list) {
    // Prefix potentially active text, never an amount generated by fmt().
    const safe = (s, numeric=false) => {
      s = String(s);
      if (!numeric && (/^[\s\u0000-\u001f]*[=+@\-＝＋＠－]/u.test(s) || /^\d+$/.test(s))) s="'"+s;
      return '"'+s.replaceAll('"','""')+'"';
    };
    const lines=['核对结果,订单号,表A应结,表B到账,差额A减B,来源,原表行号,原金额文本,提示,门店,原扣费文本,原调账文本,该行核对金额'];
    for (const r of list) {
      const prefix=[safe(labels[r.status]),safe(r.key),...[...r.values,r.gap].map(n=>safe(fmt(n,false),true))];
      let first=true;
      r.sides.forEach((items,i)=>{
        for(const row of items) {
          const cols=first?prefix:[prefix[0],prefix[1],'','',''];
          lines.push([...cols,i?'B':'A',row.line,safe(row.raw),safe(row.problem||''),safe(r.store),safe(row.costText),safe(row.changeText),safe(fmt(row.amount,false),true)].join(','));
          first=false;
        }
      });
    }
    return '\uFEFF'+lines.join('\r\n');
  }
  return {parse, money, fmt, compare, csv, labels, LIMIT};
})();
if (typeof module!=='undefined') module.exports=Compare;
