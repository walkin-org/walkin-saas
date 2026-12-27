import { Icon } from './Icon.jsx';

// The order of work on a page, with the step that needs attention now marked.
// A step may have onClick or href; without either it only explains what happens.
export function Guide({label,steps,current}) {
  return <section className="guide" aria-label={label}><ol>{steps.map(({title,hint,href,onClick},index)=>{
    const active=index===current;
    const body=<><span className="guide-number" aria-hidden="true">{index+1}</span><span className="guide-text"><strong>{title}</strong><small>{hint}</small></span></>;
    return <li key={title} className={active?'active':undefined} aria-current={active?'step':undefined}>
      {href?<a href={href}>{body}</a>:onClick?<button type="button" onClick={onClick}>{body}</button>:<div>{body}</div>}
      {index<steps.length-1&&<Icon name="chevron"/>}</li>;
  })}</ol></section>;
}
