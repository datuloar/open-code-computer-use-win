import { paint } from './paint-canvas.mjs';

export function paintingPage(data, poster = false, live = false, english = false) {
  const title = english ? 'Sunset on the lake' : 'Закат над озером';
  const source = english ? ['Drawing replay', 'Shared canvas'] : ['Запись совместного рисования', 'Общий холст'];
  const names = english
    ? { sky: 'Sky', water: 'Lake', pine: 'Pine', shore: 'Shore', boat: 'Sailboat', birds: 'Birds', headland: 'Forest',
      light: 'Reflection', peak: 'Peak', sun: 'Sun', cloud: 'Clouds', ridge: 'Mountain range' }
    : { sky: 'Небо', water: 'Озеро', pine: 'Сосна', shore: 'Берег', boat: 'Парусник', birds: 'Птицы', headland: 'Лес',
      light: 'Отражение', peak: 'Вершина', sun: 'Солнце', cloud: 'Облака', ridge: 'Горный хребет' };
  return `<!doctype html><html lang="${english ? 'en' : 'ru'}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} · ${english ? 'Two agents' : 'Два агента'}</title>
<style>
*{box-sizing:border-box}body{margin:0;color:#f6f4f0;background:#141517;font:15px "Segoe UI",sans-serif}main{width:min(1080px,96vw,calc((100vh - 156px)*1.742));min-width:min(96vw,640px);margin:0 auto}
header,footer,.agent,.tools{display:flex;align-items:center}header{justify-content:space-between;min-height:84px;gap:14px}
h1{font-size:23px;letter-spacing:-.7px;margin:0;font-weight:650}small{color:#abaeb8;font-size:13px}h1+small{display:block;margin-top:3px}
.tools{gap:26px}.agent{gap:10px;font-weight:600;min-width:132px}.agent i{background:var(--tone);color:#16171a;font:700 14px/32px Consolas,monospace;text-align:center;width:32px;border-radius:10px}.agent small{display:block;font-weight:400}
.a{--tone:#d1a1ff}.b{--tone:#60ead1}.art{border-radius:14px;overflow:hidden;position:relative;box-shadow:0 12px 50px #0003}
canvas{display:block;width:100%;height:auto}.pointer{position:absolute;filter:drop-shadow(0 2px 3px #0006);pointer-events:none}
.pointer svg{display:block;width:24px;fill:var(--tone);stroke:#12161e;stroke-width:1.6;stroke-linejoin:round}.pointer b{position:absolute;background:var(--tone);font-weight:650;color:#19181e;white-space:nowrap;top:24px;left:18px;border:1px solid #13151a;border-radius:9px;padding:4px 10px}
.pointer.down:before{content:'';position:absolute;width:24px;height:24px;left:-13px;top:-13px;border:2px solid var(--tone);border-radius:50%;box-shadow:0 0 0 5px #fff3}
footer{gap:18px;padding:18px 0;color:#c5c6cf}button,select{cursor:pointer;font:600 14px "Segoe UI";border:1px solid #46474d;color:inherit;background:#26272b;border-radius:9px;height:37px;padding:0 14px}button:hover,select:hover{background:#383941}#play{min-width:108px;background:#f3f0e9;color:#171719}input{flex:1;min-width:0;accent-color:#e4ccff;cursor:pointer}output{font:14px Consolas,monospace;white-space:nowrap}button:focus-visible,select:focus-visible,input:focus-visible{outline:2px solid #b6e4ff;outline-offset:3px}
@media(max-width:740px){header{flex-wrap:wrap;padding:16px 0}.tools{gap:15px}.agent{min-width:0;font-size:14px}.agent i{line-height:24px;width:24px}footer{gap:9px;flex-wrap:wrap}#progress{flex-basis:100%;order:-1}#play{min-width:88px}button,select{padding:0 9px}.pointer b{display:none}.pointer svg{width:16px}}
</style>
<main><header><div><h1>${title}</h1><small id="source">${source[live ? 1 : 0]}</small></div><div class="tools" id="agents"></div></header>
<div class="art"><canvas width="1080" height="620" aria-label="${english ? 'Mountains and a sailboat at sunset' : 'Горы и парусник на закате'}"></canvas></div>
<footer><button id="play">${english ? 'Pause' : 'Пауза'}</button><input id="progress" type="range" min="0" max="1200" value="0" aria-label="${english ? 'Drawing progress' : 'Ход рисования'}"><output></output><select id="speed" aria-label="${english ? 'Speed' : 'Скорость'}"><option value=".5">0.5×</option><option value="1" selected>1×</option><option value="2">2×</option></select><button id="save">${english ? 'Save PNG' : 'Скачать PNG'}</button></footer></main>
<script>
${paint.toString()}
const record=${JSON.stringify(data).replaceAll('<', '\\u003c')};
const live=${live},poster=${poster};
const names=${JSON.stringify(names)};
const art=document.querySelector('.art'),canvas=document.querySelector('canvas'),out=document.querySelector('output');
const player=document.querySelector('#play'),speed=document.querySelector('#speed'),slider=document.querySelector('#progress');
const brushes=record.labels.map((name,i)=>{
  const el=document.createElement('div'), label=document.createElement('div');
  el.className='pointer '+name.toLowerCase();
  el.innerHTML='<svg viewBox="-2 -2 26 30"><path d="M0 0 21 15 11 16 5 25Z"/></svg><b>${english ? 'Agent' : 'Агент'} '+name+'</b>';
  label.className='agent '+name.toLowerCase();
  label.innerHTML='<i>'+name+'</i><div>'+(i?'Chrome':'Edge')+'<small></small></div>';
  art.appendChild(el);document.querySelector('#agents').appendChild(label);
  return {el,caption:label.querySelector('small')};
});
let time=poster?record.rounds.length-.56:0,running=!poster&&!live,start=performance.now(),previous=-1;
function draw(t) {
  const end=record.rounds.length;
  t=Math.min(t,end);
  const i=Math.min(Math.floor(t),end-1), f=t-i;
  const marks=record.rounds.slice(0,Math.max(0,i)).flat();
  if(i>=0&&f>=.82)marks.push(...record.rounds[i]);
  if(previous!==marks.length){paint(canvas,marks);previous=marks.length}
  brushes.forEach(({el,caption},k)=>{
    el.hidden=i<0||t===end;
    if(i<0){caption.textContent='${english ? 'Waiting' : 'Ожидание'}';return}
    const mark=record.rounds[i][k], path=mark.path;
    caption.textContent=t===end?'${english ? 'Done' : 'Готово'}':names[mark.tool];
    const p=Math.max(0,Math.min(1,(f-.22)/.6))*(path.length-1);
    let from=path[Math.floor(p)],to=path[Math.ceil(p)],a=p%1;
    if(f<.22&&i>0){from=record.rounds[i-1][k].path.at(-1);to=path[0];a=f/.22;a=a*a*(3-2*a)}
    const x=from[0]+(to[0]-from[0])*a,y=from[1]+(to[1]-from[1])*a;
    el.style.left=(x/10.8)+'%';el.style.top=(y/6.2)+'%';
    el.querySelector('b').style.left=x>910?'-97px':'18px';el.querySelector('b').style.top=y>550?'-36px':'24px';
    el.classList.toggle('down',f>=.22&&f<=.82);
  });
  out.textContent=marks.length+' / '+(record.total*2);
  slider.value=t*100;
  player.textContent=running?'${english ? 'Pause' : 'Пауза'}':t>=end?'${english ? 'Replay' : 'Сначала'}':'${english ? 'Resume' : 'Продолжить'}';
}
function tick(now) {
  if(running) {
    time=Math.min(record.rounds.length,time+(now-start)*Number(speed.value)/1450);
    if(time>=record.rounds.length)running=false;
    draw(time);
  }
  start=now;requestAnimationFrame(tick);
}
slider.max=record.total*100;
slider.oninput=()=>{running=false;time=Number(slider.value)/100;draw(time)};
player.onclick=()=>{if(time>=record.rounds.length)time=0;running=!running;draw(time)};
document.querySelector('#save').onclick=()=>{const a=document.createElement('a');a.href=canvas.toDataURL();a.download='sunset.png';a.click()};
draw(time);requestAnimationFrame(tick);
if(live){
  player.disabled=slider.disabled=speed.disabled=true;
  const timer=setInterval(async()=>{
    try{
      const data=await (await fetch('record',{cache:'no-store'})).json();
      if(data.rounds.length===record.rounds.length)return;
      record.rounds=data.rounds;
      if(record.rounds.length===record.total){clearInterval(timer);player.disabled=slider.disabled=speed.disabled=false}
      running=true;draw(time);
    }catch{clearInterval(timer);player.disabled=slider.disabled=speed.disabled=false}
  },140);
}
</script></html>`;
}
