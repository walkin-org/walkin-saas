import {useEffect,useMemo,useState} from 'react';
import {api} from './api.js';

// Administrator view of the database structure: every table with its row count, size,
// columns and keys, and how tables link to each other. It shows structure only, never
// the contents of a row.
const size=bytes=>bytes<1024?bytes+' B':bytes<1048576?(bytes/1024).toFixed(0)+' KB':bytes<1073741824?(bytes/1048576).toFixed(1)+' MB':(bytes/1073741824).toFixed(2)+' GB';
const rows=table=>table.rows===null?'No access':table.rows.toLocaleString()+(table.capped?'+':'');

function Linked({title,links,open}){
  return <div className="dbmap-links"><h3>{title} <small>{links.length}</small></h3>
    {links.length?<ul>{links.map(link=><li key={link.table+link.columns.join()}>
      <button className="text-button" onClick={()=>open(link.table)}>{link.table}</button><small>via {link.columns.join(', ')}</small></li>)}</ul>:
      <p className="muted">None</p>}
  </div>;
}

function Detail({table,open}){
  return <section className="panel dbmap-detail" aria-label={'Table '+table.id}>
    <div className="heading"><h2>{table.id}</h2><span className="muted">{rows(table)} rows · {size(table.bytes)}</span></div>
    {table.note&&<p className="muted">{table.note}</p>}
    <div className="dbmap-neighbours">
      <Linked title="Referenced by" links={table.referencedBy} open={open}/>
      <div className="dbmap-columns"><h3>Columns <small>{table.columns.length}</small></h3>
        <table><thead><tr><th>Name</th><th>Type</th><th>Key</th></tr></thead>
          <tbody>{table.columns.map(column=><tr key={column.name}>
            <td><code>{column.name}</code>{column.nullable?'':<span className="dbmap-required" title="Required">*</span>}</td>
            <td>{column.type}</td>
            <td>{column.primary&&<span className="dbmap-key">Primary</span>}
              {column.references&&<button className="text-button" onClick={()=>open(column.references)}>→ {column.references}</button>}</td>
          </tr>)}</tbody></table>
        <p className="field-hint">* required. Arrows link to the table a column points at.</p>
      </div>
      <Linked title="References" links={table.references} open={open}/>
    </div>
  </section>;
}

export function Database(){
  const [data,setData]=useState(null),[error,setError]=useState(''),[loading,setLoading]=useState(true);
  const [selected,select]=useState(()=>new URLSearchParams(location.search).get('table')||'');
  const [query,setQuery]=useState(''),[schema,setSchema]=useState('all'),[hideEmpty,setHideEmpty]=useState(false);
  function load(){
    setLoading(true);setError('');
    api('admin/database').then(setData).catch(e=>setError(e.message)).finally(()=>setLoading(false));
  }
  useEffect(load,[]);
  function open(id){
    select(id);
    history.replaceState(null,'',id?'?table='+encodeURIComponent(id):location.pathname);
    if(id)requestAnimationFrame(()=>document.querySelector('.dbmap-detail')?.scrollIntoView({block:'nearest',behavior:'smooth'}));
  }
  const schemas=useMemo(()=>data?[...new Set(data.tables.map(table=>table.schema))]:[],[data]);
  const largest=useMemo(()=>data?Math.max(1,...data.tables.map(table=>table.rows||0)):1,[data]);
  const visible=data?data.tables.filter(table=>(schema==='all'||table.schema===schema)&&(!hideEmpty||table.rows>0)&&
    (table.id+' '+table.columns.map(column=>column.name).join(' ')).toLowerCase().includes(query.trim().toLowerCase())):[];
  const current=data?.tables.find(table=>table.id===selected);
  return <section className="dbmap">
    <div className="pagehead"><div><h1>Database</h1>
      <p className="muted">{data?'Structure and row counts as of '+new Date(data.generatedAt).toLocaleTimeString()+'. Row contents are never shown.':'Reading the database structure…'}</p></div>
      <button className="secondary" disabled={loading} onClick={load}>{loading?'Refreshing…':'Refresh'}</button></div>
    {error&&<p className="notice error" role="alert">{error}</p>}
    {data&&<>
      <div className="metrics">{[['Tables',data.totals.tables.toLocaleString()],['Rows',data.totals.rows.toLocaleString()],
        ['Relationships',data.totals.relationships.toLocaleString()],['Size on disk',size(data.totals.bytes)]].map(([name,value])=>
        <div key={name}><small>{name}</small><strong>{value}</strong></div>)}</div>
      <div className="dbmap-toolbar">
        <label>Search<input type="search" value={query} placeholder="Table or column name" onChange={event=>setQuery(event.target.value)}/></label>
        <label>Schema<select value={schema} onChange={event=>setSchema(event.target.value)}><option value="all">All schemas</option>
          {schemas.map(name=><option key={name} value={name}>{name}</option>)}</select></label>
        <label className="dbmap-check"><input type="checkbox" checked={hideEmpty} onChange={event=>setHideEmpty(event.target.checked)}/> Hide empty tables</label>
      </div>
      {current&&<Detail table={current} open={open}/>}
      <p role="status" className="muted">{visible.length} of {data.tables.length} tables{current?'':'. Choose a table to see its columns and links.'}</p>
      <ul className="dbmap-grid">{visible.map(table=><li key={table.id}>
        <button className={'dbmap-card'+(table.id===selected?' active':'')} aria-pressed={table.id===selected} onClick={()=>open(table.id===selected?'':table.id)}>
          <span className="dbmap-schema">{table.schema}</span>
          <strong>{table.name}</strong>
          <span className="dbmap-count">{rows(table)} <small>rows</small></span>
          <span className="dbmap-bar" aria-hidden="true"><i style={{width:Math.max(table.rows?3:0,Math.round((table.rows||0)/largest*100))+'%'}}/></span>
          <small>{table.columns.length} columns · {table.references.length} out · {table.referencedBy.length} in · {size(table.bytes)}</small>
        </button></li>)}</ul>
      {!visible.length&&<p className="muted">No tables match.</p>}
    </>}
  </section>;
}
