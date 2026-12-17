import {useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {api} from './api.js';

const size=bytes=>bytes<1024?bytes+' B':bytes<1048576?(bytes/1024).toFixed(0)+' KB':bytes<1073741824?(bytes/1048576).toFixed(1)+' MB':(bytes/1073741824).toFixed(2)+' GB';
const rows=table=>table.rows===null?'No access':table.rows.toLocaleString()+(table.capped?'+':'');

function Inspector({table,open}){
  if(!table)return <aside className="schema-inspector"><div className="schema-inspector-empty"><span aria-hidden="true">⌖</span><h2>Select a table</h2><p>Inspect columns, keys and relationships.</p></div></aside>;
  return <aside className="schema-inspector" aria-label={'Details for '+table.id}>
    <div className="schema-inspector-head"><div><span className="dbmap-schema">{table.schema}</span><h2>{table.name}</h2></div><button className="quiet" onClick={()=>open('')} aria-label="Close table details">×</button></div>
    <p className="schema-note">{table.note||'Table in the '+table.schema+' schema.'}</p>
    <div className="schema-stats"><span>{rows(table)} rows</span><span>{size(table.bytes)}</span></div>
    <div className="schema-inspector-section"><h3>Columns <small>{table.columns.length}</small></h3><div className="schema-column-list">
      {table.columns.map(column=><div className="schema-column" key={column.name}>
        <span className="schema-column-icon" aria-hidden="true">{column.primary?'◆':column.references?'↗':'·'}</span>
        <code>{column.name}{!column.nullable&&<b title="Required">!</b>}</code><small>{column.type}</small>
        {column.references&&<button className="text-button" onClick={()=>open(column.references)}>{column.references.split('.').at(-1)}</button>}
      </div>)}
    </div></div>
    <div className="schema-inspector-section"><h3>Relationships <small>{table.references.length+table.referencedBy.length}</small></h3>
      {[...table.references.map(link=>({...link,direction:'references'})),...table.referencedBy.map(link=>({...link,direction:'referenced by'}))].map(link=><button className="schema-relation" key={link.direction+link.table+link.columns.join()} onClick={()=>open(link.table)}>
        <span>{link.direction==='references'?'↗':'↙'}</span><span><b>{link.table}</b><small>{link.columns.join(', ')}</small></span><span>›</span>
      </button>)}
      {!table.references.length&&!table.referencedBy.length&&<p className="muted">No foreign-key relationships.</p>}
    </div>
  </aside>;
}

function SchemaCanvas({tables,selected,select,schema}){
  const canvas=useRef(null),nodes=useRef(new Map()),[edges,setEdges]=useState([]),[extent,setExtent]=useState({width:0,height:0});
  const groups=useMemo(()=>{
    const result=new Map();
    for(const table of tables){if(!result.has(table.schema))result.set(table.schema,[]);result.get(table.schema).push(table);}
    for(const list of result.values())list.sort((a,b)=>a.name.localeCompare(b.name));
    return [...result].sort(([a],[b])=>a.localeCompare(b));
  },[tables]);
  useLayoutEffect(()=>{
    const root=canvas.current;if(!root)return;
    let frame;
    const measure=()=>{
      frame=undefined;
      const bounds=root.getBoundingClientRect();
      setExtent({width:Math.max(root.scrollWidth,bounds.width),height:Math.max(root.scrollHeight,bounds.height)});
      const next=[];
      const visible=new Set(tables.map(table=>table.id));
      for(const table of tables){
        const source=nodes.current.get(table.id);if(!source)continue;
        for(const link of table.references){
          if(!visible.has(link.table))continue;
          const target=nodes.current.get(link.table);if(!target)continue;
          for(const columnName of link.columns){
            const from=source.querySelector('[data-column="'+CSS.escape(columnName)+'"]')||source.querySelector('.schema-node-head');
            const targetColumn=link.targetColumns?.[link.columns.indexOf(columnName)]||tables.find(row=>row.id===link.table)?.columns.find(column=>column.primary)?.name;
            const to=targetColumn&&target.querySelector('[data-column="'+CSS.escape(targetColumn)+'"]')||target.querySelector('.schema-node-head');
            const a=from.getBoundingClientRect(),b=to.getBoundingClientRect();
            const canvasBounds=root.querySelector('.schema-canvas').getBoundingClientRect();
            const forward=a.right<b.left;
            const ax=forward?a.right-canvasBounds.left:a.left-canvasBounds.left;
            const ay=a.top+a.height/2-canvasBounds.top;
            const bx=forward?b.left-canvasBounds.left:b.right-canvasBounds.left;
            const by=b.top+b.height/2-canvasBounds.top;
            const bend=Math.max(34,Math.abs(bx-ax)*.42);
            next.push({id:table.id+columnName+link.table,from:table.id,to:link.table,column:columnName,targetColumn,path:`M ${ax} ${ay} C ${ax+(bx>ax?bend:-bend)} ${ay}, ${bx-(bx>ax?bend:-bend)} ${by}, ${bx} ${by}`});
          }
        }
      }
      setEdges(next);
    };
    const schedule=()=>{if(frame===undefined)frame=requestAnimationFrame(measure);};
    schedule();
    const observer=new ResizeObserver(schedule);observer.observe(root);
    nodes.current.forEach(node=>node&&observer.observe(node));
    window.addEventListener('resize',schedule);
    return()=>{cancelAnimationFrame(frame);observer.disconnect();window.removeEventListener('resize',schedule);};
  },[tables,groups]);
  return <div className="schema-canvas-scroll" ref={canvas}>
    <div className="schema-canvas" aria-label="Database entity relationship diagram">
      <svg className="schema-edges" width={extent.width} height={extent.height} aria-hidden="true">
        {edges.map(edge=><path key={edge.id} d={edge.path} className={'schema-edge'+(selected&&(edge.from===selected||edge.to===selected)?' active':'')}><title>{edge.from}.{edge.column} references {edge.to}.{edge.targetColumn||'primary key'}</title></path>)}
      </svg>
      {groups.map(([name,list])=><section className="schema-group" key={name}>
        <header className="schema-group-title"><span className="schema-dot"/><b>{name}</b><small>{list.length} tables</small></header>
        <div className="schema-node-grid">{list.map(table=><button key={table.id} ref={node=>node?nodes.current.set(table.id,node):nodes.current.delete(table.id)}
          className={'schema-node'+(selected===table.id?' selected':'')+(selected&&(table.references.some(link=>link.table===selected)||table.referencedBy.some(link=>link.table===selected))?' connected':'')}
          aria-pressed={selected===table.id} onClick={()=>select(table.id)}>
          <span className="schema-node-head"><span className="schema-table-icon" aria-hidden="true">▦</span><strong>{table.name}</strong><small>{rows(table)}</small></span>
          <span className="schema-node-columns">{table.columns.map(column=><span className="schema-node-column" data-column={column.name} data-primary={column.primary||undefined} data-foreign={column.references||undefined} key={column.name}>
            <span className="schema-column-icon" aria-hidden="true">{column.primary?'◆':column.references?'↗':'·'}</span><code>{column.name}</code><small>{column.type}</small>
          </span>)}</span>
          <span className="schema-node-foot">{size(table.bytes)} <span>{table.references.length} relationships</span></span>
        </button>)}</div>
      </section>)}
      {!groups.length&&<p className="muted schema-empty">No tables match these filters.</p>}
    </div>
  </div>;
}

// The page opens as a plain list of tables. The relationship diagram is one click away.
function TableList({tables,selected,open}){
  const groups=useMemo(()=>{
    const result=new Map();
    for(const table of tables){if(!result.has(table.schema))result.set(table.schema,[]);result.get(table.schema).push(table);}
    for(const list of result.values())list.sort((a,b)=>a.name.localeCompare(b.name));
    return [...result].sort(([a],[b])=>a.localeCompare(b));
  },[tables]);
  if(!groups.length)return <p className="muted db-none">No tables match.</p>;
  return <table className="db-list"><thead><tr><th scope="col">Table</th><th scope="col">Columns</th><th scope="col">Links</th><th scope="col">Rows</th><th scope="col">Size</th></tr></thead>
    {groups.map(([name,list])=><tbody key={name}><tr className="db-schema"><th scope="rowgroup" colSpan="5">{name} <small>{list.length}</small></th></tr>
      {list.map(table=><tr key={table.id} className={selected===table.id?'active':''} aria-selected={selected===table.id} onClick={()=>open(table.id)}>
        <th scope="row"><button className="db-name" aria-label={table.id} onClick={event=>{event.stopPropagation();open(table.id);}}>{table.name}</button></th>
        <td>{table.columns.length}</td><td>{table.references.length+table.referencedBy.length||'–'}</td><td>{rows(table)}</td><td>{size(table.bytes)}</td>
      </tr>)}</tbody>)}
  </table>;
}

export function Database(){
  const [data,setData]=useState(null),[error,setError]=useState(''),[loading,setLoading]=useState(true);
  const [selected,select]=useState(()=>new URLSearchParams(location.search).get('table')||'');
  const [query,setQuery]=useState(''),[schema,setSchema]=useState('all'),[hideEmpty,setHideEmpty]=useState(false);
  const [view,setView]=useState('list');
  function load(){setLoading(true);setError('');api('admin/database').then(result=>{setData(result);if(selected&&!result.tables.some(table=>table.id===selected))select('');}).catch(e=>setError(e.message)).finally(()=>setLoading(false));}
  useEffect(()=>{load();},[]);
  function open(id){select(id);history.replaceState(null,'',id?'?table='+encodeURIComponent(id):location.pathname);}
  const schemas=useMemo(()=>data?[...new Set(data.tables.map(table=>table.schema))]:[],[data]);
  const visible=useMemo(()=>data?data.tables.filter(table=>(schema==='all'||table.schema===schema)&&(!hideEmpty||table.rows>0)&&
    (table.id+' '+table.columns.map(column=>column.name).join(' ')).toLowerCase().includes(query.trim().toLowerCase())):[],[data,schema,hideEmpty,query]);
  const current=data?.tables.find(table=>table.id===selected);
  const totals=data?.totals;
  return <section className="dbmap db-min">
    <div className="db-head"><div><h1>Database</h1>
      <p className="muted">{data?totals.tables.toLocaleString()+' tables · '+totals.rows.toLocaleString()+' rows · '+totals.relationships.toLocaleString()+' relationships · '+size(totals.bytes):'Reading database structure…'}</p></div>
      <button className="text-button" disabled={loading} onClick={load}>{loading?'Refreshing…':'Refresh'}</button></div>
    {error&&<p className="notice error" role="alert">{error}</p>}
    {data&&<>
      <div className="db-bar">
        <input type="search" aria-label="Search tables or columns" value={query} placeholder="Search tables or columns" onChange={event=>setQuery(event.target.value)}/>
        <select aria-label="Schema" value={schema} onChange={event=>setSchema(event.target.value)}><option value="all">All schemas</option>{schemas.map(name=><option key={name}>{name}</option>)}</select>
        <label><input type="checkbox" checked={hideEmpty} onChange={event=>setHideEmpty(event.target.checked)}/> Hide empty</label>
        <div className="db-views" role="group" aria-label="View">{[['list','List'],['diagram','Diagram']].map(([name,label])=><button key={name} type="button" aria-pressed={view===name} onClick={()=>setView(name)}>{label}</button>)}</div>
      </div>
      <div className={'db-body'+(current?'':' solo')}>
        {view==='list'?<TableList tables={visible} selected={selected} open={open}/>:<SchemaCanvas tables={visible} selected={selected} select={open} schema={schema}/>}
        {current&&<Inspector table={current} open={open}/>}
      </div>
      <p className="muted db-foot">Structure only. Row contents are never shown. Read {new Date(data.generatedAt).toLocaleTimeString()}.</p>
    </>}
  </section>;
}
