const node=id=>document.getElementById(id);
const keys=[
  ['mode','Display mode'],['layout','Layout width × height'],['visual','Visible width × height'],
  ['offset','Visible offset left, top'],['top','Safe top'],['right','Safe right'],['bottom','Safe bottom'],['left','Safe left'],
  ['padding','Applied top padding'],['header','Header top'],['sticky','Sticky marker top'],['edge','Orange line top'],['scroll','Scroll Y'],
];
let baseline=null;
const round=value=>Math.round(value*10)/10;
const pair=(x,y,separator)=>round(x)+separator+round(y);
function measure(){
  const v=window.visualViewport, inset=getComputedStyle(node('insets'));
  const y=id=>round(node(id).getBoundingClientRect().top);
  return {
    mode:matchMedia('(display-mode: standalone)').matches||navigator.standalone?'Standalone':'Browser',
    layout:pair(innerWidth,innerHeight,' × '), visual:v?pair(v.width,v.height,' × '):'Unavailable',
    offset:v?pair(v.offsetLeft,v.offsetTop,', '):'Unavailable',
    top:inset.paddingTop,right:inset.paddingRight,bottom:inset.paddingBottom,left:inset.paddingLeft,
    padding:getComputedStyle(node('shell')).paddingTop,header:y('header'),sticky:y('sticky'),edge:y('edge'),scroll:round(scrollY),
  };
}
function render(current){
  node('values').replaceChildren(...keys.map(([key,label])=>{
    const row=document.createElement('tr'), name=document.createElement('th');
    name.scope='row';name.textContent=label;row.append(name);
    for(const value of [baseline?.[key]??'—',current[key]]){
      const cell=document.createElement('td');cell.textContent=value;row.append(cell);
    }
    return row;
  }));
}
node('baseline').addEventListener('click',()=>{
  baseline=measure();render(baseline);node('status').textContent='Baseline saved. Switch away and back without moving the divider.';
});
node('compare').addEventListener('click',()=>{
  render(measure());node('status').textContent=baseline?'Compared with baseline':'Current measurements only. No baseline saved.';
});
node('reduce-top').addEventListener('change',event=>{
  const enabled=event.target.checked;
  node('shell').toggleAttribute('data-top-preview',enabled);
  render(measure());
  node('status').textContent=enabled?'Preview only: top padding reduced. Left and right insets are unchanged.':'Normal top padding restored.';
});
render(measure());
