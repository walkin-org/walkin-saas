import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icon.jsx';
import { grouped } from './pages.js';

const icons = {database:'database',map:'map',walks:'pin',surveys:'pin',overview:'chart',logs:'logs',team:'team',store:'image',add:'plus'};
const labels = {database:'Database',map:'Road map',walks:'Field walks',surveys:'Road surveys',store:'Image collection',add:'Add a shop',overview:'Overview',logs:'Request log',team:'Collectors'};
export function Brand() {
  return <strong className="brand"><span className="brandmark" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none"><path d="M5 6v12h5v-8h4v8h5V6" stroke="currentColor" strokeWidth="2.4" strokeLinejoin="round"/></svg></span>walkin<span className="brand-suffix">studio</span></strong>;
}
export function Shell({user,links,page,logout,changePassword,children}) {
  const [open,setOpen] = useState(false);
  // The desktop sidebar can fold down to an icon rail. The choice is remembered on this device.
  const [collapsed,setCollapsed] = useState(()=>{try{return localStorage.getItem('walkin.sidebar')==='collapsed';}catch{return false;}});
  const toggle=()=>setCollapsed(value=>{try{localStorage.setItem('walkin.sidebar',value?'open':'collapsed');}catch{}return !value;});
  const sidebar=useRef(null),menuButton=useRef(null);
  const close=()=>{setOpen(false);menuButton.current?.focus();};
  const role = user.role === 'admin' ? 'Administrator' : 'Data collector';
  useEffect(() => {
    const escape = event => {if(event.key==='Escape' && open)close();};
    window.addEventListener('keydown',escape);
    if(open)sidebar.current?.querySelector('a')?.focus();
    return () => window.removeEventListener('keydown',escape);
  },[open]);
  useEffect(()=>{
    const screen=window.matchMedia('(min-width: 741px)');
    const reset=()=>{if(screen.matches)setOpen(false);};
    screen.addEventListener('change',reset);return()=>screen.removeEventListener('change',reset);
  },[]);
  return <div className={collapsed?'shell collapsed':'shell'}>
    <a className="skip-link" href="#main-content">Skip to content</a>
    {open && <button className="nav-scrim" tabIndex="-1" aria-label="Close navigation" onClick={close}/>}
    <aside ref={sidebar} className={open ? 'sidebar open' : 'sidebar'} id="sidebar" onKeyDown={event=>{
      if(!open || event.key!=='Tab')return;
      const items=sidebar.current.querySelectorAll('a,button:not(.collapse-toggle)');
      if(event.shiftKey && document.activeElement===items[0] || !event.shiftKey && document.activeElement===items[items.length-1]){event.preventDefault();menuButton.current?.focus();}
    }}>
      <div className="sidebar-top"><Brand/><button type="button" className="icon-button collapse-toggle" aria-expanded={!collapsed} aria-controls="sidebar" aria-label={collapsed?'Expand sidebar':'Collapse sidebar'} title={collapsed?'Expand sidebar':'Collapse sidebar'} onClick={toggle}><Icon name="panel"/></button></div>
      <nav aria-label="Main navigation">{grouped(links).map(group => <div className="nav-group" role="group" aria-label={group.name} key={group.name}><div className="workspace-label" aria-hidden="true">{group.name}</div>{group.links.map(link => <a key={link.path} href={link.path} aria-current={page.path === link.path ? 'page' : undefined} title={collapsed?labels[link.icon]:undefined}>
        <Icon name={icons[link.icon]}/><span>{labels[link.icon]}</span></a>)}</div>)}</nav>
      <div className="sidebar-note"><Icon name="image"/><span>A clearer view of<br/>every storefront.</span></div>
      <footer className="account"><span className="avatar" aria-hidden="true">{user.email.slice(0,1).toUpperCase()}</span><div><strong>{role}</strong><small title={user.email}>{user.email}</small>{changePassword && <button className="quiet password-link" onClick={() => {changePassword();if(open)close();}}>Change password</button>}</div><button className="icon-button signout" aria-label="Sign out" title="Sign out" onClick={logout}><Icon name="logout"/></button></footer>
    </aside>
    <div className="workspace"><header className="topbar"><button ref={menuButton} className="icon-button menu" aria-label={open?'Close navigation':'Open navigation'} aria-expanded={open} aria-controls="sidebar" onClick={() => open?close():setOpen(true)} onKeyDown={event=>{if(open && event.key==='Tab'){event.preventDefault();const items=sidebar.current.querySelectorAll('a,button:not(.collapse-toggle)');items[event.shiftKey?items.length-1:0]?.focus();}}}><Icon name={open?'close':'menu'}/></button>
      <div className="crumb"><span>{page.group}</span><span className="crumb-divider">/</span><strong>{labels[page.icon]}</strong></div></header>
      <main id="main-content" tabIndex="-1" className="content" inert={open || undefined}>{children}</main></div>
  </div>;
}
