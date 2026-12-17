import { useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { RoadFields } from './RoadFields.jsx';
import { Icon } from './Icon.jsx';
import { PhotoCropper } from './PhotoCropper.jsx';

const dateLabel = value => Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleDateString(undefined,{day:'numeric',month:'short',year:'numeric'}) : 'Date unavailable';
const fileSize = bytes => bytes < 1024*1024 ? Math.max(1,Math.round(bytes/1024))+' KB' : (bytes/1024/1024).toFixed(1)+' MB';
function encode(file) {
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result.split(',')[1]);
    reader.onerror=()=>reject(new Error('This photo could not be read. Please choose it again.'));
    reader.readAsDataURL(file);
  });
}

function ConfirmDialog({kind,name,onCancel,onConfirm,busy}) {
  const ref=useRef(null);
  useEffect(()=>{ref.current.showModal();},[]);
  return <dialog ref={ref} className="confirm-dialog" aria-labelledby="confirm-title" aria-describedby="confirm-description" onCancel={event=>{event.preventDefault();if(!busy)onCancel();}}>
    <h2 id="confirm-title">{kind==='archive'?'Archive this capture?':kind==='delete'?'Delete this capture permanently?':'Discard your changes?'}</h2>
    <p id="confirm-description">{kind==='archive'?`“${name}” will be removed from this collection and the Android catalog. Its stored image will be retained.`:kind==='delete'?`“${name}” and its photo will be deleted for everyone. This cannot be undone.`:'Your unsaved photo and details will be lost.'}</p>
    <div className="dialog-actions"><button autoFocus type="button" className="secondary" disabled={busy} onClick={onCancel}>{kind==='discard'?'Keep editing':'Keep capture'}</button><button type="button" className="danger-button" disabled={busy} onClick={onConfirm}>{busy?(kind==='delete'?'Deleting…':'Archiving…'):kind==='archive'?'Archive capture':kind==='delete'?'Delete permanently':'Discard changes'}</button></div>
  </dialog>;
}

function CaptureForm({record,initialMarket,onSave,onCancel,onArchive,onDelete,onDirty}) {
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
  async function save(event) {
    event.preventDefault();
    if(busy || reading) return;
    if(!photo && !record?.mime) {setPhotoError('Add a storefront photo before saving.');choose.current?.focus();return;}
    if(photoError) {choose.current?.focus();return;}
    const values=Object.fromEntries(new FormData(event.currentTarget));
    const {roadId,side,offsetM,frontageM,...details}=values;
    setBusy(true);setError('');
    try {
      const payload={...details,photo:photo?await encode(photo.file):'',placement:roadId?{roadId,side,offsetM:Number(offsetM),frontageM:Number(frontageM)}:null};
      const saved=await api('storefronts'+(record?'/'+record.id:''),record?'PUT':'POST',payload);
      onSave(saved);
    } catch(e) {setError(e.message);setBusy(false);}
  }
  const preview=photo?.url || (record?.mime?'/api/storefronts/'+record.id+'/photo':null);
  return <form onSubmit={save} onChange={onDirty} className="capture-form" aria-busy={busy}>
    <fieldset disabled={busy} className="capture-fieldset">
      <div className="capture-layout">
        <section className="photo-panel" aria-labelledby="photo-heading"><div className="section-heading"><h2 id="photo-heading">Storefront photo</h2><span>JPG or PNG · up to 5 MB</span></div>
          <input ref={input} className="sr-only" tabIndex="-1" aria-label="Storefront photo file" type="file" accept="image/jpeg,image/png" onChange={event=>{selectPhoto(event.target.files);event.target.value='';}}/>
          <div className={'photo-dropzone'+(dragging?' is-dragging':'')+(preview?' has-preview':'')} onDragOver={event=>{event.preventDefault();if(!busy)setDragging(true);}} onDragLeave={event=>{if(!event.currentTarget.contains(event.relatedTarget))setDragging(false);}} onDrop={event=>{event.preventDefault();selectPhoto(event.dataTransfer.files);}}>
            {preview?<img className="photo-preview" src={preview} alt={record?'Photo of '+record.name:'Selected storefront photo'}/>:<div className="drop-prompt"><span className="upload-symbol"><Icon name="upload"/></span><h3>Drop your storefront photo here</h3><p>Or choose a photo from your device.</p></div>}
            <button ref={choose} className={preview?'secondary replace-photo':'primary'} type="button" disabled={reading} onClick={()=>input.current?.click()}><Icon name={preview?'image':'plus'}/>{reading?'Opening photo…':preview?'Replace photo':'Choose photo'}</button>
          </div>
          {preview && <button type="button" className="secondary crop-photo" disabled={reading || opening} onClick={startCrop}><Icon name="crop"/>{opening?'Opening photo…':'Crop photo'}</button>}
          {photo && <div className="file-details"><Icon name="check"/><div><strong title={photo.file.name}>{photo.file.name}</strong><span>{fileSize(photo.file.size)} · {photo.width} × {photo.height} px</span></div><button type="button" className="icon-button" aria-label="Remove selected photo" onClick={()=>{sequence.current++;setPhoto(null);setPhotoError('');onDirty();}}><Icon name="close"/></button></div>}
          {photoError && <p className="notice error" role="alert">{photoError}</p>}
          <div className="photo-guidance"><h3>A good capture starts here</h3><p>Face the storefront straight on. Keep the full entrance and shop sign in frame, with text sharp enough to read.</p></div>
        </section>
        <section className="details-panel" aria-labelledby="details-heading"><div className="section-heading"><h2 id="details-heading">Capture details</h2><span>Make it easy to find.</span></div>
          <label>Storefront name<input autoFocus={Boolean(record)} name="name" defaultValue={record?.name} required maxLength="120" placeholder="e.g. Mehta Textiles" autoComplete="off"/></label>
          <RoadFields record={record} initialMarket={initialMarket}/>
          <label>Nearby landmark <small>Optional</small><textarea name="landmark" defaultValue={record?.landmark} maxLength="300" placeholder="e.g. Opposite the market entrance" rows="3"/></label>
        </section>
      </div>
      {error && <p className="notice error" role="alert">{error} Your changes are still here. Please try saving again.</p>}
      <div className="capture-footer"><div>{record?<><button type="button" className="text-button archive-action" onClick={onArchive}>Archive capture</button>{onDelete&&<button type="button" className="text-button archive-action delete-action" onClick={onDelete}>Delete permanently</button>}</>:<span className="field-hint">Photo and details are saved together.</span>}</div><div className="form-actions"><button type="button" className="secondary" onClick={onCancel}>Cancel</button><button className="primary" disabled={reading || Boolean(photoError)}><Icon name="check"/>{busy?'Saving capture…':record?'Save changes':'Save capture'}</button></div></div>
    </fieldset>
    {cropping && <PhotoCropper source={cropping} onApply={applyCrop} onCancel={closeCrop}/>}
  </form>;
}

export function Catalog({all=false,mode='both'}) {
  const [rows,setRows]=useState(null),[editing,setEditing]=useState(null),[adding,setAdding]=useState(false);
  const [query,setQuery]=useState(''),[filter,setFilter]=useState('all'),[sort,setSort]=useState('newest'),[limit,setLimit]=useState(12);
  const [revision,reload]=useState(0),[loading,setLoading]=useState(true),[loadError,setLoadError]=useState('');
  const [message,setMessage]=useState(''),[formKey,setFormKey]=useState(0),[lastMarket,setLastMarket]=useState('');
  const [confirm,setConfirm]=useState(null),[archiving,setArchiving]=useState(false),[archiveError,setArchiveError]=useState('');
  const dirty=useRef(false),heading=useRef(null);
  const showForm=mode==='create' || adding || Boolean(editing);
  const libraryPath=all?'/admin/catalog':'/collector';
  useEffect(()=>{
    const warn=event=>{if(dirty.current){event.preventDefault();event.returnValue='';}};
    window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);
  },[]);
  useEffect(()=>{
    if(mode==='create')return;
    let active=true;setLoading(true);setLoadError('');
    api('storefronts').then(data=>{if(active)setRows(data);}).catch(e=>{if(active)setLoadError(e.message);}).finally(()=>{if(active)setLoading(false);});
    return()=>{active=false;};
  },[revision,mode]);
  useEffect(()=>{setLimit(12);},[query,filter,sort]);
  function focusHeading(){requestAnimationFrame(()=>heading.current?.focus());window.scrollTo({top:0});}
  function openForm(record=null){setEditing(record);setAdding(!record);setMessage('');setArchiveError('');dirty.current=false;focusHeading();}
  function closeForm(){dirty.current=false;setConfirm(null);if(mode==='create'){location.assign(libraryPath);return;}setEditing(null);setAdding(false);focusHeading();}
  function cancel(){if(dirty.current)setConfirm('discard');else closeForm();}
  function saved(record){dirty.current=false;setLastMarket(record.market);setFormKey(n=>n+1);setEditing(null);setAdding(false);setMessage('“'+record.name+'” saved to your collection.');reload(n=>n+1);focusHeading();}
  async function archive(){
    setArchiving(true);setArchiveError('');
    try{await api('storefronts/'+editing.id,'DELETE');setConfirm(null);dirty.current=false;setEditing(null);setAdding(false);setMessage('Capture archived.');reload(n=>n+1);focusHeading();}
    catch(e){setArchiveError(e.message);setConfirm(null);}
    finally{setArchiving(false);}
  }
  async function remove(){
    setArchiving(true);setArchiveError('');
    try{await api('admin/storefronts/'+editing.id,'DELETE');setConfirm(null);dirty.current=false;setEditing(null);setAdding(false);setMessage('Capture and photo deleted.');reload(n=>n+1);focusHeading();}
    catch(e){setArchiveError(e.message);setConfirm(null);}
    finally{setArchiving(false);}
  }
  const data=rows || [];
  const counts={all:data.length,photo:data.filter(row=>!row.mime).length,unmapped:data.filter(row=>!row.road_id).length};
  const needle=query.trim().toLowerCase();
  const visible=data.filter(row=>(filter==='all' || (filter==='photo'?!row.mime:!row.road_id)) && [row.name,row.market,row.landmark].some(value=>(value || '').toLowerCase().includes(needle))).sort((a,b)=>sort==='name'?a.name.localeCompare(b.name):sort==='oldest'?String(a.created).localeCompare(String(b.created)):String(b.created).localeCompare(String(a.created)));
  return <div className="collection-page">
    <div className="pagehead collection-heading"><div><div className="eyebrow">{showForm?'Storefront collection':all?'Your workspace':'Your workspace'}</div><h1 ref={heading} tabIndex="-1">{showForm?editing?'Edit capture':'New capture':'Image collection'}</h1><p>{showForm?'One clear photo. A few useful details.':all?'A shared library of storefront photos and location details.':'Your storefront photos, organized in one place.'}</p></div>
      {!showForm && <button className="primary" onClick={()=>openForm()}><Icon name="plus"/>New capture</button>}
    </div>
    {message && <div className="notice success" role="status"><Icon name="check"/><span>{message}</span>{mode==='create' && <a href={libraryPath}>View collection</a>}<button className="icon-button" aria-label="Dismiss message" onClick={()=>setMessage('')}><Icon name="close"/></button></div>}
    {archiveError && <p className="notice error" role="alert">{archiveError}</p>}
    {showForm?<CaptureForm key={(editing?.id || 'new')+formKey} record={editing} initialMarket={lastMarket} onSave={saved} onCancel={cancel} onArchive={()=>setConfirm('archive')} onDelete={all?()=>setConfirm('delete'):undefined} onDirty={()=>{dirty.current=true;}}/>:<>
      <div className="collection-toolbar"><div className="collection-tabs" role="group" aria-label="Filter captures">{[['all','All captures'],['photo','Needs photo'],['unmapped','Unmapped']].map(([value,label])=><button key={value} className={filter===value?'active':''} aria-pressed={filter===value} onClick={()=>setFilter(value)}>{label}<span>{rows===null?'—':counts[value]}</span></button>)}</div>
        <label className="search-field"><span className="sr-only">Search captures</span><Icon name="search"/><input type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search name or market"/></label>
      </div>
      <div className="collection-meta"><span aria-live="polite">{loading?rows?'Updating collection…':'Loading collection…':`${visible.length} ${visible.length===1?'capture':'captures'}${query?' found':''}`}</span><label className="sort-field">Sort by<select aria-label="Sort captures" value={sort} onChange={e=>setSort(e.target.value)}><option value="newest">Newest first</option><option value="oldest">Oldest first</option><option value="name">Name A–Z</option></select></label></div>
      {loadError && <div className="notice error" role="alert"><span>{loadError}</span><button type="button" className="secondary" onClick={()=>reload(n=>n+1)}>Try again</button></div>}
      {rows===null && loading?<div className="capture-grid" aria-label="Loading captures" aria-busy="true">{Array.from({length:6},(_,i)=><div key={i} className="capture-skeleton" aria-hidden="true"><div className="skeleton-image"/><span className="placeholder"/><span className="placeholder"/></div>)}</div>:visible.length?<div className="capture-grid">{visible.slice(0,limit).map(row=><button type="button" className="capture-card" key={row.id} aria-label={'Edit capture: '+row.name} onClick={()=>openForm(row)}>
        <div className={'capture-thumbnail'+(!row.mime?' no-photo':'')}>{row.mime?<img alt={'Storefront of '+row.name} loading="lazy" src={'/api/storefronts/'+row.id+'/photo?v='+revision}/>:<div className="missing-photo"><Icon name="image"/><span>Add a storefront photo</span></div>}<span className={'capture-badge '+(!row.mime?'missing':row.road_id?'mapped':'unmapped')}>{!row.mime?'Needs photo':row.road_id?'Mapped':'Unmapped'}</span></div>
        <div className="capture-card-body"><h2>{row.name}</h2><p><Icon name="pin"/>{row.market}</p><div className="capture-card-meta"><time dateTime={row.created}>{dateLabel(row.created)}</time><span>{row.mime==='image/png'?'PNG':row.mime?'JPG':'No image'}</span></div>{all && <small className="capture-owner">{row.owner || 'Unassigned capture'}</small>}</div>
      </button>)}</div>:!loading && !loadError?<div className="collection-empty"><span className="empty-symbol"><Icon name={query?'search':'image'}/></span><h2>{query || filter!=='all'?'No captures to show':'Your collection starts here'}</h2><p>{query || filter!=='all'?'Try another search or choose a different filter.':'Add your first storefront photo and its location details.'}</p><button className={query || filter!=='all'?'secondary':'primary'} onClick={()=>{if(query || filter!=='all'){setQuery('');setFilter('all');}else openForm();}}>{query || filter!=='all'?'Clear filters':'Create first capture'}</button></div>:null}
      {visible.length>limit && <div className="load-more"><span>Showing {limit} of {visible.length}</span><button className="secondary" onClick={()=>setLimit(n=>n+12)}>Show more captures</button></div>}
    </>}
    {confirm && <ConfirmDialog kind={confirm} name={editing?.name} busy={archiving} onCancel={()=>setConfirm(null)} onConfirm={confirm==='archive'?archive:confirm==='delete'?remove:closeForm}/>}
  </div>;
}
