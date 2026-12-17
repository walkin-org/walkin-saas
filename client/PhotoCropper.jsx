import {useEffect,useRef,useState} from 'react';

// Crop a storefront photo in the browser before it is saved. The crop is kept as fractions
// of the picture, so it is exact at the photo's full resolution whatever size it is shown at.
const shapes=[['free','Free',0],['4:5','Portrait 4:5',4/5],['1:1','Square',1],['4:3','Landscape 4:3',4/3],['16:9','Wide 16:9',16/9]];
const least=0.05;
const clamp=(value,low,high)=>Math.min(high,Math.max(low,value));

// The largest centred rectangle of a given shape. ratio is width / height in pixels.
export function fit(ratio,width,height){
  if(!ratio)return {x:0,y:0,w:1,h:1};
  const w=Math.min(1,ratio*height/width),h=w*width/(ratio*height);
  return {x:(1-w)/2,y:(1-h)/2,w,h};
}

// Drag one corner while the opposite corner stays where it is.
export function resize(start,corner,dx,dy,ratio,width,height){
  const west=corner.includes('w'),north=corner.includes('n');
  const anchorX=west?start.x+start.w:start.x,anchorY=north?start.y+start.h:start.y;
  const roomX=west?anchorX:1-anchorX,roomY=north?anchorY:1-anchorY;
  let w=clamp(west?start.w-dx:start.w+dx,least,roomX),h=clamp(north?start.h-dy:start.h+dy,least,roomY);
  if(ratio){
    h=w*width/(ratio*height);
    if(h>roomY){h=roomY;w=h*ratio*height/width;}
    if(h<least){h=least;w=Math.min(roomX,h*ratio*height/width);}
  }
  return {x:west?anchorX-w:anchorX,y:north?anchorY-h:anchorY,w,h};
}

export function pixels(crop,width,height){
  const left=Math.round(crop.x*width),top=Math.round(crop.y*height);
  return {left,top,width:Math.max(1,Math.min(width-left,Math.round(crop.w*width))),height:Math.max(1,Math.min(height-top,Math.round(crop.h*height)))};
}

export function PhotoCropper({source,onApply,onCancel}){
  const dialog=useRef(null),stage=useRef(null),picture=useRef(null),drag=useRef(null);
  const [crop,setCrop]=useState({x:0,y:0,w:1,h:1}),[shape,setShape]=useState('free');
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const ratio=shapes.find(item=>item[0]===shape)[2];
  const area=pixels(crop,source.width,source.height);
  const whole=area.width===source.width&&area.height===source.height;
  useEffect(()=>{dialog.current.showModal();},[]);
  function choose(name){
    setShape(name);
    setCrop(fit(shapes.find(item=>item[0]===name)[2],source.width,source.height));
  }
  function begin(event,mode){
    if(busy)return;
    event.preventDefault();event.stopPropagation();
    const bounds=stage.current.getBoundingClientRect();
    drag.current={mode,x:event.clientX,y:event.clientY,start:crop,width:bounds.width,height:bounds.height};
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function move(event){
    const state=drag.current;if(!state)return;
    const dx=(event.clientX-state.x)/state.width,dy=(event.clientY-state.y)/state.height;
    if(state.mode==='move')setCrop({...state.start,x:clamp(state.start.x+dx,0,1-state.start.w),y:clamp(state.start.y+dy,0,1-state.start.h)});
    else setCrop(resize(state.start,state.mode,dx,dy,ratio,source.width,source.height));
  }
  const end=()=>{drag.current=null;};
  // Arrow keys move the crop; with Shift they resize it from the bottom-right corner.
  function keys(event){
    const step={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[event.key];
    if(!step||busy)return;
    event.preventDefault();
    const dx=step[0]*0.01,dy=step[1]*0.01;
    setCrop(current=>event.shiftKey?resize(current,'se',dx,dy,ratio,source.width,source.height):
      {...current,x:clamp(current.x+dx,0,1-current.w),y:clamp(current.y+dy,0,1-current.h)});
  }
  async function apply(){
    setBusy(true);setError('');
    try{
      const canvas=document.createElement('canvas');
      canvas.width=area.width;canvas.height=area.height;
      const context=canvas.getContext('2d');
      // JPEG has no transparency, so a clear background would turn black.
      context.fillStyle='#fff';context.fillRect(0,0,area.width,area.height);
      context.drawImage(picture.current,area.left,area.top,area.width,area.height,0,0,area.width,area.height);
      const encode=(type,quality)=>new Promise(done=>canvas.toBlob(done,type,quality));
      let type=source.type==='image/png'?'image/png':'image/jpeg';
      let blob=await encode(type,0.92);
      // A PNG of a photograph can be larger than the upload limit. Fall back to JPEG.
      if(blob&&blob.size>5*1024*1024&&type==='image/png'){type='image/jpeg';blob=await encode(type,0.9);}
      if(!blob)throw new Error('This photo could not be cropped. Choose it again.');
      if(blob.size>5*1024*1024)throw new Error('The cropped photo is still over 5 MB. Choose a smaller area.');
      const base=(source.name||'storefront').replace(/\.[a-z0-9]+$/i,'').replace(/-cropped$/,'');
      onApply(new File([blob],base+'-cropped.'+(type==='image/png'?'png':'jpg'),{type}),{width:area.width,height:area.height});
    }catch(e){setError(e.message);setBusy(false);}
  }
  const box={left:crop.x*100+'%',top:crop.y*100+'%',width:crop.w*100+'%',height:crop.h*100+'%'};
  return <dialog ref={dialog} className="crop-dialog" aria-labelledby="crop-title" onCancel={event=>{event.preventDefault();if(!busy)onCancel();}}>
    <div className="crop-head"><h2 id="crop-title">Crop photo</h2>
      <p>Drag the frame to keep the shopfront and its sign. Everything outside the frame is removed.</p></div>
    <div className="crop-shapes" role="group" aria-label="Crop shape">
      {shapes.map(([name,label])=><button type="button" key={name} className={shape===name?'':'secondary'} aria-pressed={shape===name} disabled={busy} onClick={()=>choose(name)}>{label}</button>)}
    </div>
    <div className="crop-area">
      <div className="crop-stage" ref={stage} style={{aspectRatio:source.width+' / '+source.height}}>
        <img ref={picture} src={source.url} alt="Photo being cropped" draggable="false"/>
        <div className="crop-box" style={box} tabIndex="0" role="group"
          aria-label={'Crop frame, '+area.width+' by '+area.height+' pixels. Use arrow keys to move, Shift and arrow keys to resize.'}
          onPointerDown={event=>begin(event,'move')} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onKeyDown={keys}>
          <span className="crop-thirds" aria-hidden="true"/>
          {['nw','ne','sw','se'].map(corner=><span key={corner} className={'crop-handle '+corner} data-corner={corner}
            onPointerDown={event=>begin(event,corner)} onPointerMove={move} onPointerUp={end} onPointerCancel={end}/>)}
        </div>
      </div>
    </div>
    <p className="crop-size" role="status">{area.width} × {area.height} px <small>from {source.width} × {source.height} px</small></p>
    {error&&<p className="notice error" role="alert">{error}</p>}
    <div className="dialog-actions"><button type="button" className="text-button" disabled={busy||whole} onClick={()=>choose('free')}>Reset</button>
      <button type="button" className="secondary" disabled={busy} onClick={onCancel}>Cancel</button>
      <button type="button" className="primary" disabled={busy||whole} onClick={apply}>{busy?'Cropping…':'Apply crop'}</button></div>
  </dialog>;
}
