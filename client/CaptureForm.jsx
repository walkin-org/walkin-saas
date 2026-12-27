import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { api } from './api.js';
import { RoadFields } from './RoadFields.jsx';
import { Icon } from './Icon.jsx';
import { PhotoCropper } from './PhotoCropper.jsx';

const fileSize = bytes => bytes < 1024*1024 ? Math.max(1,Math.round(bytes/1024))+' KB' : (bytes/1024/1024).toFixed(1)+' MB';
function encode(file) {
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result.split(',')[1]);
    reader.onerror=()=>reject(new Error('This photo could not be read. Please choose it again.'));
    reader.readAsDataURL(file);
  });
}

const steps=['Photo','Shop details','Place on the road'];
// Photos smaller than this look soft in the app. They can still be saved.
const clearPixels=1080;

// Adding a shop goes through three steps. Every step stays in the page, so going back keeps
// what was entered. An existing shop opens on whatever it is still missing.
export function CaptureForm({record,start,onSave,onCancel,onArchive,onDelete,onDirty}) {
  const [step,setStep]=useState(record?.mime && !record.road_id?2:0);
  const [name,setName]=useState(record?.name || ''),[market,setMarket]=useState(record?.market || start?.market || '');
  const [roads,setRoads]=useState([]),[road,setRoad]=useState(record?.road_id || start?.roadId || '');
  const [roadsError,setRoadsError]=useState(''),[attempt,retry]=useState(0);
  const panels=useRef([]),title=useRef(null);
  useEffect(()=>{
    let active=true;
    api('roads').then(list=>{if(active){setRoads(list);setRoadsError('');}}).catch(e=>{if(active)setRoadsError(e.message);});
    return()=>{active=false;};
  },[attempt]);
  const [photo,setPhoto]=useState(null);
  const [reading,setReading]=useState(false);
  const [dragging,setDragging]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [photoError,setPhotoError]=useState('');
  const [cropping,setCropping]=useState(null),[opening,setOpening]=useState(false);
  const input=useRef(null),choose=useRef(null),sequence=useRef(0);
  useEffect(()=>()=>{sequence.current++;},[]);
  useEffect(()=>()=>{if(photo)URL.revokeObjectURL(photo.url);},[photo]);
  async function selectPhoto(files) {
    if(busy) return;
    setDragging(false);
    const attempt=++sequence.current;
    setPhotoError('');setReading(false);
    if(files.length!==1) {setPhotoError('Choose one storefront photo at a time.');return;}
    const file=files[0];
    if(!['image/jpeg','image/png'].includes(file.type)) {setPhotoError('Choose a JPG or PNG image.');return;}
    if(!file.size || file.size>5*1024*1024) {setPhotoError('Choose a non-empty image up to 5 MB.');return;}
    const url=URL.createObjectURL(file);
    setReading(true);
    try {
      const dimensions=await new Promise((resolve,reject)=>{
        const image=new Image();
        image.onload=()=>resolve({width:image.naturalWidth,height:image.naturalHeight});
        image.onerror=()=>reject(new Error('This file could not be opened as an image. Choose another photo.'));
        image.src=url;
      });
      if(attempt!==sequence.current) {URL.revokeObjectURL(url);return;}
      setPhoto({file,url,...dimensions});onDirty();setError('');
    } catch(e) {URL.revokeObjectURL(url);if(attempt===sequence.current)setPhotoError(e.message);}
    finally {if(attempt===sequence.current)setReading(false);}
  }
  // A newly chosen photo is cropped as it is. A saved photo is fetched first, and the crop
  // then replaces it when the capture is saved.
  async function startCrop() {
    if(busy || opening) return;
    setPhotoError('');
    if(photo) {setCropping({url:photo.url,width:photo.width,height:photo.height,type:photo.file.type,name:photo.file.name});return;}
    setOpening(true);
    let url;
    try {
      const response=await fetch('/api/storefronts/'+record.id+'/photo',{credentials:'same-origin',cache:'no-store'});
      if(!response.ok) throw new Error('The saved photo could not be opened for cropping.');
      const blob=await response.blob();
      url=URL.createObjectURL(blob);
      const dimensions=await new Promise((resolve,reject)=>{
        const image=new Image();
        image.onload=()=>resolve({width:image.naturalWidth,height:image.naturalHeight});
        image.onerror=()=>reject(new Error('The saved photo could not be opened for cropping.'));
        image.src=url;
      });
      setCropping({url,...dimensions,type:blob.type,name:record.name,temporary:true});
    } catch(e) {if(url)URL.revokeObjectURL(url);setPhotoError(e.message);}
    finally {setOpening(false);}
  }
  function closeCrop() {
    if(cropping?.temporary)URL.revokeObjectURL(cropping.url);
    setCropping(null);
  }
  function applyCrop(file,dimensions) {
    sequence.current++;
    setPhoto({file,url:URL.createObjectURL(file),...dimensions});
    onDirty();setError('');closeCrop();
  }
  function show(index) {
    if(index===step) return;
    flushSync(()=>setStep(index));
    title.current?.focus({preventScroll:true});
    const top=title.current?.closest('form').getBoundingClientRect().top;
    if(top<0)window.scrollBy({top:top-90});
  }
  // Opens the first step before end that still needs something, and says what.
  function ready(end) {
    if(reading) return false;
    if((!photo && !record?.mime) || photoError) {
      show(0);if(!photoError)setPhotoError('Add a photo of the shop first.');choose.current?.focus();return false;
    }
    for(let index=1;index<end;index++) {
      const field=[...panels.current[index].querySelectorAll('input,select,textarea')].find(item=>!item.checkValidity());
      if(field) {show(index);field.reportValidity();return false;}
    }
    return true;
  }
  const open=index=>{if(index<step || ready(index))show(index);};
  async function save(event) {
    event.preventDefault();
    if(busy || reading) return;
    if(!record && step<2) {open(step+1);return;}
    if(!ready(3)) return;
    const values=Object.fromEntries(new FormData(event.currentTarget));
    const {roadId,side,offsetM,frontageM,...details}=values;
    setBusy(true);setError('');
    try {
      const payload={...details,photo:photo?await encode(photo.file):'',placement:roadId?{roadId,side,offsetM:Number(offsetM),frontageM:Number(frontageM)}:null};
      const saved=await api('storefronts'+(record?'/'+record.id:''),record?'PUT':'POST',payload);
      onSave(saved);
    } catch(e) {setError(e.message);setBusy(false);}
  }
  const preview=photo?.url || (record?.mime?'/api/storefronts/'+record.id+'/photo?size=medium&v='+(record.photo_version || ''):null);
  const size=photo && Math.min(photo.width,photo.height);
  const shown=index=>({hidden:step!==index,ref:element=>{panels.current[index]=element;}});
  const finished=[Boolean(preview) && !photoError,Boolean(name.trim() && market.trim()),Boolean(road)];
  return <form onSubmit={save} onChange={onDirty} noValidate className="capture-form" aria-busy={busy} aria-label={record?'Edit shop':'Add a shop'}>
    <fieldset disabled={busy} className="capture-fieldset">
      <ol className="form-steps">{steps.map((label,index)=><li key={label} className={(step===index?'active ':'')+(finished[index]?'done':'')}>
        <button type="button" aria-current={step===index?'step':undefined} onClick={()=>open(index)}><span className="guide-number" aria-hidden="true">{finished[index] && step!==index?<Icon name="check"/>:index+1}</span><span>{label}{index===2 && <small>Optional</small>}</span></button></li>)}</ol>
      <h2 className="sr-only" ref={title} tabIndex="-1">Step {step+1} of 3: {steps[step]}</h2>
      <div className="capture-layout">
        <section className={step?'photo-panel is-small':'photo-panel'} aria-label="Shop photo">
          <input ref={input} className="sr-only" tabIndex="-1" aria-label="Shop photo file" type="file" accept="image/jpeg,image/png" onChange={event=>{selectPhoto(event.target.files);event.target.value='';}}/>
          <div className={'photo-dropzone'+(dragging?' is-dragging':'')+(preview?' has-preview':'')} onDragOver={event=>{event.preventDefault();if(!busy)setDragging(true);}} onDragLeave={event=>{if(!event.currentTarget.contains(event.relatedTarget))setDragging(false);}} onDrop={event=>{event.preventDefault();selectPhoto(event.dataTransfer.files);}}>
            {preview?<img className="photo-preview" src={preview} alt={record?'Photo of '+record.name:'Selected shop photo'}/>:<div className="drop-prompt"><span className="upload-symbol"><Icon name="upload"/></span><h3>Drop the shop photo here</h3><p>JPG or PNG, up to 5 MB</p></div>}
            {(!preview || step===0) && <button ref={choose} className={preview?'secondary replace-photo':'primary'} type="button" disabled={reading} onClick={()=>input.current?.click()}><Icon name={preview?'image':'plus'}/>{reading?'Opening photo…':preview?'Replace photo':'Choose photo'}</button>}
          </div>
          {step===0 && preview && <button type="button" className="secondary crop-photo" disabled={reading || opening} onClick={startCrop}><Icon name="crop"/>{opening?'Opening photo…':'Crop photo'}</button>}
          {step===0 && photo && <div className="file-details"><Icon name="image"/><div><strong title={photo.file.name}>{photo.file.name}</strong><span>{fileSize(photo.file.size)} · {photo.width} × {photo.height} px</span></div><button type="button" className="icon-button" aria-label="Remove selected photo" onClick={()=>{sequence.current++;setPhoto(null);setPhotoError('');onDirty();}}><Icon name="close"/></button></div>}
          {photoError && <p className="notice error" role="alert">{photoError}</p>}
        </section>
        <section className="details-panel">
          <div {...shown(0)}><h3 className="step-title">{preview?'Check the photo':'Take a clear photo'}</h3>
            {photo && <p className={size<clearPixels?'photo-check warn':'photo-check'} role="status">{size<clearPixels?`This photo is small (${photo.width} × ${photo.height} px) and may look blurry in the app. Use the original from the camera if you have it.`:'The photo is large enough to look sharp in the app.'}</p>}
            <ul className="photo-tips">
              <li><strong>Straight on</strong>Stand across the road, facing the shop.</li>
              <li><strong>The whole front</strong>From the sign down to the ground, edge to edge.</li>
              <li><strong>A sign you can read</strong>In focus, with no glare or strong shadow.</li>
              <li><strong>One shop only</strong>Crop out the neighbours. Avoid close-up faces and number plates.</li>
            </ul></div>
          <div {...shown(1)}><h3 className="step-title">Which shop is this?</h3>
            <label>Shop name<input name="name" value={name} onChange={event=>setName(event.target.value)} required maxLength="120" placeholder="As written on the sign" autoComplete="off"/></label>
            <label>Market or shopping area<input name="market" list="known-markets" value={market} onChange={event=>setMarket(event.target.value)} readOnly={Boolean(road)} required maxLength="120" placeholder="e.g. MG Road Market" autoComplete="off"/>{road && <small className="field-hint">Set by the road in step 3.</small>}</label>
            <datalist id="known-markets">{[...new Set(roads.map(item=>item.market))].map(item=><option key={item} value={item}/>)}</datalist>
            <label>Nearby landmark <small>Optional</small><textarea name="landmark" defaultValue={record?.landmark} maxLength="300" placeholder="e.g. Opposite the market entrance" rows="3"/></label></div>
          <div {...shown(2)}><h3 className="step-title">Where is it on the road?</h3>
            <RoadFields {...{record,start,market,setMarket,roads,setRoads}} shopName={name} selected={road} select={setRoad} error={roadsError} retry={()=>retry(count=>count+1)}/></div>
        </section>
      </div>
      {error && <p className="notice error" role="alert">{error} Your changes are still here. Please try saving again.</p>}
      <div className="capture-footer"><div>{record?<><button type="button" className="text-button archive-action" onClick={onArchive}>Archive shop</button>{onDelete&&<button type="button" className="text-button archive-action delete-action" onClick={onDelete}>Delete permanently</button>}</>:<button type="button" className="text-button" onClick={onCancel}>Cancel</button>}</div>
        <div className="form-actions">{record?<button type="button" className="secondary" onClick={onCancel}>Cancel</button>:step>0 && <button type="button" className="secondary" onClick={()=>show(step-1)}>Back</button>}
          <button className="primary" disabled={reading}>{busy?'Saving…':record?'Save changes':step<2?'Continue':road?'Save shop':'Save without a road'}</button></div></div>
    </fieldset>
    {cropping && <PhotoCropper source={cropping} onApply={applyCrop} onCancel={closeCrop}/>}
  </form>;
}

// Shown after a new shop is saved: what happened, and the next thing to do.
export function ShopSaved({shop,admin,libraryPath,onNext,onPlace}) {
  const title=useRef(null);
  useEffect(()=>{title.current?.focus();},[]);
  return <section className="shop-saved" aria-labelledby="saved-title">
    <span className="saved-mark"><Icon name="check"/></span>
    <h2 id="saved-title" ref={title} tabIndex="-1">{shop.name} is saved</h2>
    <p>{shop.road_id?'It is on the road map, and members can see it in the app.':'Members can see it in the app. It is not on a road yet, so it is missing from the road map.'}</p>
    <div className="saved-actions"><button type="button" className="primary" onClick={onNext}><Icon name="plus"/>{shop.road_id?'Add the next shop on this road':'Add another shop'}</button>
      {!shop.road_id && <button type="button" className="secondary" onClick={onPlace}><Icon name="pin"/>Place it on a road</button>}
      {admin && shop.road_id && <a className="secondary" href={'/admin/road-map?road=collection:'+shop.road_id}><Icon name="map"/>See the road map</a>}
      <a className="text-button" href={libraryPath}>View collection</a></div>
  </section>;
}
