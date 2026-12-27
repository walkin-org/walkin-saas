import {Guide} from './Guide.jsx';
import {useEffect,useState} from 'react';
import {field,queue,metadata,locate,sync} from './field.js';

export function FieldWalk({user}){
  const [roads,setRoads]=useState([]),[selected,select]=useState(''),[items,setItems]=useState([]);
  const [slots,setSlots]=useState([]),[messages,setMessages]=useState([]),[retake,setRetake]=useState(null);
  const [kind,setKind]=useState('shopfront'),[busy,setBusy]=useState(false),[message,tell]=useState('');
  const road=roads.find(r=>r.assignmentId===selected);
  const pending=items.filter(i=>i.start.assignmentId===selected);
  async function refresh(wanted=selected){
    const local=await queue(user.id,'get');setItems(local);
    if(!navigator.onLine){
      const cached=roads.find(r=>r.assignmentId===wanted);
      if(cached?.sessionId&&!cached.slots)throw Error('Load this walk online before continuing on this device.');
      if(cached){
        select(wanted);
        setSlots(cached.slots||[]);
      }
      return;
    }
    const fresh=await field('roads');
    const rows=fresh.map(r=>({...r,slots:roads.find(previous=>previous.assignmentId===r.assignmentId)?.slots}));
    for(const i of local)if(!rows.some(r=>r.assignmentId===i.start.assignmentId))rows.push(i.road);
    setRoads(rows);
    const active=rows.find(r=>r.assignmentId===wanted)||rows[0];
    if(active?.assignmentId!==selected){setRetake(null);setSlots([]);}
    select(active?.assignmentId||'');
    const saved=active?.sessionId?(await field('sessions/'+active.sessionId)).slots:[];
    if(active) setRoads(rows.map(r=>r===active?{...r,slots:saved}:r));
    setSlots(saved);
    setMessages(await field('notifications'));
  }
  async function run(fn){
    setBusy(true);tell('');
    try{await fn();}catch(e){tell(e.message);}finally{setBusy(false);}
  }
  useEffect(()=>{
    run(async()=>{
      const stored=await queue(user.id,'get');
      if(stored.length){
        setItems(stored);setRoads([...new Map(stored.map(i=>[i.road.assignmentId,i.road])).values()]);
        select(stored[0].road.assignmentId);
      }
      await refresh('');
    });
  },[user.id]);
  useEffect(()=>{
    const retry=()=>{if(!busy&&pending.length)run(send);};
    window.addEventListener('online',retry);return()=>window.removeEventListener('online',retry);
  });
  async function send(){
    try{await sync(user.id,pending);}
    finally{setItems(await queue(user.id,'get'));}
    await refresh();
    tell('Uploads confirmed.');
  }
  const next=Math.max(0,...slots.map(s=>s.sequence),...pending.map(s=>s.sequence))+1;
  function record(e){
    e.preventDefault();
    const form=e.currentTarget,values=Object.fromEntries(new FormData(form));
    run(async()=>{
      const id=crypto.randomUUID();
      if(next>600&&!retake)throw Error('Submit up to 600 positions per walk.');
      const start={id:road.sessionId||pending[0]?.start.id||crypto.randomUUID(),assignmentId:selected,geometryVersion:road.geometryVersion};
      const sequence=retake?.sequence||next;
      const shot=retake?{id}:{id,sequence,kind,...(values.note.trim()?{note:values.note.trim()}:{})};
      if(kind==='shopfront'){
        const capturedAt=new Date().toISOString();
        const [gps,meta]=await Promise.all([locate(),metadata(values.photo)]);
        if(gps.accuracyM>25||!gps.accuracyM){
          if(!confirm('Location is uncertain. Save for manual placement review?'))return;
        }
        Object.assign(shot,meta,gps,{capturedAt,shopName:values.shopName.trim()});
        if(!shot.shopName)throw Error('Enter the shop name.');
      }
      const {slots:cachedSlots,...assignment}=road;
      await queue(user.id,'add',{id,start,road:assignment,shot,sequence,retake:retake?.id,file:values.photo});
      form.reset();setRetake(null);setKind('shopfront');
      const stored=await queue(user.id,'get');setItems(stored);
      tell('Saved on this device. Sync before submitting.');
    });
  }
  const submitted=road?.status==='submitted';
  return <section className="survey">
    <div className="pagehead"><h1>Field walks</h1><button className="quiet" disabled={busy} onClick={()=>run(()=>refresh())}>Refresh</button></div>
    {road&&<Guide label="How a field walk works" current={retake||!submitted&&!slots.length&&!pending.length?0:pending.length?1:submitted?3:2} steps={[
      {title:'Photograph in order',hint:retake?'1 photo to retake':slots.length+pending.length+' recorded'},
      {title:'Sync photos',hint:pending.length?pending.length+' waiting to send':'All sent'},
      {title:'Finish the walk',hint:'At the end of the road'},
      {title:'Wait for review',hint:slots.some(s=>s.status==='flagged')?'Some photos need a retake':'You are told about any retakes'}]}/>}
    <p role="status">{busy?'Working…':message}</p>
    {!road&&!busy&&<p>No active assignments. Ask an administrator to assign a road side.</p>}
    {road&&<div className="survey-grid"><article>
      <label>Assignment<select disabled={busy} value={selected} onChange={e=>{const value=e.target.value;setRetake(null);run(()=>refresh(value));}}>
        {roads.map(r=><option key={r.assignmentId} value={r.assignmentId}>{r.name} · {r.roadSide}</option>)}</select></label>
      <h2>{road.startLabel} → {road.endLabel}</h2>
      <p>Face the end of the road. Photograph the {road.roadSide} side in order. Record gaps, too.</p>
      {(!submitted||retake)&&<form onSubmit={record} key={retake?.id||selected}>
        <h3>{retake?'Retake · '+retake.shopName:'Position '+next}</h3>
        {!retake&&<label>Observation<select value={kind} onChange={e=>setKind(e.target.value)}>
          <option value="shopfront">Shopfront</option><option value="gap">No shop here</option><option value="inaccessible">Could not photograph</option></select></label>}
        {kind==='shopfront'&&<><label>Shop name<input required name="shopName" defaultValue={retake?.shopName} maxLength={160}/></label>
          <label>Photo · JPG or PNG<input required name="photo" type="file" capture="environment" accept="image/jpeg,image/png"/></label></>}
        {!retake&&<label>Field notes<input name="note" maxLength={500}/></label>}
        <button disabled={busy}>Save on device</button>{retake&&<button className="quiet" type="button" onClick={()=>setRetake(null)}>Cancel</button>}
      </form>}
    </article><article>
      <h2>Survey progress</h2>
      <p>{slots.length} recorded · {pending.length} waiting to sync</p>
      <div className="survey-actions">
        <button disabled={busy||!pending.length} onClick={()=>run(send)}>Sync photos</button>
        {!submitted&&<button className="quiet" disabled={busy||!slots.length||!!pending.length} onClick={()=>run(async()=>{
          const manifest=[...slots].sort((a,b)=>a.sequence-b.sequence).map(s=>({id:s.observationId,kind:s.kind}));
          await field('sessions/'+road.sessionId+'/finish',{expectedSlots:slots.length,manifest});await refresh();tell('Submitted for review.');
        })}>Finish walk</button>}
      </div>
      {pending.map(i=><p key={i.id}>{i.sequence}. {i.shot.shopName||i.shot.kind} · Saved locally</p>)}
      {slots.map(s=><div className="survey-line" key={s.observationId}><strong>{s.position}. {s.shopName||s.kind}</strong> {s.status}
        <small>{s.decisionReason}</small>
        {s.status==='flagged'&&<button disabled={busy||pending.some(i=>i.retake===s.id)} onClick={()=>{setRetake(s);setKind('shopfront');}}>Retake</button>}</div>)}
      <h3>Notifications · {messages.filter(m=>!m.readAt).length} unread</h3>
      {messages.slice(0,10).map(m=><div key={m.id} className="survey-line">{m.message}
        {!m.readAt&&<button className="quiet" onClick={()=>run(async()=>{await field('notifications/'+m.id+'/read',{});await refresh();})}>Mark read</button>}</div>)}
    </article></div>}
  </section>;
}
