import {StripPhotos} from './StripPhotos.jsx';
import {useEffect, useState} from 'react';
import {api} from './api.js';

async function request(path, token, body) {
  const response=await fetch('/api/'+path,{
    method:body?'POST':'GET',cache:'no-store',
    headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{})},
    body:body?JSON.stringify(body):undefined
  });
  if(!response.ok){
    const {error}=await response.json().catch(()=>({}));
    throw Object.assign(Error(error?.message||error||'Unable to load this road.'),{status:response.status});
  }
  if(response.status!==204)return (await response.json()).data;
}

export function RoadStrip({id,mode}){
  const [view,set]=useState(null),[message,tell]=useState(''),[token,signIn]=useState('');
  const [busy,wait]=useState(false),[report,select]=useState(null);
  const [login,show]=useState(false);
  async function perform(fn){
    wait(true);tell('');
    try{await fn();}
    catch(error){
      if(error.status===401){signIn('');set(null);show(true);}
      tell(error.message);
    }finally{wait(false);}
  }
  async function load(page=0,auth=token){
    const query='?limit=6&page='+page+(page?'&version='+view.version:'');
    select(null);
    try{
      const data=await request('v1/roads/'+id+'/strip'+query,auth);
      set(previous=>({...data,page,request:(previous?.request||0)+1}));show(false);
    }catch(error){set(null);throw error;}
  }
  useEffect(()=>{
    perform(()=>load());
    const reconnect=()=>location.reload();
    window.addEventListener('online',reconnect);
    return ()=>window.removeEventListener('online',reconnect);
  },[id]);
  return <main className="survey street">
    <header className="survey-actions">
      <strong className="brand">walkin</strong>
      <button className="quiet" disabled={busy} onClick={()=>perform(()=>load())}>Refresh</button>
      {token?<button className="quiet" disabled={busy} onClick={()=>perform(async()=>{
        await request('mobile/logout',token,{});location.reload();
      })}>Sign out</button>:mode!=='admin'&&view&&<button className="quiet" onClick={()=>show(true)}>Sign in to report</button>}
    </header>
    <p role="status">{busy?'Loading…':message}</p>
    {login&&(mode==='admin'?<a href="/">Sign in to Walkin Studio</a>:<article>
      <h2>Member sign in</h2>
      <form onSubmit={e=>{
        e.preventDefault();const body=Object.fromEntries(new FormData(e.currentTarget));
        perform(async()=>{
          const {accessToken}=await api('mobile/login','POST',body);
          signIn(accessToken);await load(0,accessToken);
        });
      }}>
        <label>Email<input name="email" type="email" autoComplete="username" required/></label>
        <label>Password<input name="password" type="password" autoComplete="current-password" required/></label>
        <button disabled={busy}>Sign in</button>
      </form>
    </article>)}
    {report&&<dialog open aria-label="Report photo">
      <h2>Report {report.name}</h2>
      <form onSubmit={e=>{
        e.preventDefault();const body=Object.fromEntries(new FormData(e.currentTarget));
        perform(async()=>{
          if(!body.note)delete body.note;
          await request('v1/reports',token,{...body,captureId:report.captureId});
          await load();tell('Report received.');
        });
      }}>
        <label>Reason<select name="kind">
          <option value="privacy">Private information visible</option><option value="closed">Shop closed</option>
          <option value="wrong_photo">Wrong photo</option><option value="wrong_position">Incorrect position</option>
          <option value="wrong_name">Wrong name</option><option value="other">Other</option>
        </select></label>
        <label>Additional details<textarea name="note" maxLength={500}/></label>
        <button disabled={busy}>Send report</button> <button type="button" className="quiet" onClick={()=>select(null)}>Cancel</button>
      </form>
    </dialog>}
    {view&&<>
      <h1>{view.road.name}</h1>
      <p>{view.road.startLabel} → {view.road.endLabel} · {Math.round(view.road.lengthM)} m</p>
      {!view.left.length&&!view.right.length&&<p>No shops visible on this road.</p>}
      <StripPhotos key={view.request} view={view} token={token} onReport={select}/>
      <nav className="survey-actions" aria-label="Road pages">
        {view.page>0&&<button disabled={busy} onClick={()=>perform(()=>load(view.page-1))}>Previous</button>}
        {view.nextPage!==null&&<button disabled={busy} onClick={()=>perform(()=>load(view.nextPage))}>Next</button>}
      </nav>
    </>}
  </main>;
}
