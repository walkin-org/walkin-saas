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

// Roads mapped under Image collection are older, unreviewed records. They are shown here so
// an administrator can see their placement, and are labelled so they are not mistaken for
// a published survey.
const collection='collection:';
async function loadCollection(id,roads){
  const road=roads.find(item=>item.id===collection+id);
  if(!road){const error=Error('Road not found');error.status=404;throw error;}
  const shops=(await api('storefronts?road='+encodeURIComponent(id))).items.filter(shop=>shop.road_id===id&&!shop.archived)
    .sort((a,b)=>a.offset_m-b.offset_m||a.id.localeCompare(b.id));
  const side=name=>shops.filter(shop=>shop.road_side===name).map((shop,index)=>({captureId:shop.id,
    label:name[0].toUpperCase()+(index+1),name:shop.name,offsetM:shop.offset_m,
    photo:shop.mime?'/api/storefronts/'+shop.id+'/photo?v='+(shop.photo_version||''):null}));
  return {collection:true,road:{id,name:road.name,lengthM:road.lengthM,startLabel:road.startLabel,endLabel:road.endLabel},
    left:side('left'),right:side('right')};
}

function CollectionTile({item,side}){
  const [failed,fail]=useState(false),[shape,setShape]=useState(null);
  // Each photo is turned a quarter so the shopfront faces the road: the ground in the photo
  // meets the road edge. The tile takes the turned photo's shape, so nothing is cropped.
  const turn=side==='left'?-90:90;
  const frame=shape?{aspectRatio:shape.height+' / '+shape.width}:undefined;
  const picture=shape?{width:shape.width/shape.height*100+'%',height:shape.height/shape.width*100+'%',
    transform:'translate(-50%,-50%) rotate('+turn+'deg)'}:{visibility:'hidden'};
  const inside=<>
    {item.photo&&!failed?<img loading="lazy" src={item.photo+'&size=small'} alt="" style={picture} onError={()=>fail(true)}
      onLoad={event=>setShape({width:event.target.naturalWidth,height:event.target.naturalHeight})}/>:
      <span className="roadmap-missing">{item.photo?'Photo unavailable':'No photo'}</span>}
    <span className="roadmap-distance">{Math.round(item.offsetM)} m</span>
    <span className="roadmap-name"><b>{item.label}</b> {item.name}</span>
  </>;
  return <li>{item.photo&&!failed?
    <a className="roadmap-tile turned" style={frame} data-side={side} data-capture={item.captureId} href={item.photo} target="_blank" rel="noreferrer"
      aria-label={'Open photo of '+item.label+' '+item.name}>{inside}</a>:
    <div className="roadmap-tile" data-side={side} data-capture={item.captureId}>{inside}</div>}</li>;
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
  const request=useRef(0),listed=useRef([]);
  async function listRoads(){
    const {data}=await api('v1/admin/survey-roads');
    const mapped=(await api('roads')).map(road=>({id:collection+road.id,name:road.name+' · '+road.market,collection:true,
      lengthM:road.length_m,startLabel:road.start_label,endLabel:road.end_label}));
    const unique=[...new Map(data.map(road=>[road.id,road])).values(),...mapped];
    listed.current=unique;
    setRoads(unique);
    return unique;
  }
  async function open(id){
    const current=++request.current;
    setBusy(true);tell('');setStrip(null);
    try{
      const data=id.startsWith(collection)?await loadCollection(id.slice(collection.length),listed.current):await loadStrip(id);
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
      const first=list.find(road=>road.id===selected)||list.find(road=>road.stripVersion>0)||list.find(road=>road.collection);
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
        {roads?.map(item=><option key={item.id} value={item.id}>{item.name}{item.collection?' (image collection)':item.stripVersion>0?'':' (not published)'}</option>)}
      </select></label>
      <div role="group" aria-label="Preview width">
        <button className={phone?'':'quiet'} aria-pressed={phone} onClick={()=>setPhone(true)}>Phone</button>
        <button className={phone?'quiet':''} aria-pressed={!phone} onClick={()=>setPhone(false)}>Wide</button>
      </div>
    </div>
    <p role="status">{busy?'Loading road…':message}</p>
    {roads&&!roads.length&&<article><h2>No roads yet</h2><p>Draw a road and publish a side under <a href="/admin/surveys">Road surveys</a>, or place a shop on a road under <a href="/admin/catalog">Image collection</a>.</p></article>}
    {road&&<>
      <p className="roadmap-summary"><strong>{road.name}</strong> · {Math.round(road.lengthM)} m · {strip.left.length} left · {strip.right.length} right{strip.collection?' · from Image collection, shown to members in the app':
        <> · version {strip.version} · <a href={'/strip/'+road.id}>Open member view</a></>}</p>
      {!strip.left.length&&!strip.right.length?<article>{strip.collection?'No shops are mapped to this road yet.':'No shops are visible on this road. Photos may have been withdrawn.'}</article>:
      <div className={phone?'roadmap-canvas phone':'roadmap-canvas'}>
        <p className="roadmap-end">{road.endLabel} <small>end · {Math.round(road.lengthM)} m</small></p>
        <div className="roadmap-lanes">
          <ol className="roadmap-side" aria-label="Left side, from the start">{strip.left.map(item=>strip.collection?<CollectionTile key={item.captureId} item={item} side="left"/>:<Tile key={item.captureId} item={item} side="left"/>)}</ol>
          <div className="roadmap-road" aria-hidden="true"><span>↑</span></div>
          <ol className="roadmap-side" aria-label="Right side, from the start">{strip.right.map(item=>strip.collection?<CollectionTile key={item.captureId} item={item} side="right"/>:<Tile key={item.captureId} item={item} side="right"/>)}</ol>
        </div>
        <p className="roadmap-end">{road.startLabel} <small>start · 0 m</small></p>
      </div>}
    </>}
  </section>;
}
