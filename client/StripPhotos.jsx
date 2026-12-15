import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {planImages} from './strip-images.js';

// Fetch only same-origin processed files. Bearer tokens never travel to the object store.
async function decodePhoto(path,token,signal,priority){
  const response=await fetch(path,{mode:'same-origin',redirect:'error',cache:'no-store',signal,priority,
    headers:token?{Authorization:'Bearer '+token}:{}});
  if(!response.ok)throw Object.assign(Error('Photo unavailable'),{status:response.status});
  const url=URL.createObjectURL(await response.blob());
  try{
    const picture=new Image();
    picture.src=url;
    await picture.decode();
    signal.throwIfAborted();
    return url;
  }catch(error){URL.revokeObjectURL(url);throw error;}
}

// Keep the visible thumbnail while a larger version decodes. Revoke every blob on page change.
export function usePhoto(item,token,plan){
  const [photo,setPhoto]=useState(null),[failed,fail]=useState(false);
  const current=useRef(null);
  const name=plan?.name;
  useEffect(()=>()=>{
    if(current.current)URL.revokeObjectURL(current.current.url);
    current.current=null;
  },[]);
  useEffect(()=>{
    if(!name)return;
    const sizes=['placeholder','thumb','small','tile','full'];
    if(current.current&&sizes.indexOf(current.current.name)>=sizes.indexOf(name))return;
    const main=new AbortController(),preview=new AbortController();
    const show=(size,url)=>{
      if(current.current)URL.revokeObjectURL(current.current.url);
      current.current={name:size,url};
      setPhoto(current.current);
    };
    fail(false);
    if(plan.preview&&!current.current){
      decodePhoto(item.image.placeholder,token,preview.signal,'high')
        .then(url=>show('placeholder',url)).catch(()=>{}); // A missing preview cannot block the selected image.
    }
    async function download(){
      try{
        const url=await decodePhoto(item.image[name],token,main.signal,plan.preload?'low':'high');
        preview.abort();
        show(name,url);
      }catch(error){
        if(main.signal.aborted)return;
        preview.abort();
        if([401,403,404,410].includes(error.status)){
          if(current.current)URL.revokeObjectURL(current.current.url);
          current.current=null;
          setPhoto(null);
        }
        fail(true);
      }
    }
    download();
    return ()=>{main.abort();preview.abort();};
    // Scrolling a prefetched card into view must not restart its in-flight request.
  },[name,token,item]);
  return {photo,failed};
}

export function EnlargedPhoto({item,token,thumbnail,close}){
  const modal=useRef(null);
  const {photo,failed}=usePhoto(item,token,{name:'full'});
  useEffect(()=>{
    const el=modal.current;
    el.showModal();
    return ()=>el.close();
  },[]);
  return <dialog ref={modal} className="strip-detail" aria-label={item.name} onCancel={close}>
    <header><strong>{item.label} · {item.name}</strong><button onClick={close}>Close</button></header>
    {failed?<p role="alert">Full photo unavailable</p>:<>
      {(photo||thumbnail)&&<img src={(photo||thumbnail).url} alt={item.name} data-size={(photo||thumbnail).name}/>}
      {!photo&&<p role="status">Loading full photo…</p>}
    </>}
  </dialog>;
}

function Frontage({item,token,onReport,plan}){
  const [full,expand]=useState(false);
  const {photo,failed}=usePhoto(item,token,plan);
  return <figure>
    <button className="strip-photo" data-capture={item.captureId} aria-label={'Enlarge '+item.name}
      aria-haspopup="dialog" onClick={()=>expand(true)}>
      {failed?<span>Photo unavailable</span>:photo&&<img data-size={photo.name} src={photo.url} alt={item.name}/>}
    </button>
    <figcaption><b>{item.label}</b> {item.name}
      <small>{[Math.round(item.offsetM)+' m',item.floorLabel,item.unitLabel].filter(Boolean).join(' · ')}</small>
    </figcaption>
    {token&&<button className="quiet" onClick={()=>onReport(item)}>Report</button>}
    {full&&<EnlargedPhoto item={item} token={token} thumbnail={photo} close={()=>expand(false)}/>}
  </figure>;
}

export function StripPhotos({view,token,onReport}){
  const grid=useRef(null);
  const [plan,setPlan]=useState({});
  useLayoutEffect(()=>{
    const items=new Map([...view.left,...view.right].map(item=>[item.captureId,item]));
    const buttons=Array.from(grid.current.querySelectorAll('[data-capture]'));
    let previous=window.scrollY,direction=0,frame;
    const connection=navigator.connection;
    function measure(){
      frame=undefined;
      const scroll=window.scrollY;
      if(scroll!==previous)direction=Math.sign(scroll-previous);
      previous=scroll;
      const cards=buttons.map(button=>{
        const {top,bottom,width}=button.getBoundingClientRect();
        return {top,bottom,width,item:items.get(button.dataset.capture)};
      });
      const next=planImages(cards,{height:window.innerHeight,density:window.devicePixelRatio,direction,connection});
      setPlan(old=>JSON.stringify(old)===JSON.stringify(next)?old:next);
    }
    const schedule=()=>{frame??=requestAnimationFrame(measure);};
    measure();
    const observer=new ResizeObserver(schedule);
    observer.observe(grid.current);
    window.addEventListener('scroll',schedule,{passive:true});
    window.addEventListener('resize',schedule);
    connection?.addEventListener('change',schedule);
    return ()=>{
      observer.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll',schedule);
      window.removeEventListener('resize',schedule);
      connection?.removeEventListener('change',schedule);
    };
  },[view]);
  return <div className="survey-pair" ref={grid}>
    {['left','right'].map(side=><section key={side}><h2>{side==='left'?'Left':'Right'}</h2>
      {view[side].map(item=><Frontage key={item.captureId} {...{item,token,onReport}} plan={plan[item.captureId]}/>)}
    </section>)}
  </div>;
}
