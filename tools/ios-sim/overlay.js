// Отладочная плашка для симулятора: размеры видимой области и рывки кадров.
(() => {
  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;right:4px;top:0;z-index:999;pointer-events:none;font:10px/1.3 ui-monospace,monospace;background:rgba(255,255,0,.85);color:#000;padding:3px 5px;border-radius:4px;white-space:pre';
  document.documentElement.appendChild(box);
  let last = performance.now(), jank = 0, worst = 0, vvEv = 0;
  const vv = visualViewport;
  vv.addEventListener('resize', () => vvEv++); vv.addEventListener('scroll', () => vvEv++);
  const loop = (now) => {
    const dt = now - last; last = now;
    if (dt > 40) jank++; if (dt > worst) worst = dt;
    const c = document.querySelector('.composer'); const sh = document.querySelector('.shell');
    const cr = c ? c.getBoundingClientRect() : null;
    const vvBottom = vv.offsetTop + vv.height;
    box.style.transform = `translateY(${Math.round(vv.offsetTop + vv.height * 0.18)}px)`;
    box.textContent = `ch ${document.documentElement.clientHeight} ih ${innerHeight} vvh ${Math.round(vv.height)} vvTop ${Math.round(vv.offsetTop)}\n` +
      `ae ${document.activeElement && document.activeElement.tagName} sy ${Math.round(scrollY)} bt ${Math.round((document.querySelector('.book')||{}).scrollTop||0)} comp ${cr ? Math.round(cr.top) + '-' + Math.round(cr.bottom) : '-'} gap ${cr ? Math.round(vvBottom - cr.bottom) : '-'}\n` +
      `shell ${sh ? sh.style.height || 'auto' : '-'} ${sh && sh.classList.contains('kb') ? 'KB' : ''} jank>40ms ${jank} worst ${Math.round(worst)} vvEv ${vvEv}`;
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  setInterval(() => { worst = 0; }, 3000);
})();
