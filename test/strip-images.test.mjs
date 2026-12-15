import {test} from 'node:test';
import assert from 'node:assert/strict';
import {planImages} from '../client/strip-images.js';
import {present} from '../platform/strip/cache.js';

function card(index,top,width=170,bytes={placeholder:500,thumb:5000,small:26000,tile:72000,full:200000}){
  return {top,bottom:top+100,width,item:present({capture_id:'item'+index,road_side:'left',position:index,image_bytes:bytes})};
}
test('image sizes follow rendered pixels, measured bytes, network constraints and older approvals',()=>{
  const choose=(entry,options)=>planImages([entry],{height:720,...options}).item1;
  assert.equal(choose(card(1,0),{density:2}).name,'small');
  assert.equal(choose(card(1,0),{density:3}).name,'tile');
  assert.equal(choose(card(1,0,500),{density:4}).name,'tile');
  assert.equal(choose(card(1,0,500),{connection:{effectiveType:'3g'}}).name,'small');
  assert.equal(choose(card(1,0,500),{connection:{effectiveType:'slow-2g'}}).name,'thumb');
  assert.equal(choose(card(1,0,500,{tile:240000,small:34000,thumb:3000})).name,'small');
  const legacy=card(1,0,180,{thumb:2500,tile:51000,full:120000});
  assert.deepEqual(Object.keys(legacy.item.image),['thumb','tile','full']);
  assert.equal(choose(legacy).name,'tile');
  assert.equal(choose(legacy).preview,false);
  assert.equal(choose(legacy,{connection:{effectiveType:'3g'}}).name,'thumb');
});
test('only visible cards load initially, followed by two in the scroll direction',()=>{
  const cards=Array.from({length:11},(_,index)=>card(index,(index-4)*100,390));
  const plan=(direction,connection)=>planImages(cards,{height:300,direction,connection});
  assert.deepEqual(Object.keys(plan(0)),['item4','item5','item6']);
  assert.deepEqual(Object.keys(plan(1)),['item4','item5','item6','item7','item8']);
  assert.deepEqual(Object.keys(plan(-1)),['item4','item5','item6','item3','item2']);
  assert.equal(plan(1).item7.preload,true);
  assert.equal(plan(1).item7.preview,false);
  assert.equal(plan(1).item5.preview,true);
  const saved=Object.values(plan(1,{saveData:true}));
  assert.equal(saved.length,3);
  assert.ok(saved.every(item=>item.name==='thumb'&&!item.preview&&!item.preload));
  const crowded=planImages(cards,{height:700});
  assert.ok(Object.values(crowded).every(item=>item.name==='small'));
});
