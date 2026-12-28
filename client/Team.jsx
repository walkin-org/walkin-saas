import { useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { Icon } from './Icon.jsx';

const when = value => new Date(value).toLocaleString([], {day:'numeric',month:'short',hour:'numeric',minute:'2-digit'});
const day = value => new Date(value).toLocaleDateString([], {day:'numeric',month:'short',year:'numeric'});
const path = email => 'admin/collectors/'+encodeURIComponent(email);

// One status per person, in the words the page uses everywhere.
function describe(person) {
  const shops = person.shops ? person.shops+(person.shops === 1 ? ' shop added.' : ' shops added.') : 'No shops added yet.';
  if (person.disabled) return {group:'off',label:'Access off',detail:person.temporary ? 'Never signed in.' : shops};
  if (!person.temporary) return {group:'active',label:'Active',detail:shops};
  if (person.delivery === 'failed') return {group:'invited',label:'Email failed',attention:true,detail:'The invitation was not delivered. Check the address, then send it again.'};
  if (Date.parse(person.expires) <= Date.now()) return {group:'invited',label:'Expired',attention:true,detail:'Ended '+when(person.expires)+'. Send it again to give them a new password.'};
  if (person.delivery === 'sending') return {group:'invited',label:'Sending',detail:'If this does not change in a minute, send it again.'};
  return {group:'invited',label:'Invited',detail:'Waiting for first sign-in. Ends '+when(person.expires)+'.'};
}

function Modal({title,busy,onClose,children}) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  },[]);
  return <dialog ref={ref} className="confirm-dialog" aria-labelledby="team-dialog" onCancel={e => {e.preventDefault(); if (!busy) onClose();}}><h2 id="team-dialog">{title}</h2>{children}</dialog>;
}

function PersonForm({person,busy,error,onSubmit,onClose}) {
  const [email,setEmail] = useState(person?.email || '');
  const pending = !person || (person.temporary && !person.disabled);
  const moved = person && email.trim().toLowerCase() !== person.email;
  return <Modal title={person ? 'Edit collector' : 'Invite a collector'} busy={busy} onClose={onClose}>
    <form className="team-form" onSubmit={e => {e.preventDefault(); onSubmit({email:email.trim().toLowerCase(),displayName:new FormData(e.currentTarget).get('name').trim()});}}>
      <label>Name (optional)<input name="name" maxLength="120" autoFocus defaultValue={person?.display_name || ''} autoComplete="off"/></label>
      <label>Email address<input name="email" type="email" required maxLength="254" value={email} disabled={!pending} onChange={e => setEmail(e.target.value)} autoComplete="off"/></label>
      <p>{!pending ? 'The email is their login, so it cannot be changed after they join.' : !person ? 'They get an email with a temporary password. It works for 24 hours.' : moved ? 'A new invitation goes to this address. The old one stops working.' : 'Change the address to send the invitation somewhere else.'}</p>
      {error && <p className="notice error" role="alert">{error}</p>}
      <div className="dialog-actions"><button type="button" className="secondary" disabled={busy} onClick={onClose}>Cancel</button><button className="primary" disabled={busy}>{busy ? 'Working…' : !person ? 'Send invitation' : moved ? 'Save and send' : 'Save'}</button></div>
    </form></Modal>;
}

function RemoveDialog({person,busy,error,onRemove,onTurnOff,onClose}) {
  const name = person.display_name || person.email;
  const keep = person.shops > 0;
  return <Modal title={keep ? name+' cannot be removed' : person.temporary ? 'Remove this invitation?' : 'Remove '+name+'?'} busy={busy} onClose={onClose}>
    <p>{keep ? 'They added '+person.shops+(person.shops === 1 ? ' shop' : ' shops')+', and those records need to keep their collector. '+(person.disabled ? 'Their access is already off, so they cannot sign in.' : 'Turn off their access instead. They are signed out at once and the shops stay.') : person.temporary ? 'The password sent to '+person.email+' stops working. You can invite them again later.' : 'They are signed out and lose access. You can invite them again later.'}</p>
    {error && <p className="notice error" role="alert">{error}</p>}
    <div className="dialog-actions"><button autoFocus type="button" className="secondary" disabled={busy} onClick={onClose}>{(keep || error) && person.disabled ? 'Close' : 'Cancel'}</button>
      {!keep && !error ? <button type="button" className="danger-button" disabled={busy} onClick={onRemove}>{busy ? 'Removing…' : 'Remove'}</button>
        : !person.disabled && <button type="button" className="danger-button" disabled={busy} onClick={onTurnOff}>Turn off access</button>}</div></Modal>;
}

export function Team({users,refresh}) {
  const [filter,setFilter] = useState('all');
  const [query,setQuery] = useState('');
  const [dialog,setDialog] = useState(null);
  const [notice,setNotice] = useState(null);
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const people = users.map(person => ({person,status:describe(person)}));
  const counts = {all:people.length,invited:0,active:0,off:0};
  for (const {status} of people) counts[status.group]++;
  const search = query.trim().toLowerCase();
  const visible = people.filter(({person,status}) => (filter === 'all' || status.group === filter) && (!search || (person.email+' '+(person.display_name || '')).toLowerCase().includes(search)));
  const open = (kind,person) => {setError(''); setNotice(null); setDialog({kind,person});};
  const close = () => {setDialog(null); setError('');};
  // Problems show inside the open dialog, or above the list when the button was in a row.
  async function run(work,done) {
    setBusy(true); setError(''); setNotice(null);
    try {await work(); setDialog(null); setNotice({text:done});}
    catch (e) {if (dialog) setError(e.message); else setNotice({text:e.message,error:true});}
    finally {setBusy(false); refresh();}
  }
  function save(values) {
    const person = dialog.person;
    if (!person) return run(() => api('admin/collectors','POST',{email:values.email,...(values.displayName && {displayName:values.displayName})}),'Invitation sent to '+values.email+'.');
    const moved = values.email !== person.email;
    return run(() => api(path(person.email),'PATCH',{displayName:values.displayName,...(moved && {email:values.email})}),moved ? 'Invitation sent to '+values.email+'.' : 'Changes saved.');
  }
  const access = (person,disabled) => run(() => api(path(person.email),'PATCH',{disabled}),(person.display_name || person.email)+(disabled ? ' can no longer sign in.' : ' can sign in again.'));
  return <><div className="pagehead"><div><h1>Collectors</h1><p>Invite people to photograph shops, and manage who has access.</p></div><button className="primary" onClick={() => open('invite')}><Icon name="plus"/>Invite collector</button></div>
    {notice && <div className={'notice '+(notice.error ? 'error' : 'success')} role={notice.error ? 'alert' : 'status'}><span>{notice.text}</span><button className="icon-button" aria-label="Dismiss message" onClick={() => setNotice(null)}><Icon name="close"/></button></div>}
    {people.length > 0 && <div className="collection-toolbar team-toolbar"><div className="collection-tabs" role="group" aria-label="Filter collectors">{[['all','All'],['invited','Invitations'],['active','Active'],['off','Access off']].map(([value,label]) => <button key={value} className={filter === value ? 'active' : ''} aria-pressed={filter === value} onClick={() => setFilter(value)}>{label}<span>{counts[value]}</span></button>)}</div>
      <label className="search-field"><span className="sr-only">Search collectors</span><Icon name="search"/><input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search name or email"/></label></div>}
    {visible.length ? <ul className="team-list">{visible.map(({person,status}) => <li key={person.id}>
      <div className="team-person"><strong>{person.display_name || person.email}</strong>{person.display_name && <span>{person.email}</span>}</div>
      <div className="team-status"><span className={'team-badge '+(status.attention ? 'attention' : status.group)}>{status.label}</span><small>{status.detail}{person.created_at ? ' Invited '+day(person.created_at)+'.' : ''}</small></div>
      <div className="team-actions" role="group" aria-label={'Actions for '+person.email}>
        {status.group === 'invited' && <button className="secondary" disabled={busy} onClick={() => run(() => api(path(person.email)+'/invitation','POST',{}),'New invitation sent to '+person.email+'.')}>Send again</button>}
        {status.group === 'active' && <button className="secondary" disabled={busy} onClick={() => access(person,true)}>Turn off access</button>}
        {status.group === 'off' && <button className="secondary" disabled={busy} onClick={() => access(person,false)}>Turn on access</button>}
        <button className="text-button" disabled={busy} onClick={() => open('edit',person)}>Edit</button>
        <button className="text-button remove" disabled={busy} onClick={() => open('remove',person)}>Remove</button>
      </div></li>)}</ul>
      : <div className="collection-empty"><span className="empty-symbol"><Icon name={people.length ? 'search' : 'team'}/></span><h2>{people.length ? 'No one to show' : 'No collectors yet'}</h2><p>{people.length ? 'Try another search or choose a different filter.' : 'Invite someone by email. They sign in with a temporary password and choose their own.'}</p>{!people.length && <button className="primary" onClick={() => open('invite')}><Icon name="plus"/>Invite the first collector</button>}</div>}
    {dialog && (dialog.kind === 'remove' ? <RemoveDialog person={dialog.person} busy={busy} error={error} onClose={close} onTurnOff={() => access(dialog.person,true)} onRemove={() => run(() => api(path(dialog.person.email),'DELETE'),(dialog.person.display_name || dialog.person.email)+' was removed.')}/>
      : <PersonForm person={dialog.person} busy={busy} error={error} onSubmit={save} onClose={close}/>)}</>;
}
