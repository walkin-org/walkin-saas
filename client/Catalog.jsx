import { useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { CaptureForm, ShopSaved } from './CaptureForm.jsx';
import { Guide } from './Guide.jsx';
import { Icon } from './Icon.jsx';

const dateLabel = value => Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleDateString(undefined,{day:'numeric',month:'short',year:'numeric'}) : 'Date unavailable';
function ConfirmDialog({kind,name,onCancel,onConfirm,busy}) {
  const ref=useRef(null);
  useEffect(()=>{ref.current.showModal();},[]);
  return <dialog ref={ref} className="confirm-dialog" aria-labelledby="confirm-title" aria-describedby="confirm-description" onCancel={event=>{event.preventDefault();if(!busy)onCancel();}}>
    <h2 id="confirm-title">{kind==='archive'?'Archive this shop?':kind==='delete'?'Delete this shop permanently?':'Discard your changes?'}</h2>
    <p id="confirm-description">{kind==='archive'?`“${name}” will be removed from this collection and from the app. Its photo is kept.`:kind==='delete'?`“${name}” and its photo will be deleted for everyone. This cannot be undone.`:'Your unsaved photo and details will be lost.'}</p>
    <div className="dialog-actions"><button autoFocus type="button" className="secondary" disabled={busy} onClick={onCancel}>{kind==='discard'?'Keep editing':'Keep shop'}</button><button type="button" className="danger-button" disabled={busy} onClick={onConfirm}>{busy?(kind==='delete'?'Deleting…':'Archiving…'):kind==='archive'?'Archive shop':kind==='delete'?'Delete permanently':'Discard changes'}</button></div>
  </dialog>;
}

export function Catalog({all=false,mode='both'}) {
  const [rows,setRows]=useState(null),[editing,setEditing]=useState(null);
  const [query,setQuery]=useState(''),[filter,setFilter]=useState('all'),[sort,setSort]=useState('newest'),[search,setSearch]=useState('');
  const [counts,setCounts]=useState(null),[next,setNext]=useState(null),[loadingMore,setLoadingMore]=useState(false);
  const [revision,reload]=useState(0),[loading,setLoading]=useState(true),[loadError,setLoadError]=useState('');
  const [message,setMessage]=useState(''),[formKey,setFormKey]=useState(0),[start,setStart]=useState(null),[created,setCreated]=useState(null);
  const [confirm,setConfirm]=useState(null),[archiving,setArchiving]=useState(false),[archiveError,setArchiveError]=useState('');
  const dirty=useRef(false),heading=useRef(null),listing=useRef(0),justAdded=useRef(null);
  const showForm=mode==='create' || Boolean(editing);
  const libraryPath=all?'/admin/catalog':'/collector';
  const addShop=()=>location.assign(all?'/admin/new':'/collector/new');
  useEffect(()=>{
    const warn=event=>{if(dirty.current){event.preventDefault();event.returnValue='';}};
    window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);
  },[]);
  useEffect(()=>{
    if(mode==='create')return;
    // Anything still loading for the previous search, filter or sort is out of date.
    const current=++listing.current;
    setLoading(true);setLoadingMore(false);setLoadError('');
    api(listPath()).then(page=>{if(current===listing.current){setRows(page.items);setNext(page.nextCursor);setCounts(page.counts);}})
      .catch(e=>{if(current===listing.current)setLoadError(e.message);}).finally(()=>{if(current===listing.current)setLoading(false);});
    return()=>{listing.current++;};
  },[revision,mode,search,filter,sort]);
  // Search once typing pauses, not on every key.
  useEffect(()=>{const timer=setTimeout(()=>setSearch(query.trim()),300);return()=>clearTimeout(timer);},[query]);
  function listPath(cursor){return 'storefronts?'+new URLSearchParams({limit:'24',filter,sort,...(search&&{q:search}),...(cursor&&{cursor})});}
  async function showMore(){
    const current=listing.current;setLoadingMore(true);setLoadError('');
    try{
      const page=await api(listPath(next));
      if(current!==listing.current)return;
      setRows(shown=>[...shown,...page.items.filter(row=>!shown.some(item=>item.id===row.id))]);setNext(page.nextCursor);
    }catch(e){if(current===listing.current)setLoadError(e.message);}
    finally{if(current===listing.current)setLoadingMore(false);}
  }
  function focusHeading(){requestAnimationFrame(()=>heading.current?.focus());window.scrollTo({top:0});}
  function openForm(record=null){justAdded.current=record && record===created?record.id:null;setCreated(null);if(!record && !created)setStart(null);setEditing(record);setMessage('');setArchiveError('');dirty.current=false;focusHeading();}
  function closeForm(){dirty.current=false;setCreated(null);setConfirm(null);if(mode==='create'){location.assign(libraryPath);return;}setEditing(null);focusHeading();}
  function cancel(){if(dirty.current)setConfirm('discard');else closeForm();}
  function saved(record){
    dirty.current=false;setFormKey(n=>n+1);reload(n=>n+1);
    if(editing && editing.id!==justAdded.current){setMessage('“'+record.name+'” is updated.');setEditing(null);focusHeading();return;}
    setEditing(null);setCreated(record);setStart({market:record.market,roadId:record.road_id,side:record.road_side});window.scrollTo({top:0});
  }
  async function archive(){
    setArchiving(true);setArchiveError('');
    try{await api('storefronts/'+editing.id,'DELETE');setConfirm(null);dirty.current=false;setEditing(null);setMessage('Shop archived.');reload(n=>n+1);focusHeading();}
    catch(e){setArchiveError(e.message);setConfirm(null);}
    finally{setArchiving(false);}
  }
  async function remove(){
    setArchiving(true);setArchiveError('');
    try{await api('admin/storefronts/'+editing.id,'DELETE');setConfirm(null);dirty.current=false;setEditing(null);setMessage('Shop and photo deleted.');reload(n=>n+1);focusHeading();}
    catch(e){setArchiveError(e.message);setConfirm(null);}
    finally{setArchiving(false);}
  }
  const visible=rows || [];
  // A search reports how many are loaded so far; counting every match would mean reading them all.
  const total=search || !counts?visible.length+(next?'+':''):counts[filter];
  return <div className="collection-page">
    <div className="pagehead collection-heading"><div><h1 ref={heading} tabIndex="-1">{showForm?editing?'Edit shop':created?'Shop saved':'Add a shop':'Image collection'}</h1><p>{created?'':showForm?editing?'Open any step to change it, then save.':'Three short steps: a photo, the shop’s details, and its place on the road.':all?'Every shop your team has photographed. Members see these in the app.':'The shops you have photographed. Members see these in the app.'}</p></div>
      {!showForm && <button className="primary" onClick={addShop}><Icon name="plus"/>Add a shop</button>}
    </div>
    {!showForm && counts && <Guide label="How a shop gets on the map" current={!counts.all || counts.photo?0:counts.unmapped?1:2} steps={[
      {title:'Add shops',hint:counts.photo?counts.photo+' missing a photo':'Photo, name and market',onClick:()=>counts.photo?setFilter('photo'):addShop()},
      {title:'Place on a road',hint:counts.unmapped?counts.unmapped+' to place':counts.all?'All placed':'Side and distance',onClick:()=>setFilter('unmapped')},
      all?{title:'Check the road map',hint:'See the whole street',href:'/admin/road-map'}:{title:'Done',hint:'Members see it in the app'}]}/>}
    {message && <div className="notice success" role="status"><Icon name="check"/><span>{message}</span><button className="icon-button" aria-label="Dismiss message" onClick={()=>setMessage('')}><Icon name="close"/></button></div>}
    {archiveError && <p className="notice error" role="alert">{archiveError}</p>}
    {created?<ShopSaved shop={created} admin={all} libraryPath={libraryPath} onNext={()=>openForm()} onPlace={()=>openForm(created)}/>:showForm?<CaptureForm key={(editing?.id || 'new')+formKey} record={editing} start={start} onSave={saved} onCancel={cancel} onArchive={()=>setConfirm('archive')} onDelete={all?()=>setConfirm('delete'):undefined} onDirty={()=>{dirty.current=true;}}/>:<>
      <div className="collection-toolbar"><div className="collection-tabs" role="group" aria-label="Filter shops">{[['all','All shops'],['photo','Needs photo'],['unmapped','Not on the map']].map(([value,label])=><button key={value} className={filter===value?'active':''} aria-pressed={filter===value} onClick={()=>setFilter(value)}>{label}<span>{counts?counts[value]:'—'}</span></button>)}</div>
        <label className="search-field"><span className="sr-only">Search shops</span><Icon name="search"/><input type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search name or market"/></label>
      </div>
      <div className="collection-meta"><span aria-live="polite">{loading?rows?'Updating collection…':'Loading collection…':`${total} ${total===1?'shop':'shops'}${search?' found':''}`}</span><label className="sort-field">Sort by<select aria-label="Sort shops" value={sort} onChange={e=>setSort(e.target.value)}><option value="newest">Newest first</option><option value="oldest">Oldest first</option><option value="name">Name A–Z</option></select></label></div>
      {loadError && <div className="notice error" role="alert"><span>{loadError}</span><button type="button" className="secondary" onClick={()=>reload(n=>n+1)}>Try again</button></div>}
      {rows===null && loading?<div className="capture-grid" aria-label="Loading shops" aria-busy="true">{Array.from({length:6},(_,i)=><div key={i} className="capture-skeleton" aria-hidden="true"><div className="skeleton-image"/><span className="placeholder"/><span className="placeholder"/></div>)}</div>:visible.length?<div className="capture-grid">{visible.map(row=><button type="button" className="capture-card" key={row.id} aria-label={'Edit shop: '+row.name} onClick={()=>openForm(row)}>
        <div className={'capture-thumbnail'+(!row.mime?' no-photo':'')}>{row.mime?<img alt={'Storefront of '+row.name} loading="lazy" src={'/api/storefronts/'+row.id+'/photo?size=small&v='+(row.photo_version || revision)}/>:<div className="missing-photo"><Icon name="image"/><span>Add a photo</span></div>}<span className={'capture-badge '+(!row.mime?'missing':row.road_id?'mapped':'unmapped')}>{!row.mime?'Needs photo':row.road_id?'On the map':'Not on the map'}</span></div>
        <div className="capture-card-body"><h2>{row.name}</h2><p><Icon name="pin"/>{row.market}</p><div className="capture-card-meta"><time dateTime={row.created}>{dateLabel(row.created)}</time><span>{row.mime==='image/png'?'PNG':row.mime?'JPG':'No image'}</span></div>{all && <small className="capture-owner">{row.owner || 'Unassigned capture'}</small>}</div>
      </button>)}</div>:!loading && !loadError?<div className="collection-empty"><span className="empty-symbol"><Icon name={query?'search':'image'}/></span><h2>{query || filter!=='all'?'No shops to show':'Your collection starts here'}</h2><p>{query || filter!=='all'?'Try another search or choose a different filter.':'Take a photo of a shop front, then add its name and place on the road.'}</p><button className={query || filter!=='all'?'secondary':'primary'} onClick={()=>{if(query || filter!=='all'){setQuery('');setSearch('');setFilter('all');}else addShop();}}>{query || filter!=='all'?'Clear filters':'Add the first shop'}</button></div>:null}
      {next && !loading && <div className="load-more"><span>Showing {visible.length}{!search && counts?' of '+counts[filter]:''}</span><button className="secondary" disabled={loadingMore} onClick={showMore}>{loadingMore?'Loading…':'Show more shops'}</button></div>}
    </>}
    {confirm && <ConfirmDialog kind={confirm} name={editing?.name} busy={archiving} onCancel={()=>setConfirm(null)} onConfirm={confirm==='archive'?archive:confirm==='delete'?remove:closeForm}/>}
  </div>;
}
