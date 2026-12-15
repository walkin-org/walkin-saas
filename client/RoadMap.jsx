import {useEffect,useRef,useState} from 'react';
import {api} from './api.js';
import {usePhoto,EnlargedPhoto} from './StripPhotos.jsx';

// Administrator preview of a published road as the member app draws it: the road runs up the
// middle from its start (bottom) to its end (top), with each side's shops in walking order.
const perPage=60,maxPages=20;

async function loadStrip(id){
  for(let attempt=0;attempt<2;attempt++){
    try{
      const {data:first}=await api('v1/roads/'+id+'/strip?limit='+perPage);
      const strip={...first,left:[...first.left],right:[...first.right]};
      for(let page=first.nextPage;page!==null&&page<maxPages;){
        const {data}=await api('v1/roads/'+id+'/strip?limit='+perPage+'&page='+page+'&version='+first.version);
        strip.left.push(...data.left);strip.right.push(...data.right);
        page=data.nextPage;
      }
      return strip;
    }catch(error){
      // A side was published while paging. Read the new version from the first page again.
      if(error.status!==409||attempt)throw error;
    }
  }
}

function Tile({item,side}){
  const frame=useRef(null);
  const [near,setNear]=useState(false),[full,expand]=useState(false);
  useEffect(()=>{
    const observer=new IntersectionObserver(entries=>{
      if(entries.some(entry=>entry.isIntersecting)){setNear(true);observer.disconnect();}
    },{rootMargin:'400px 0px'});
    observer.observe(frame.current);
    return ()=>observer.disconnect();
  },[]);
  const size=['small','tile','thumb'].find(name=>item.image[name]);
  const {photo,failed}=usePhoto(item,'',near&&size?{name:size,preview:Boolean(item.image.placeholder)}:undefined);
  const place=[item.floorLabel,item.unitLabel].filter(Boolean).join(' · ');
  return <li>
    <button ref={frame} className="roadmap-tile" data-side={side} data-capture={item.captureId}
      aria-haspopup="dialog" aria-label={'Enlarge '+item.label+' '+item.name} onClick={()=>expand(true)}>
      {failed?<span className="roadmap-missing">Photo unavailable</span>:photo&&<img data-size={photo.name} src={photo.url} alt=""/>}
      <span className="roadmap-distance">{Math.round(item.offsetM)} m</span>
      <span className="roadmap-name"><b>{item.label}</b> {item.name}{place&&<small>{place}</small>}</span>
    </button>
    {full&&<EnlargedPhoto item={item} token="" thumbnail={photo} close={()=>expand(false)}/>}
  </li>;
}

export function RoadMap(){
  const [roads,setRoads]=useState(null),[selected,select]=useState(()=>new URLSearchParams(location.search).get('road')||'');
  const [strip,setStrip]=useState(null),[busy,setBusy]=useState(false),[message,tell]=useState('');
  const [phone,setPhone]=useState(true);
  const request=useRef(0);
  async function listRoads(){
    const {data}=await api('v1/admin/survey-roads');
    const unique=[...new Map(data.map(road=>[road.id,road])).values()];
    setRoads(unique);
    return unique;
  }
  async function open(id){
    const current=++request.current;
    setBusy(true);tell('');setStrip(null);
    try{
      const data=await loadStrip(id);
      if(current===request.current)setStrip(data);
    }catch(error){
      if(current===request.current)tell(error.status===404?'This road has no published side yet, or its market is not published. Publish a side under Road surveys to see it here.':error.message);
    }finally{
      if(current===request.current)setBusy(false);
    }
  }
  function choose(id){
    select(id);
    history.replaceState(null,'',id?'?road='+id:location.pathname);
    if(id)open(id);else{request.current++;setStrip(null);tell('');}
  }
  useEffect(()=>{
    listRoads().then(list=>{
      const first=list.find(road=>road.id===selected)||list.find(road=>road.stripVersion>0);
      if(first)choose(first.id);
      else if(selected)choose('');
    }).catch(error=>tell(error.message));
  },[]);
  const road=strip?.road;
  return <section className="survey roadmap">
    <div className="pagehead"><h1>Road map</h1>
      <button className="quiet" disabled={busy||!selected} onClick={()=>listRoads().then(()=>open(selected)).catch(error=>tell(error.message))}>Refresh</button>
    </div>
    <div className="survey-actions roadmap-controls">
      <label>Road<select value={selected} disabled={!roads?.length} onChange={event=>choose(event.target.value)}>
        {!selected&&<option value="">Choose a road</option>}
        {roads?.map(item=><option key={item.id} value={item.id}>{item.name}{item.stripVersion>0?'':' (not published)'}</option>)}
      </select></label>
      <div role="group" aria-label="Preview width">
        <button className={phone?'':'quiet'} aria-pressed={phone} onClick={()=>setPhone(true)}>Phone</button>
        <button className={phone?'quiet':''} aria-pressed={!phone} onClick={()=>setPhone(false)}>Wide</button>
      </div>
    </div>
    <p role="status">{busy?'Loading road…':message}</p>
    {roads&&!roads.length&&<article><h2>No roads yet</h2><p>Draw a road and publish a side under <a href="/admin/surveys">Road surveys</a>. It will appear here as members see it.</p></article>}
    {road&&<>
      <p className="roadmap-summary"><strong>{road.name}</strong> · {Math.round(road.lengthM)} m · {strip.left.length} left · {strip.right.length} right · version {strip.version}
        {' · '}<a href={'/strip/'+road.id}>Open member view</a></p>
      {!strip.left.length&&!strip.right.length?<article>No shops are visible on this road. Photos may have been withdrawn.</article>:
      <div className={phone?'roadmap-canvas phone':'roadmap-canvas'}>
        <p className="roadmap-end">{road.endLabel} <small>end · {Math.round(road.lengthM)} m</small></p>
        <div className="roadmap-lanes">
          <ol className="roadmap-side" aria-label="Left side, from the start">{strip.left.map(item=><Tile key={item.captureId} item={item} side="left"/>)}</ol>
          <div className="roadmap-road" aria-hidden="true"><span>↑</span></div>
          <ol className="roadmap-side" aria-label="Right side, from the start">{strip.right.map(item=><Tile key={item.captureId} item={item} side="right"/>)}</ol>
        </div>
        <p className="roadmap-end">{road.startLabel} <small>start · 0 m</small></p>
      </div>}
    </>}
  </section>;
}
