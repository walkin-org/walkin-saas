// Leave room for the app bundle, CSS, previews, headers and metadata within the 600 KB first-view target.
const initialImageBudget=220000;
const sizes=['thumb','small','tile'];

export function planImages(cards,{height,density=1,direction=0,connection={}}){
  const slow=connection.saveData||['slow-2g','2g'].includes(connection.effectiveType);
  const limited=slow||connection.effectiveType==='3g';
  const visible=cards.filter(c=>c.bottom>0&&c.top<height);
  const budget=initialImageBudget/Math.max(1,visible.length);
  const plan={};
  function choose(card,preload){
    const {image,imageBytes,captureId}=card.item;
    const pixels=card.width*density;
    let rank=slow||pixels<=160?0:limited||pixels<=360?1:2;
    // Older photos only have thumb/tile/full. Never fetch a missing size.
    if(rank===1&&!image.small&&!limited)rank=2;
    while(rank>0&&(!image[sizes[rank]]||imageBytes?.[sizes[rank]]>budget))rank--;
    plan[captureId]={name:sizes[rank],preview:!preload&&!limited&&rank>0&&!!image.placeholder,preload};
  }
  for(const card of visible)choose(card,false);
  if(direction&&!limited&&visible.length){
    const ahead=cards.filter(card=>direction>0?card.top>=height:card.bottom<=0)
      .sort((a,b)=>direction>0?a.top-b.top:b.bottom-a.bottom);
    for(const card of ahead.slice(0,2))choose(card,true);
  }
  return plan;
}
