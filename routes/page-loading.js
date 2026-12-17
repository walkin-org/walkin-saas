import { readFile } from 'node:fs/promises';
import { pages } from '../client/pages.js';

const bar = '<span class="placeholder"></span>';
const fields = names => names.map(name =>
  '<div class="loading-field"><small>'+name+'</small><div class="field-outline"></div></div>'
).join('');

function list(rows,columns) {
  const row = '<div class="placeholder-row">'+bar.repeat(columns)+'</div>';
  return '<div class="'+(columns === 5 ? 'table-placeholders' : 'record-placeholders')+'">'+row.repeat(rows)+'</div>';
}

function preview(page) {
  switch (page.icon) {
    case 'database': return '<div class="schema-loading-metrics">'+Array.from({length:4},()=>'<div class="placeholder"></div>').join('')+'</div><div class="schema-loading"><section><h2>Tables</h2>'+list(7,2)+'</section><div class="schema-loading-canvas">'+Array.from({length:8},()=>'<div class="schema-loading-node">'+fields(['table_name','id · uuid','created_at · timestamp'])+'</div>').join('')+'</div><section><h2>Columns</h2>'+list(5,2)+'</section></div>';
    case 'surveys':
    case 'map':
    case 'walks': return list(4,3);
    case 'overview':
      return '<div class="metrics">'+['API requests','Mean response','95th percentile','Server errors'].map(label =>
        '<div><small>'+label+'</small><span class="placeholder metric-placeholder"></span></div>').join('')+
        '</div><div class="overview-grid"><section class="panel"><h2>Request latency</h2><div class="chart-placeholder"></div></section><section class="panel"><h2>Runtime</h2>'+list(4,2)+'</section></div>';
    case 'logs': return '<section class="directory">'+list(5,5)+'</section>';
    case 'team': return '<section class="directory">'+list(3,2)+'</section>';
    case 'store': return '<div class="collection-toolbar"><div class="collection-tabs"><button class="active" disabled>All captures</button><button disabled>Needs photo</button><button disabled>Unmapped</button></div></div><div class="collection-meta">Loading collection…</div><div class="capture-grid">'+Array.from({length:6},()=>'<div class="capture-skeleton"><div class="skeleton-image"></div>'+bar+bar+'</div>').join('')+'</div>';
    case 'add': return '<div class="capture-form"><div class="capture-layout"><section class="photo-panel"><h2>Storefront photo</h2><div class="photo-dropzone"></div></section><section class="details-panel"><h2>Capture details</h2>'+fields(['Storefront name','Market or shopping area','Nearby landmark'])+'</section></div></div>';
    default: throw new Error('Missing loading layout for '+page.path);
  }
}

export async function registerPages(app) {
  const template = await readFile(new URL('../public/index.html',import.meta.url),'utf8');
  const brand = '<strong class="brand"><span class="brandmark" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none"><path d="M5 6v12h5v-8h4v8h5V6" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round"/></svg></span>walkin<span class="brand-suffix">studio</span></strong>';
  function register(paths,title,markup) {
    const html = template.replace('<!-- initial page -->',markup).replace('<title>Walkin Studio','<title>'+title+' · Walkin Studio');
    app.get(paths,(_req,res) => res.type('html').send(html));
  }
  const mode=['members','public'].includes(process.env.STRIP_ACCESS)?process.env.STRIP_ACCESS:'admin';
  register('/strip/:id','Road strip','<main class="survey street" data-strip="'+mode+'">Loading road…</main>');
  const status = title => '<span role="status" class="sr-only">Loading '+title+'</span>';
  register(['/','/index.html'],'Sign in','<header class="loginbar">'+brand+'</header><main class="login"><section><h1>Sign in</h1>'+status('sign in')+'<div aria-hidden="true">'+fields(['Email address','Password'])+'</div></section></main>');
  for (const [role,links] of Object.entries(pages)) {
    for (const page of links) {
      const title = page.title || (page.icon === 'overview' ? 'Backend overview' : page.label);
      const nav = links.map(link => '<a href="'+link.path+'"'+(link === page ? ' aria-current="page"' : '')+'>'+(link.title || link.label)+'</a>').join('');
      const markup = '<div class="shell"><aside class="sidebar">'+brand+'<div class="workspace-label">Workspace</div><nav aria-label="Main navigation">'+nav+'</nav></aside>'+
        '<div class="workspace"><header class="topbar"><div class="crumb"><span>Workspace</span><span class="crumb-divider">/</span><strong>'+title+'</strong></div></header>'+
        '<main class="content"><div class="pagehead"><h1>'+title+'</h1></div>'+status(title)+'<div aria-hidden="true">'+preview(page)+'</div></main></div></div>';
      register(['/admin','/collector'].includes(page.path) ? [page.path,page.path+'.html'] : page.path,title,markup);
    }
  }
}
