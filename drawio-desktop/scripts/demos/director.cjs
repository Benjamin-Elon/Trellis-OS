// Capture actual compositor frames. Retain pointer coordinates separately because
// Electron's capturePage excludes the system pointer.
const fs=require('node:fs'),path=require('node:path');
function direct(ctx){
 const {win,wc,root,run,wait,delay,frame}=ctx;
 const refs=path.join(root,'references');
 fs.mkdirSync(refs,{recursive:true});
 async function call(fn,...args){
   return run('('+fn+')(...'+JSON.stringify(args)+')');
 }
 async function settle(ms=400){
   await run('document.fonts.ready.then(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))))');
   await delay(ms);
 }
 async function save(){
   await run('new Promise((resolve,reject)=>willowUI.getCurrentFile().save(false,()=>resolve(true),reject))');
   await wait('!willowUI.getCurrentFile().isModified()','accepted garden changes',120000);
   await settle(550);
 }
 async function point(expression){
   const p=await run(`(()=>{const e=(${expression});if(!e)throw Error('Control missing: '+${JSON.stringify(expression.slice(0,70))});
     let r=e.getBoundingClientRect();
     if(r.bottom>innerHeight||r.top<0||r.right>innerWidth||r.left<0||!e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))){
       e.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});r=e.getBoundingClientRect();
     }
     const x=r.x+r.width/2,y=r.y+r.height/2;
     if(!r.width||!r.height||!e.contains(document.elementFromPoint(x,y)))throw Error('Obscured '+e.outerHTML.slice(0,170));
     return {x:x/innerWidth,y:y/innerHeight};
   })()`);
   const [w,h]=win.getContentSize();
   const cursor={x:Math.round(p.x*w),y:Math.round(p.y*h)};
   wc.sendInputEvent({type:'mouseMove',...cursor});
   return {p,cursor};
 }
 async function take(name,expression,click=false,ms=420){
   await settle(ms);
   const pos=expression?await point(expression):null;
   if(pos)await delay(120);
   const shot=await frame();
   const {width,height}=shot.getSize();
   if(width<1920||width*9!==height*16)throw Error('Invalid frame geometry '+width+' × '+height);
   fs.writeFileSync(path.join(refs,name+'.png'),shot.toPNG());
   fs.writeFileSync(path.join(refs,name+'.json'),JSON.stringify({width,height,point:pos?.p,click,at:new Date().toISOString()}));
   if(pos&&click){
     for(const type of ['mouseDown','mouseUp'])wc.sendInputEvent({type,...pos.cursor,button:'left',clickCount:1});
     await delay(180);
   }
 }
 const button=(label,root='document')=>'[...('+root+').querySelectorAll("button")].find(b=>b.offsetWidth&&!b.disabled&&[b.title,b.textContent.trim(),b.getAttribute("aria-label")].includes('+JSON.stringify(label)+'))';
 const press=async expr=>{const {cursor}=await point(expr);for(const type of ['mouseDown','mouseUp'])wc.sendInputEvent({type,...cursor,button:'left',clickCount:1});await delay(250);};
 const closeHelp=()=>run("willowUI.editor.graph.__trellisQuickstart.close();void 0");
 return {...ctx,save,take,button,point,call,settle,closeHelp,press};
}
module.exports={direct};
