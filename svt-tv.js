(() => {
  const section = document.getElementById('teletextSection');
  const expanded = document.getElementById('teletextExpanded');
  const glass = section.querySelector('.tvGlass');
  const controls = section.querySelector('.teleControls');
  const channels = [
    ['1','SVT1','l4/se/svt1'],
    ['2','SVT2','l6/se/svt2'],
    ['B/24','SVT Barn / SVT24','l6/se/svtb'],
    ['K','Kunskapskanalen','l6/se/svtk']
  ];
  const row = document.createElement('div');
  row.className = 'svtChannels';
  row.setAttribute('role','group');
  row.setAttribute('aria-label','SVT-kanaler');
  row.innerHTML = '<b aria-hidden="true">SVT</b>';
  controls.before(row);
  let current, library;
  function stop() {
    if (!current) return;
    const {button, video, layer, hls} = current;
    current = null;
    button.setAttribute('aria-pressed','false');
    hls?.destroy();
    video.pause();
    video.removeAttribute('src');
    video.load();
    layer.remove();
    glass.classList.remove('showChannel');
    controls.hidden = false;
  }
  function tune(button,name,path) {
    const repeat = current?.button === button;
    stop();
    if (repeat) return;
    const url = 'https://svt-live-channel.akamaized.net/' + path + '/master-fmp4.m3u8?defaultSubLang=1&format=hls';
    const layer = document.createElement('div');
    layer.className = 'svtBroadcast';
    const video = document.createElement('video');
    video.controls = true;
    video.playsInline = true;
    video.setAttribute('aria-label',name);
    layer.append(video);
    glass.append(layer);
    glass.classList.add('showChannel');
    controls.hidden = true;
    button.setAttribute('aria-pressed','true');
    const session = {button,video,layer};
    current = session;
    function failed() {
      if (current !== session || layer.querySelector('p')) return;
      const msg = document.createElement('p');
      msg.setAttribute('role','status');
      msg.textContent = name + ' kan inte visas just nu.';
      layer.append(msg);
    }
    function play() {
      if (current === session) video.play().catch(error => {
        if (error.name !== 'NotAllowedError' && error.name !== 'AbortError') failed();
      });
    }
    video.addEventListener('error',failed);
    if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = url;
      play();
      return;
    }
    library ??= window.Hls ? Promise.resolve(window.Hls) : new Promise((resolve,reject) => {
      const script = document.createElement('script');
      script.src = 'https://cdn.jsdelivr.net/npm/hls.js@1.6.13/dist/hls.light.min.js';
      script.onload = () => resolve(window.Hls);
      script.onerror = () => {script.remove(); reject(new Error('HLS'));};
      document.head.append(script);
    }).catch(error => {library = null; throw error;});
    library.then(Hls => {
      if (current !== session) return;
      if (!Hls?.isSupported()) return failed();
      const hls = session.hls = new Hls();
      hls.on(Hls.Events.ERROR, (_,data) => {if (data.fatal) failed();});
      hls.on(Hls.Events.MANIFEST_PARSED,play);
      hls.loadSource(url);
      hls.attachMedia(video);
    }).catch(failed);
  }
  for (const [label,name,path] of channels) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.title = name;
    button.setAttribute('aria-label',name);
    button.setAttribute('aria-pressed','false');
    button.onclick = () => tune(button,name,path);
    row.append(button);
  }
  const visibility = new MutationObserver(() => {
    if (current && (!section.offsetHeight || expanded.hidden)) stop();
  });
  for (const node of [section,expanded]) visibility.observe(node,{attributes:true,attributeFilter:['hidden']});
  visibility.observe(document.body,{attributes:true,attributeFilter:['data-view']});
  window.addEventListener('pagehide',stop);
})();
