import {Guide} from './Guide.jsx';
import {useState,useEffect,useRef} from 'react';
import {api} from './api.js';

const admin=(path,body,method)=>api('v1/admin/'+path,method||(body?'POST':'GET'),body).then(r=>r.data);
const values=e=>{e.preventDefault();return Object.fromEntries(new FormData(e.currentTarget));};
function Setup({markets,roads,people,run,busy}) {
  const [market,setMarket]=useState('');
  return <div className="survey-grid">
    <article><h2>Draw a road</h2>
      <p>Enter walking anchors in order. Left and right face the last point.</p>
      <form onSubmit={e=>{
        const form=e.currentTarget,b=values(e);
        run(async()=>{
          const points=b.path.trim().split(/\n/).map(row=>{
            const pair=row.split(',').map(t=>t.trim());
            if(pair.length!==2||pair.some(v=>!v||!Number.isFinite(Number(v))))throw Error('One latitude, longitude pair per line.');
            return {latitude:Number(pair[0]),longitude:Number(pair[1])};
          });
          if(points.length<2)throw Error('Enter at least two points.');
          const marketId=market||(await admin('markets',{name:b.market,city:b.city,latitude:points[0].latitude,longitude:points[0].longitude,timezone:'Asia/Kolkata',status:'published'})).id;
          const road=await admin('roads',{name:b.road,marketId,location:b.startLabel+' to '+b.endLabel});
          await admin('roads/'+road.id+'/path',{points,geometryVersion:0,startLabel:b.startLabel,endLabel:b.endLabel},'PUT');
          form.reset();setMarket(marketId);
        });
      }}>
        <label>Market<select value={market} onChange={e=>setMarket(e.target.value)}><option value="">New published market</option>
          {markets.map(m=><option key={m.id} value={m.id}>{m.name} · {m.city}</option>)}</select></label>
        {!market&&<div className="survey-pair"><label>Market name<input required name="market"/></label><label>City<input name="city" required/></label></div>}
        <label>Road name<input name="road" required/></label>
        <div className="survey-pair"><label>Start landmark<input required name="startLabel"/></label><label>End landmark<input required name="endLabel"/></label></div>
        <label>Path · latitude, longitude<textarea name="path" rows="4" placeholder={'18.5200, 73.8500\n18.5210, 73.8506'} required/></label>
        <button disabled={busy}>Save road</button>
      </form>
    </article>
    <article><h2>Assign a walk</h2>
      <form onSubmit={e=>{const b=values(e);if(!b.dueOn)delete b.dueOn;run(()=>admin('road-assignments',b));}}>
        <label>Road<select name="roadId" required><option value="">Select a road</option>{roads.filter(r=>r.lengthM).map(r=><option key={r.id} value={r.id}>{r.name} · {Math.round(r.lengthM)} m</option>)}</select></label>
        <label>Side<select name="side"><option value="left">Left</option><option value="right">Right</option></select></label>
        <label>Collector<select name="collectorId" required><option value="">Select a collector</option>
          {people.filter(p=>!p.disabled).map(p=><option key={p.id} value={p.id}>{p.email}</option>)}</select></label>
        <label>Due date (optional)<input type="date" name="dueOn"/></label><button disabled={busy}>Assign side</button>
      </form>
    </article>
  </div>;
}

function PhotoReview({item,shops,busy,run}){
  const [masks,mark]=useState([]),[choice,choose]=useState('');
  const [loaded,setLoaded]=useState(false);
  const start=useRef(null),canvas=useRef(null);
  const path='captures/'+item.id;
  function coords(e){
    const r=e.currentTarget.getBoundingClientRect();
    return [Math.max(0,Math.min(1,(e.clientX-r.left)/r.width)),Math.max(0,Math.min(1,(e.clientY-r.top)/r.height))];
  }
  function draw(rects){
    const el=canvas.current,ctx=el.getContext('2d');
    ctx.clearRect(0,0,el.width,el.height);ctx.fillStyle='#323232';
    for(const m of rects)ctx.fillRect(m.x*el.width,m.y*el.height,m.w*el.width,m.h*el.height);
  }
  function rectangle(e){
    const [x,y]=start.current,[xx,yy]=coords(e);
    return {x:Math.min(x,xx),y:Math.min(y,yy),w:Math.abs(x-xx),h:Math.abs(y-yy)};
  }
  return <article className="survey-review">
    <div>
      <div className="survey-photo">
        <img loading="lazy" onLoad={()=>setLoaded(true)} onError={()=>setLoaded(false)} src={'/api/v1/admin/'+path+'/preview'} alt={'Review '+item.shopName}/>
        <canvas ref={canvas} width="900" height="900" aria-label="Drag over personal information to redact"
          onPointerDown={e=>{start.current=coords(e);e.currentTarget.setPointerCapture(e.pointerId);}}
          onPointerMove={e=>{if(start.current)draw([...masks,rectangle(e)]);}}
          onPointerCancel={()=>{start.current=null;draw(masks);}}
          onPointerUp={e=>{
            if(!start.current)return;
            const rect=rectangle(e);start.current=null;
            const updated=rect.w>=0.001&&rect.h>=0.001?[...masks,rect]:masks;
            mark(updated);draw(updated);
          }}/>
      </div>
      <p>Drag to cover faces, plates and private details. All image sizes use the same masks.</p>
      <button className="quiet" disabled={!masks.length} onClick={()=>{mark(masks.slice(0,-1));draw(masks.slice(0,-1));}}>Undo mask · {masks.length}</button>
    </div>
    <form onSubmit={e=>{
      const action=e.nativeEvent.submitter.value,b=values(e);
      run(async()=>{
        const body={action,revision:item.revision,reason:b.reason};
        if(action==='approve'){
          if(!loaded||!b.privacy||b.offset==='')throw Error('Check privacy clearance and distance before approval.');
          if(!choice)throw Error('Match the shop or explicitly create a listing.');
          if(choice==='new')body.createShop=true;
          else body.shopId=choice;
          Object.assign(body,{offsetM:Number(b.offset),masks,privacyCleared:true});
          if(b.width)body.frontageM=Number(b.width);
          if(b.floor)body.floorLabel=b.floor;
          if(b.unit)body.unitLabel=b.unit;
        }
        await admin(path+'/decision',body);
      });
    }}>
      <small>{item.roadName} · {item.roadSide} · Position {item.position}</small><h2>{item.shopName}</h2>
      <p>{item.note}</p>
      {item.checks?.map(k=><div key={k.code} className="survey-check"><span>{k.code} {k.score!=null?'· '+Number(k.score.toFixed(2)):''}</span><b data-check={k.result}>{k.result}</b></div>)}
      <label>Shop match<select value={choice} onChange={e=>choose(e.target.value)}>
        <option value="">Match an existing shop</option><option value="new">Create published listing · {item.shopName}</option>
        {shops.map(s=><option key={s.id} value={s.id}>{s.name} · {s.shopNo||s.id.slice(0,7)}</option>)}</select></label>
      <label>Distance from start (m)<input type="number" name="offset" min="0" max={item.lengthM} step="any" defaultValue={item.offsetM==null?'':Math.min(item.lengthM,Number(item.offsetM.toFixed(1)))}/></label>
      <label>Measured width in metres (optional)<input name="width" type="number" min="0.01" max={item.lengthM} step="any"/></label>
      <div className="survey-pair"><label>Floor<input name="floor"/></label><label>Unit<input name="unit"/></label></div>
      <label>Decision reason<input required name="reason" maxLength={500}/></label>
      <label className="survey-confirm"><input name="privacy" type="checkbox"/> All private details are covered or absent</label>
      <div className="survey-actions"><button value="approve" disabled={busy||!loaded||item.status!=='needs_review'||item.checks?.length!==6}>Approve photo</button>
      <button className="quiet" value="reject" disabled={busy}>Request retake</button></div>
    </form>
  </article>;
}

function Strip({road,run}){
  const [view,set]=useState(null);
  async function open(page=0){
    const {data}=await api('v1/roads/'+road.id+'/strip?page='+page+(page?'&version='+view.version:''));
    set({...data,page});
  }
  useEffect(()=>{set(null);},[road.stripVersion]);
  return <>{!view?<button className="quiet" onClick={()=>run(()=>open(),false)}>Preview strip</button>:<>
    <h3>{view.road.startLabel} → {view.road.endLabel} · v{view.version}</h3>
    <div className="survey-pair">{['left','right'].map(side=><div key={side}><strong>{side.toUpperCase()}</strong>
      {view[side].map(v=><figure key={v.captureId}><img loading="lazy" src={v.image.tile} alt={v.name}/>
        <figcaption>{v.label} · {v.name} · {Math.round(v.offsetM)} m</figcaption>
        <button className="quiet" onClick={()=>{const reason=prompt('Reason for withdrawal');if(reason)run(()=>admin('captures/'+v.captureId+'/withdraw',{reason}));}}>Withdraw</button>
      </figure>)}</div>)}</div>
    {view.page>0&&<button onClick={()=>run(()=>open(view.page-1),false)}>Previous</button>}
    {view.nextPage!==null&&<button onClick={()=>run(()=>open(view.nextPage),false)}>Next</button>}
  </>}</>;
}

export function Surveys(){
  const [tab,setTab]=useState('Roads'),[busy,setBusy]=useState(false),[message,tell]=useState('');
  const [state,set]=useState({work:[],people:[],markets:[],photos:[],shops:[],reports:[]});
  const {work,people,markets,photos,shops,reports}=state;
  const roads=[...new Map(work.map(r=>[r.id,r])).values()];
  async function listings(type){
    const all=[];
    let offset=0;
    do {
      const {data,page}=await api('v1/admin/'+type+'?limit=100&offset='+offset);
      all.push(...data);
      offset=page.nextOffset;
    }while(offset!=null);
    return all;
  }
  async function refresh(){
    const [work,people,markets,waiting,flagged,shops,reports]=await Promise.all([
      admin('survey-roads'),api('admin/collectors'),listings('markets'),admin('captures?status=needs_review'),admin('captures?status=flagged'),listings('shops'),admin('reports')]);
    const photos=[...waiting,...flagged].sort((a,b)=>a.sessionId.localeCompare(b.sessionId)||a.position-b.position);
    set({work,people,markets:markets.filter(m=>m.status==='published'),photos,shops:shops.filter(s=>s.status==='published'),reports});
  }
  async function run(fn,reload=true){
    setBusy(true);tell('');
    try{await fn();if(reload){await refresh();tell('Saved.');}}
    catch(e){tell(e.message);}finally{setBusy(false);}
  }
  useEffect(()=>{run(refresh,false);},[]);
  const review=photos.filter(p=>['needs_review','flagged'].includes(p.status));
  return <section className="survey">
    <div className="pagehead"><h1>Road surveys</h1><button className="quiet" disabled={busy} onClick={()=>run(refresh,false)}>Refresh</button></div>
    <Guide label="How a road survey works" current={review.length?3:work.some(w=>w.status==='submitted')?4:!roads.length?0:work.some(w=>w.status&&w.status!=='accepted')?2:roads.some(r=>!(r.stripVersion>0))?1:-1} steps={[
      {title:'Draw a road',hint:roads.length?roads.length+(roads.length===1?' road':' roads'):'Start to end',onClick:()=>setTab('Assign')},
      {title:'Assign a side',hint:'Pick a collector',onClick:()=>setTab('Assign')},
      {title:'Collector walks',hint:'Takes the photos'},
      {title:'Check photos',hint:review.length?review.length+' waiting':'None waiting',onClick:()=>setTab('Review')},
      {title:'Publish the side',hint:'Goes on the road map',onClick:()=>setTab('Roads')}]}/>
    <div className="survey-actions">{['Roads','Assign','Review','Reports'].map(name=><button key={name} className={name===tab?'':'quiet'} onClick={()=>setTab(name)}>{name}{name==='Review'?' · '+review.length:name==='Reports'?' · '+reports.length:''}</button>)}</div>
    <p role="status">{busy?'Working…':message}</p>
    {tab==='Assign'&&<Setup {...{run,busy,roads,people,markets}}/>}
    {tab==='Roads'&&!roads.length&&<article><h2>Start a field survey</h2><p>Draw the route from the first landmark to the last. Assign each side separately.</p><button onClick={()=>setTab('Assign')}>Add a road</button></article>}
    {tab==='Roads'&&roads.map(r=><article key={r.id}><h2>{r.name}</h2><p>{r.startLabel} → {r.endLabel} · {Math.round(r.lengthM)} m</p>
      {work.filter(w=>w.id===r.id&&w.status).map(w=><div className="survey-line" key={w.assignmentId}>
        <strong>{w.roadSide} · {w.status}</strong> {people.find(p=>p.id===w.collectorUserId)?.email}
        {w.status==='submitted'&&<button onClick={()=>run(async()=>{
          const {slots,current}=await admin('roads/'+r.id+'/coverage');
          const subset=slots.filter(s=>s.session_id===w.sessionId);
          const missing=current.filter(v=>v.road_side===w.roadSide&&!subset.some(o=>o.frontage_id===v.frontage_id));
          const removedFrontages=missing.map(v=>{
            const reason=prompt('Why remove '+v.name+'? Enter closed, moved, duplicate, incorrect_match or no_longer_visible.');
            if(!reason)throw Error('Publication cancelled.');
            return {id:v.frontage_id,reason};
          });
          const text=subset.map(s=>s.position+'. '+(s.shop_name||s.kind)+' '+(s.status||'')).join('\n');
          const reason=prompt(text+'\nRetire: '+(missing.map(v=>v.name).join(', ')||'none')+'\nConfirm this complete side by entering a reason.');
          if(!reason)throw Error('Publication cancelled.');
          await admin('sessions/'+w.sessionId+'/decision',{revision:w.revision,stripVersion:r.stripVersion,action:'accept',reason,removedFrontages});
        })}>Review side and publish</button>}
        {w.status==='submitted'&&<button className="quiet" onClick={()=>run(async()=>{
          const {slots}=await admin('roads/'+r.id+'/coverage');
          const subset=slots.filter(s=>s.session_id===w.sessionId);
          const list=subset.map(s=>s.position+'. '+(s.shop_name||s.kind)).join('\n');
          const numbers=prompt(list+'\nEnter the correct order as comma-separated position numbers before approving photos.');
          if(!numbers)return;
          const order=numbers.split(',').map(n=>subset.find(s=>s.position===Number(n))?.observation_id);
          if(order.includes(undefined)||order.length!==subset.length||new Set(order).size!==subset.length)
            throw Error('Include each position once.');
          const reason=prompt('Reason for correcting the order');
          if(reason)await admin('sessions/'+w.sessionId+'/order',{order,revision:w.revision,reason},'PATCH');
        })}>Correct order</button>}
        {w.status==='submitted'&&<button className="quiet" onClick={()=>{
          const reason=prompt('Reason to return this walk and close the assignment');
          if(reason)run(()=>admin('sessions/'+w.sessionId+'/decision',{action:'return',revision:w.revision,stripVersion:r.stripVersion,reason}));
        }}>Return walk</button>}
        {w.status!=='accepted'&&w.status!=='submitted'&&<button className="quiet" onClick={()=>{const reason=prompt('Reason to cancel this assignment');if(reason)run(()=>admin('road-assignments/'+w.assignmentId+'/cancel',{reason}));}}>Cancel</button>}
      </div>)}
      {r.stripVersion>0&&<div><Strip road={r} run={run}/> <a href={'/admin/road-map?road='+r.id}>View on road map</a> <a href={'/strip/'+r.id}>Open road view</a></div>}
    </article>)}
    {tab==='Review'&&(!review.length?<article>No photos awaiting review. Refresh after processing finishes.</article>:
      review.map(p=><PhotoReview key={p.id+'-'+p.revision} item={p} shops={shops.filter(s=>roads.find(r=>r.id===s.roadId)?.marketId===roads.find(r=>r.id===p.roadId)?.marketId)} run={run} busy={busy}/>))}
    {tab==='Reports'&&(!reports.length?<article>No open reports.</article>:reports.map(p=><article key={p.id}><h2>{p.kind}</h2><p>{p.note}</p><small>{p.captureId}</small>
      {['accepted','rejected'].map(action=><button key={action} onClick={()=>{const reason=prompt('Reason for decision');if(reason)run(()=>admin('reports/'+p.id+'/decision',{action,reason}));}}>{action}</button>)}</article>))}
  </section>;
}
