import {useEffect,useState} from 'react';
import {api} from './api.js';
import {Icon} from './Icon.jsx';

export function RoadFields({record,initialMarket=''}) {
  const [roads,setRoads] = useState([]);
  const [selected,select] = useState(record?.road_id || '');
  const [market,setMarket] = useState(record?.market || initialMarket);
  const [expanded,setExpanded] = useState(Boolean(record?.road_id));
  const [creating,setCreating] = useState(false);
  const [draft,setDraft] = useState({});
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [attempt,retry] = useState(0);
  useEffect(() => {
    let active = true;
    api('roads').then(result => {if (active) {setRoads(result);setError('');}})
      .catch(e => {if (active) setError(e.message);});
    return () => {active=false;};
  },[attempt]);
  const road = roads.find(r => r.id===selected);
  async function create() {
    setBusy(true);setError('');
    try {
      const added = await api('roads','POST',{...draft,area_type:draft.area_type || 'business_market',length_m:Number(draft.length_m)});
      setRoads(previous => [...previous,added]);select(added.id);setMarket(added.market);setCreating(false);setDraft({});
    } catch(e) {setError(e.message);}
    finally {setBusy(false);}
  }
  return <>
    <label>Market or shopping area<input name="market" value={road?.market || market} onChange={e=>setMarket(e.target.value)} readOnly={Boolean(selected)} required maxLength="120" placeholder="e.g. MG Road Market"/>{selected && <small className="field-hint">Set by the selected road.</small>}</label>
    <div className="map-disclosure">
      <button type="button" className="disclosure-button" aria-expanded={expanded} aria-controls="map-fields" onClick={()=>setExpanded(!expanded)}><Icon name="pin"/><span>Map placement <small>{selected?'Road selected':'Optional'}</small></span><Icon name="chevron"/></button>
      <fieldset hidden={!expanded} className="road-fields" id="map-fields" onInvalidCapture={event=>{if(expanded)return;event.preventDefault();setExpanded(true);const field=event.target;requestAnimationFrame(()=>field.reportValidity());}}><legend className="sr-only">Map placement</legend>
        <p className="field-hint">Place the storefront along a road to include it in the street map.</p>
        <label>Road<select name="roadId" value={selected} onChange={e=>{select(e.target.value);setExpanded(true);}}>
          <option value="">No road selected</option>{selected && !road && <option value={selected}>Current road</option>}
          {roads.map(r=><option key={r.id} value={r.id}>{r.market} · {r.name}</option>)}
        </select></label>
        <button type="button" className="text-button" onClick={()=>{setCreating(!creating);setDraft({market});}}>{creating?'Cancel road setup':'+ Create a road'}</button>
        {creating && <div className="road-setup">
          <label>Area type<select value={draft.area_type || 'business_market'} onChange={e=>setDraft({...draft,area_type:e.target.value})}><option value="business_market">Business market</option><option value="shopping_area">Shopping area</option></select></label>
          {[['market','Market'],['name','Road name'],['start_label','Start landmark'],['end_label','End landmark'],['length_m','Length (m)']].map(([key,label])=><label key={key}>{label}<input type={key==='length_m'?'number':'text'} min={key==='length_m'?'0.01':undefined} step="any" maxLength={key==='length_m'?undefined:120} value={draft[key] || ''} onChange={e=>setDraft({...draft,[key]:e.target.value})}/></label>)}
          <button type="button" className="secondary" disabled={busy || !['market','name','start_label','end_label','length_m'].every(key=>String(draft[key] || '').trim())} onClick={create}>{busy?'Creating…':'Create road'}</button>
        </div>}
        {error && <p className="notice error" role="alert">{error} <button type="button" className="text-button" onClick={()=>retry(n=>n+1)}>Retry</button></p>}
        {selected && <div className="placement-fields">
          {road && <p className="field-hint">{road.start_label} to {road.end_label} · {road.length_m} m</p>}
          <label>Side, facing the end landmark<select name="side" defaultValue={record?.road_side || ''} required><option value="">Choose a side</option><option value="left">Left</option><option value="right">Right</option></select></label>
          <div className="field-pair"><label>Offset from start (m)<input name="offsetM" type="number" min="0" max={road?.length_m} step="any" defaultValue={record?.offset_m ?? ''} required/></label>
          <label>Frontage width (m)<input name="frontageM" type="number" min="0.000001" max={road?.length_m} step="any" defaultValue={record?.frontage_m ?? ''} required/></label></div>
        </div>}
      </fieldset>
    </div>
  </>;
}
