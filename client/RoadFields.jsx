import {useEffect,useRef,useState} from 'react';
import {api} from './api.js';
import {Icon} from './Icon.jsx';

const metres = value => Math.round(value*10)/10+' m';
const number = value => value==='' ? NaN : Number(value);

// The road seen from above, walked from left to right: left-hand shops are above it.
function RoadLine({road,shops,side,offset,frontage,name}) {
  const lane = which => <div className="road-lane" data-side={which}>
    <span className="road-lane-name">{which==='left'?'Left':'Right'}</span>
    <div className="road-lane-shops">
      {shops.filter(shop=>shop.road_side===which).map(shop=><span key={shop.id} className="road-shop" title={shop.name+' · '+metres(shop.offset_m)}
        style={{left:shop.offset_m/road.length_m*100+'%',width:shop.frontage_m/road.length_m*100+'%'}}/>)}
      {side===which&&offset>=0&&frontage>0&&offset+frontage<=road.length_m&&<span className="road-shop is-current" title={name||'This shop'}
        style={{left:offset/road.length_m*100+'%',width:frontage/road.length_m*100+'%'}}/>}
    </div></div>;
  return <figure className="road-line" aria-label={'Shops along '+road.name}>
    {lane('left')}
    <div className="road-surface"><span>{road.start_label}</span><span aria-hidden="true">walk this way →</span><span>{road.end_label}</span></div>
    {lane('right')}
    <figcaption><span className="road-key is-current"/>This shop <span className="road-key"/>Shops already placed</figcaption>
  </figure>;
}

// Step 3 of adding a shop. start carries the road and side of the shop saved just before.
export function RoadFields({record,start,shopName,market,setMarket,roads,setRoads,selected,select,error,retry}) {
  const [creating,setCreating] = useState(false);
  const [draft,setDraft] = useState({});
  const [busy,setBusy] = useState(false);
  const [createError,setCreateError] = useState('');
  const [shops,setShops] = useState([]),[loadedRoad,setLoadedRoad] = useState('');
  const kept = record?.road_id===selected ? record : null;
  const [side,setSide] = useState(record?.road_side || start?.side || '');
  const [offset,setOffset] = useState(record?.offset_m ?? '');
  const [frontage,setFrontage] = useState(record?.frontage_m ?? '');
  const suggested = useRef(null),width = useRef(null);
  const road = roads.find(r => r.id===selected);
  useEffect(() => {
    if (!selected) return;
    let active = true;
    api('storefronts?road='+encodeURIComponent(selected)).then(result => {
      if (active) {setShops(result.items.filter(shop=>shop.id!==record?.id && shop.road_side));setLoadedRoad(selected);}
    }).catch(()=>{if(active){setShops([]);setLoadedRoad(selected);}});
    return () => {active=false;};
  },[selected]);
  // Shops are usually added in walking order, so start where the last one on this side ends.
  // A distance somebody typed is never replaced.
  useEffect(() => {
    if (kept || !road || !side || loadedRoad!==selected || (offset!=='' && offset!==suggested.current)) return;
    const end = Math.max(0,...shops.filter(shop=>shop.road_side===side).map(shop=>shop.offset_m+shop.frontage_m));
    suggested.current = end<road.length_m ? String(Math.round(end*100)/100) : '';
    setOffset(suggested.current);
  },[road,side,shops,loadedRoad]);
  const from = number(offset),wide = number(frontage);
  const tooLong = road && from+wide>road.length_m;
  useEffect(()=>{width.current?.setCustomValidity(tooLong?'The shop goes past the end of this '+metres(road.length_m)+' road.':'');},[tooLong,road,selected]);
  const overlap = wide>0 && shops.find(shop=>shop.road_side===side && from<shop.offset_m+shop.frontage_m-.01 && shop.offset_m<from+wide-.01);
  async function create() {
    setBusy(true);setCreateError('');
    try {
      const added = await api('roads','POST',{...draft,area_type:draft.area_type || 'business_market',length_m:Number(draft.length_m)});
      setRoads(previous => [...previous,added]);choose(added.id,added);setCreating(false);setDraft({});
    } catch(e) {setCreateError(e.message);}
    finally {setBusy(false);}
  }
  function choose(id,added) {
    select(id);
    const next = added || roads.find(r=>r.id===id);
    if (next) setMarket(next.market);
    const same = id===record?.road_id;
    suggested.current = null;
    setSide(same ? record.road_side : '');setOffset(same ? record.offset_m : '');setFrontage(value => same ? record.frontage_m : value);
  }
  const same = r => r.market.toLowerCase()===market.trim().toLowerCase();
  const option = r => <option key={r.id} value={r.id}>{r.name} · {r.start_label} to {r.end_label}</option>;
  const near = roads.filter(same),others = roads.filter(r=>!same(r));
  return <>
    <label>Road<select name="roadId" value={selected} onChange={e=>choose(e.target.value)}>
      <option value="">Not on a road yet</option>{selected && !road && <option value={selected}>Current road</option>}
      {near.length>0 && <optgroup label={'In '+market.trim()}>{near.map(option)}</optgroup>}
      {others.length>0 && <optgroup label="Other markets">{others.map(r=><option key={r.id} value={r.id}>{r.market} · {r.name}</option>)}</optgroup>}
    </select></label>
    {!selected && !creating && <p className="field-hint">You can save now and place the shop later. It will be listed under “Not on the map”.</p>}
    <button type="button" className="text-button" onClick={()=>{setCreating(!creating);setCreateError('');setDraft({market});}}>{creating?'Cancel new road':'+ Add a road that is not listed'}</button>
    {creating && <div className="road-setup">
      <p className="field-hint">Pick a landmark at each end. You will place shops by their distance from the start.</p>
      {[['name','Road name','e.g. Station Road'],['market','Market','e.g. MG Road Market'],['start_label','Start landmark','e.g. Clock tower'],['end_label','End landmark','e.g. Bus stand'],['length_m','Length (m)','e.g. 120']].map(([key,label,example])=><label key={key}>{label}<input type={key==='length_m'?'number':'text'} min={key==='length_m'?'0.01':undefined} step="any" maxLength={key==='length_m'?undefined:120} placeholder={example} value={draft[key] || ''} onChange={e=>setDraft({...draft,[key]:e.target.value})}/></label>)}
      <label>Area type<select value={draft.area_type || 'business_market'} onChange={e=>setDraft({...draft,area_type:e.target.value})}><option value="business_market">Business market</option><option value="shopping_area">Shopping area</option></select></label>
      {createError && <p className="notice error" role="alert">{createError}</p>}
      <button type="button" className="secondary" disabled={busy || !['market','name','start_label','end_label','length_m'].every(key=>String(draft[key] || '').trim())} onClick={create}>{busy?'Creating…':'Create road'}</button>
    </div>}
    {error && <p className="notice error" role="alert">{error} <button type="button" className="text-button" onClick={retry}>Retry</button></p>}
    {selected && <div className="placement-fields">
      <fieldset className="side-choice"><legend>{road?`Walking from ${road.start_label} to ${road.end_label}, the shop is on your`:'Side of the road'}</legend>
        {[['left','Left'],['right','Right']].map(([value,label])=><label key={value}><input type="radio" name="side" value={value} checked={side===value} onChange={()=>setSide(value)} required/>{label}</label>)}
      </fieldset>
      <div className="field-pair">
        <label>{road?'Distance from '+road.start_label:'Distance from start'} (m)<input name="offsetM" type="number" min="0" max={road?.length_m} step="any" value={offset} onChange={e=>setOffset(e.target.value)} required/></label>
        <label>Width of the shop front (m)<input ref={width} name="frontageM" type="number" min="0.000001" max={road?.length_m} step="any" value={frontage} onChange={e=>setFrontage(e.target.value)} required placeholder="e.g. 4"/></label>
      </div>
      {side && offset!=='' && offset===suggested.current && Number(offset)>0 && <p className="field-hint">Filled in from where the last shop on this side ends. Change it if there is a gap.</p>}
      {tooLong && <p className="placement-warning" role="status">The shop goes past the end of this {metres(road.length_m)} road.</p>}
      {!tooLong && overlap && <p className="placement-warning" role="status">This overlaps {overlap.name} ({metres(overlap.offset_m)} to {metres(overlap.offset_m+overlap.frontage_m)}). Check the distance and width.</p>}
      {road && <RoadLine road={road} shops={shops} side={side} offset={from} frontage={wide} name={shopName}/>}
    </div>}
  </>;
}
