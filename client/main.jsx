import {RoadStrip} from './RoadStrip.jsx';
import {FieldWalk} from './FieldWalk.jsx';
import {Surveys} from './Surveys.jsx';
import {RoadMap} from './RoadMap.jsx';
import {Database} from './Database.jsx';
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { api } from './api.js';
import { Admin } from './Admin.jsx';
import { Catalog } from './Catalog.jsx';
import { pages } from './pages.js';
import { Brand, Shell } from './Shell.jsx';

// The reset code arrives in the URL fragment, which browsers never send to the server.
const resetCode = () => /^#reset=([\w-]{32})$/.exec(location.hash)?.[1] || '';
function Recovery({ code, done }) {
  const [message,setMessage] = useState('');
  const [busy,setBusy] = useState(false);
  const [finished,setFinished] = useState(false);
  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    const values = Object.fromEntries(new FormData(event.currentTarget));
    try {
      if (code) {
        await api('password-reset/confirm','POST',{token:code,password:values.password});
        history.replaceState(null,'','/');
        setMessage('Password updated. Sign in with your new password.');
      } else {
        const result = await api('password-reset','POST',{email:values.email});
        setMessage(result.status);
      }
      setFinished(true);
    } catch (e) { setMessage(e.message); }
    finally { setBusy(false); }
  }
  return <main className="login"><section><h1>{code ? 'Choose a new password' : 'Reset your password'}</h1>
    {!finished && <form onSubmit={submit}>{code
      ? <label>New password · 12 characters minimum<input name="password" type="password" autoComplete="new-password" minLength="12" maxLength="256" required autoFocus /></label>
      : <label>Email address<input name="email" type="email" autoComplete="username" required autoFocus /></label>}
      <button disabled={busy}>{busy ? 'Working…' : code ? 'Save password' : 'Email reset link'}</button></form>}
    <output role="status">{message}</output>
    <p><button type="button" className="quiet" onClick={done}>Back to sign in</button></p></section></main>;
}
function PasswordChange({ close }) {
  const [message,setMessage] = useState('');
  const [busy,setBusy] = useState(false);
  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    const form = event.currentTarget;
    try {
      await api('password','POST',Object.fromEntries(new FormData(form)));
      form.reset();
      setMessage('Password changed. Other sessions for this account were signed out.');
    } catch (e) { setMessage(e.message); }
    finally { setBusy(false); }
  }
  return <section className="single"><h2>Change password</h2><form onSubmit={submit}>
    <label>Current password<input name="currentPassword" type="password" autoComplete="current-password" maxLength="256" required autoFocus /></label>
    <label>New password · 12 characters minimum<input name="password" type="password" autoComplete="new-password" minLength="12" maxLength="256" required /></label>
    <div className="actions"><button disabled={busy}>{busy ? 'Saving…' : 'Change password'}</button><button type="button" className="quiet" onClick={close}>Close</button></div>
    <output role="status">{message}</output></form></section>;
}
function Login({ temporary, onLogin }) {
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const [code,setCode] = useState(resetCode);
  const [recovering,setRecovering] = useState(false);
  if (!temporary && (code || recovering)) return <Recovery code={code} done={() => {history.replaceState(null,'','/');setCode('');setRecovering(false);}}/>;
  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    const values = Object.fromEntries(new FormData(event.currentTarget));
    try {
      if (temporary) {
        await api('password','POST',values);
        onLogin(await api('me'));
      } else onLogin(await api('login','POST',values));
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  return <main className="login"><section><h1>{temporary ? 'Set your password' : 'Sign in'}</h1>
    <form onSubmit={submit}>{!temporary && <label>Email address<input name="email" type="email" autoComplete="username" required autoFocus /></label>}
    <label>{temporary ? 'New password · 12 characters minimum' : 'Password'}<input name="password" type="password" autoComplete={temporary ? 'new-password' : 'current-password'} minLength={temporary ? 12 : 1} maxLength="256" required /></label>
    <button disabled={busy}>{busy ? (temporary ? 'Saving…' : 'Signing in…') : (temporary ? 'Save password' : 'Sign in')}</button><output role="status">{error}</output></form>
    {!temporary && <p><button type="button" className="quiet" onClick={() => setRecovering(true)}>Forgot password?</button></p>}</section></main>;
}
function App({initialUser,destination}) {
  const [user,setUser] = useState(initialUser);
  const [issue,setIssue] = useState('');
  const [changing,setChanging] = useState(false);
  useEffect(() => {
    const expired = () => setUser(null);
    window.addEventListener('session-ended',expired);
    return () => window.removeEventListener('session-ended',expired);
  },[]);
  const links = user && pages[user.role];
  const page = links && (links.find(item => item.path === destination) || links[0]);
  useEffect(() => {
    const path = user && !user.temporary ? page.path : '/';
    if (location.pathname !== path) history.replaceState(null,'',path+(path === '/' ? location.hash : ''));
    document.title = (path === '/' ? 'Sign in' : page.title || page.label) + ' · Walkin Studio';
  },[user,page]);
  async function logout() {
    try { await api('logout','POST',{}); setUser(null); setIssue(''); }
    catch (e) {setIssue(e.message);}
  }
  if (user && !user.temporary) return <Shell user={user} links={links} page={page} logout={logout} changePassword={() => setChanging(true)}>
    {issue && <p role="alert">{issue}</p>}{changing && <PasswordChange close={() => setChanging(false)}/>}{page.path==='/collector/walks'?<FieldWalk user={user}/>:page.path==='/admin/surveys'?<Surveys/>:page.path==='/admin/road-map'?<RoadMap/>:page.path==='/admin/database'?<Database/>:page.icon==='add'?<Catalog all={user.role === 'admin'} mode="create"/>:user.role === 'admin' ? <Admin tab={page.label}/> : <Catalog mode="list"/>}</Shell>;
  return <><header className="loginbar"><Brand/>{user && <button onClick={logout}>Sign out</button>}</header>
    <Login key={user?.email || 'login'} temporary={user?.temporary} onLogin={u => {setIssue('');setUser(u);}}/></>;
}
async function start() {
  const root = createRoot(document.getElementById('root'));
  const destination = location.pathname.replace(/\/$|\.html$/g,'');
  const strip=destination.match(/^\/strip\/([a-f0-9-]{36})$/i);
  if(strip)return root.render(<RoadStrip id={strip[1]} mode={document.querySelector('[data-strip]')?.dataset.strip}/>);
  let user = null;
  try {
    user = await api('me');
  } catch (error) {
    if (error.status !== 401) {
      root.render(<main className="login"><section><h1>Unable to open page</h1><p role="alert">{error.message}</p>
        <button onClick={() => location.reload()}>Retry</button></section></main>);
      return;
    }
  }
  root.render(<App initialUser={user} destination={destination}/>);
}
start();
