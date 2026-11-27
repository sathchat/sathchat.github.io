(() => {
  const canvas = document.getElementById('geometry-canvas');
  const stage = document.querySelector('.hero-stage');
  if (!canvas || !stage) return;
  const ctx = canvas.getContext('2d', { alpha: true });
  if (!ctx) return;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const pointer = { x:-9999, y:-9999, px:-9999, py:-9999, vx:0, vy:0, active:false };
  const waves=[];
  let width=0,height=0,points=[],last=0,elapsed=0,raf=0,frame=0;
  const spacing=27;
  function resize(){
    const r=stage.getBoundingClientRect();width=r.width;height=r.height;
    const d=Math.min(window.devicePixelRatio||1,2);
    canvas.width=Math.round(width*d);canvas.height=Math.round(height*d);
    ctx.setTransform(d,0,0,d,0,0);
    points=[];
    for(let y=14;y<height+spacing;y+=spacing)for(let x=14;x<width+spacing;x+=spacing){
      points.push({x,y,angle:0,energy:0,phase:Math.sin(x*.019+y*.031)*3});
    }
  }
  function updatePointer(e){
    const r=stage.getBoundingClientRect();
    const x=e.clientX-r.left,y=e.clientY-r.top;
    if(x<0||y<0||x>width||y>height){pointer.active=false;return;}
    if(pointer.active){pointer.vx=(x-pointer.x)*.45+pointer.vx*.55;pointer.vy=(y-pointer.y)*.45+pointer.vy*.55;}
    pointer.px=pointer.x;pointer.py=pointer.y;pointer.x=x;pointer.y=y;pointer.active=true;
    const speed=Math.hypot(pointer.vx,pointer.vy);
    if(speed>7 && frame%3===0) waves.push({x,y,r:0,power:Math.min(speed/28,1.6)});
    if(reduced) draw(0);
  }
  stage.addEventListener('pointermove',updatePointer,{passive:true});
  stage.addEventListener('pointerleave',()=>{pointer.active=false;pointer.vx=pointer.vy=0;if(reduced)draw(0)});
  stage.addEventListener('pointerdown',e=>{
    const r=stage.getBoundingClientRect();waves.push({x:e.clientX-r.left,y:e.clientY-r.top,r:0,power:2.3});
    if(reduced)draw(0);
  });
  function draw(dt){
    frame++;elapsed+=dt;ctx.clearRect(0,0,width,height);
    const t=elapsed*.001;
    for(const w of waves)w.r+=dt*.55;
    for(let i=waves.length-1;i>=0;i--)if(waves[i].r>Math.max(width,height)*1.2)waves.splice(i,1);
    for(const p of points){
      const dx=p.x-pointer.x,dy=p.y-pointer.y;
      const distance=Math.hypot(dx,dy);
      const proximity=pointer.active?Math.exp(-distance*distance/(2*175*175)):0;
      let pulse=0;
      for(const w of waves){
        const ring=Math.abs(Math.hypot(p.x-w.x,p.y-w.y)-w.r);
        pulse+=Math.exp(-ring*ring/(2*32*32))*w.power*Math.max(0,1-w.r/900);
      }
      const wave=Math.sin(p.x*.016+p.y*.011+t*.8+p.phase)*.48;
      const motion=Math.sin(t*.55+p.phase)*.25;
      const desired=wave+motion+proximity*(Math.atan2(dy,dx)*1.2+Math.sin(t*5+distance*.035)*.5)+pulse*1.2;
      p.angle+=(desired-p.angle)*Math.min(1,dt*.012);
      const target=Math.min(1.8,proximity*1.3+pulse);
      p.energy+=(target-p.energy)*Math.min(1,dt*.018);
      const len=7+3*Math.sin(t+p.phase)+p.energy*19;
      const shift=proximity*18;
      const sx=p.x+(distance?dx/distance*shift:0),sy=p.y+(distance?dy/distance*shift:0);
      ctx.save();ctx.translate(sx,sy);ctx.rotate(p.angle);
      ctx.strokeStyle=`rgba(42,94,72,${Math.min(.86,.19+p.energy*.35)})`;
      ctx.lineWidth=1+p.energy*.55;ctx.beginPath();ctx.moveTo(-len/2,0);ctx.lineTo(len/2,0);ctx.stroke();ctx.restore();
    }
    if(pointer.active){
      ctx.beginPath();ctx.arc(pointer.x,pointer.y,9,0,Math.PI*2);
      ctx.strokeStyle='rgba(42,94,72,.45)';ctx.lineWidth=1;ctx.stroke();
    }
  }
  function tick(now){const dt=Math.min(40,now-(last||now));last=now;draw(dt);raf=requestAnimationFrame(tick)}
  resize();draw(16);
  const observer=new ResizeObserver(resize);observer.observe(stage);
  if(!reduced)raf=requestAnimationFrame(tick);
  document.addEventListener('visibilitychange',()=>{last=0});
  // Future Easter egg hooks can be added here without changing the page layout.
})();
