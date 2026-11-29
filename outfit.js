(() => {
  const cards = document.querySelector('#outfitCards');
  const resources = [...document.querySelectorAll('.resourceLink')];
  const legacyList = document.querySelector('#netscapeLegacy ul');
  function syncLinks() {
    const extras = [...legacyList.children].filter(li => /^(SMHI|Text-TV)$/.test(li.textContent.trim()));
    legacyList.replaceChildren(...resources.map(source => {
      const link = document.createElement('a');
      link.href = source.href;
      link.textContent = source.querySelector('strong').textContent;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      const item = document.createElement('li');
      item.append(link);
      return item;
    }), ...extras);
  }
  function weatherIcon(code, night) {
    if (code == null) return '—';
    if (code < 2) return night ? '🌙' : '☀️';
    if (code < 4) return code === 2 && !night ? '🌤️' : '☁️';
    if (code < 50) return '🌫️';
    if (code >= 95) return '⛈️';
    if ((code >= 71 && code <= 77) || code === 85 || code === 86) return '❄️';
    return '🌧️';
  }
  function shortAdvice(result) {
    const items = (result.items || []).join(' ').toLowerCase();
    if (/rain jacket|umbrella/.test(items)) return '☔ Jacka + paraply';
    if (/parka|winter coat|winter jacket/.test(items)) return '🧣 Vinterjacka';
    if (/heavy jacket|wool coat|insulated jacket/.test(items)) return '🧥 Varm jacka';
    if (/jacket|trench/.test(items)) return '🧥 Jacka';
    if (/tank top|t-shirt|short.sleeve/.test(items)) return '👕 T-shirt';
    if (/sweater|hoodie|long.sleeve/.test(items)) return '👚 Tröja';
    return '';
  }
  let active;
  let goldenTimer;
  let renderedDate;
  function periodSun(period) {
    const sun=document.createElement('span');
    sun.className='periodSun'+(period.label==='Kväll'?' orangeSun':'');
    sun.textContent='☀︎';
    sun.setAttribute('role','img');
    sun.setAttribute('aria-label',period.label+' · '+InfluencerTools.compassWords(period.azimuth));
    return sun;
  }

  function openSolarCompass(button,periods,viewSignal) {
    button.classList.add('solarCompass');
    button.setAttribute('aria-expanded','true');
    button.setAttribute('aria-label','Stäng solkompassen');
    button.innerHTML='<span class="compassFace"><span class="compassRose"></span></span><small>Norr uppåt</small>';
    const rose=button.querySelector('.compassRose');
    const status=button.querySelector('small');
    function placeMark(mark,bearing,radius) {
      const angle=bearing*Math.PI/180;
      mark.style.left=(50+radius*Math.sin(angle))+'%';
      mark.style.top=(50-radius*Math.cos(angle))+'%';
      rose.append(mark);
    }
    ['N','Ö','S','V'].forEach((word,index)=>{
      const mark=document.createElement('b');
      mark.textContent=word;
      placeMark(mark,index*90,43);
    });
    periods.forEach((period,index)=>placeMark(periodSun(period),period.azimuth,index%2?24:33));
    const session=new AbortController();
    function close() {
      session.abort();
      viewSignal.removeEventListener('abort',close);
      button.removeEventListener('click',close);
      button.classList.remove('solarCompass');
      button.textContent='🧭';
      button.setAttribute('aria-expanded','false');
      button.setAttribute('aria-label','Öppna solkompassen');
    }
    viewSignal.addEventListener('abort',close,{once:true});
    button.addEventListener('click',close);
    function track(event) {
      const angle=screen.orientation?.angle ?? window.orientation ?? 0;
      let heading=event.webkitCompassHeading;
      if (Number.isFinite(heading) && heading>=0) heading+=angle;
      else if (event.absolute && Number.isFinite(event.alpha)) heading=360-event.alpha+angle;
      else return;
      rose.style.transform='rotate('+(-heading)+'deg)';
      rose.style.setProperty('--upright',heading+'deg');
      status.textContent='Kompassriktning';
    }
    async function start() {
      const orientation=window.DeviceOrientationEvent;
      if (orientation?.requestPermission && await orientation.requestPermission()!=='granted') return;
      if (session.signal.aborted) return;
      for (const type of ['deviceorientation','deviceorientationabsolute'])
        window.addEventListener(type,track,{signal:session.signal});
    }
    start().catch(()=>{}); // Behåll norr uppåt när sensorn är otillgänglig.
  }
  function updateGolden(panel, place) {
    const now=Date.now(), key=InfluencerTools.dateKey(now,place.tz);
    if(panel.dataset.date!==key){
      panel.dataset.date=key;
      panel._periods=InfluencerTools.goldenPeriods(key,place);
    }
    const time=t=>new Intl.DateTimeFormat('sv-SE',{timeZone:place.tz,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(t));
    panel.querySelector('.goldenTimes').replaceChildren(...panel._periods.map(period=>{
      const row=document.createElement('p');
      const status=InfluencerTools.goldenStatus(period,now);
      const label=document.createElement('span');
      const direction=InfluencerTools.compassWords(period.azimuth);
      label.textContent=direction[0].toUpperCase()+direction.slice(1);
      const hours=document.createElement('strong');
      hours.textContent=time(period.start)+'–'+time(period.end);
      const detail=document.createElement('small');
      const minutes=Math.round((period.end-period.start)/60000);
      const duration=[Math.floor(minutes/60) && Math.floor(minutes/60)+' tim', minutes%60 && minutes%60+' min'].filter(Boolean).join(' ') || '0 min';
      detail.textContent=status ? status.replace('⏳ Gyllene timmen om','Börjar om') : duration;
      row.append(periodSun(period),label,hours,detail);
      return row;
    }));
    if(!panel._periods.length)panel.querySelector('.goldenTimes').textContent='Ingen gyllene timme på den här orten i dag.';
  }
  async function read(url, signal) {
    const response = await fetch(url, {signal});
    if (!response.ok) throw new Error(String(response.status));
    return response.json();
  }
  function render() {
    syncLinks();
    active?.abort();
    clearInterval(goldenTimer);
    if (document.body.dataset.view !== 'influencer') return;
    active = new AbortController();
    const {signal} = active;
    const place = selectedEarthPlace();
    const now = new Date();
    const date = new Intl.DateTimeFormat('sv-SE', {timeZone:place.tz, year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
    renderedDate=date;
    const hour = Number(new Intl.DateTimeFormat('sv-SE',{timeZone:place.tz,hour:'2-digit',hourCycle:'h23'}).format(now));
    const next = new Date(date + 'T12:00:00Z');
    next.setUTCDate(next.getUTCDate()+1);
    const tomorrow = next.toISOString().slice(0,10);
    const fields = 'temperature_2m,apparent_temperature,weather_code,is_day,wind_speed_10m';
    const params = new URLSearchParams({latitude:place.lat, longitude:place.lon, timezone:place.tz, wind_speed_unit:"ms", current:fields, hourly:fields, forecast_days:2});
    const weather = read('https://api.open-meteo.com/v1/forecast?' + params,signal);
    const periods = [
      ['Nu',date,hour,hour<6 || hour>=18?'night':'day'],
      ['I kväll',date,Math.max(20,hour),'night'],
      ['I morgon',tomorrow,12,'day']
    ];
    cards.replaceChildren();
    const adviceRequests = new Map();
    periods.forEach(([title,day,h,period], index) => {
      const card = document.createElement('article');
      card.className='outfitCard';
      card.innerHTML='<h2></h2><div class="outfitIcon"></div><span>Känns som</span><strong class="outfitTemp">—</strong><small class="airTemp">Lufttemp —</small><b class="outfitWind"></b><div class="outfitAdvice"></div>';
      card.querySelector('h2').textContent=title;
      if(index===0){
        card.classList.add('outfitNow');
        card.querySelector('h2').insertAdjacentHTML('afterend','<small class="sunState"></small>');
      }
      cards.append(card);
      weather.then(data => {
        const i=data.hourly.time.indexOf(day+'T'+String(h).padStart(2,'0')+':00');
        const value=k => index===0 ? data.current[k] : data.hourly[k][i];
        if(index===0 && (value('is_day')===0 || value('is_day')===1)){
          card.querySelector('.sunState').textContent=value('is_day')?'☀️ Solen är uppe':'🌙 Solen är nere';
        }
        const wind=value('wind_speed_10m');
        if(Number.isFinite(wind)){
          const words=wind<0.5?'Vindstilla':wind<4?'Blåser lite':wind<8?'Blåser en del':wind<14?'Blåser mycket':'Blåser jättemycket';
          card.querySelector('.outfitWind').textContent='💨 '+words;
        }
        const degrees=v => Number.isFinite(v)?Math.round(v)+'°':'—';
        card.querySelector('.outfitTemp').textContent=degrees(value('apparent_temperature'));
        card.querySelector('.airTemp').textContent='Lufttemp '+degrees(value('temperature_2m'));
        card.querySelector('.outfitIcon').textContent=weatherIcon(value('weather_code'),!value('is_day'));
      }).catch(()=>{if(!signal.aborted) card.querySelector('.airTemp').textContent='Vädret otillgängligt';});
      const query=new URLSearchParams({lat:place.lat,lon:place.lon,date:day,period,style:'casual',units:'metric'});
      const url='https://api.whattowear.ca/recommend?'+query;
      if (!adviceRequests.has(url)) adviceRequests.set(url,read(url,signal));
      adviceRequests.get(url).then(data=>{
        card.querySelector('.outfitAdvice').textContent=shortAdvice(data);
      }).catch(()=>{if(!signal.aborted) card.querySelector('.outfitAdvice').textContent='Klädråd saknas';});
    });
    const golden=document.createElement('article');
    golden.className='goldenCard';
    golden.setAttribute('aria-label','Gyllene timmen');
    golden.innerHTML='<details><summary><h2>Gyllene timmen</h2></summary><p>Inom fotografering kallas stunden då solen står lågt på morgonen eller kvällen för gyllene timmen. Då kan ljuset bli varmt och mjukt och skuggorna långa. Hur länge det varar beror på plats och årstid. Moln kan dämpa ljuset.</p></details><div class="goldenTimes"></div>';
    const compass=document.createElement('button');
    compass.type='button';
    compass.className='openSolarCompass';
    compass.textContent='🧭';
    compass.setAttribute('aria-label','Öppna solkompassen');
    compass.setAttribute('aria-expanded','false');
    compass.onclick=()=>{
      if (compass.getAttribute('aria-expanded')==='false') openSolarCompass(compass,golden._periods,signal);
    };
    golden.append(compass);
    cards.append(golden);
    updateGolden(golden,place);
    goldenTimer=setInterval(()=>{
      if(InfluencerTools.dateKey(Date.now(),place.tz)!==renderedDate){render();return;}
      updateGolden(golden,place);
    },15000);
    const calendar = document.createElement('article');
    calendar.className = 'outfitCard outfitCalendar';
    calendar.innerHTML = '<span>Idag är det</span><h2></h2><span>Vecka</span><strong></strong><small class="calendarYear"></small><span>Dagens namnsdagar</span><b aria-live="polite">…</b>';
    cards.append(calendar);
    const weekday = new Intl.DateTimeFormat('sv-SE',{timeZone:place.tz,weekday:'long'}).format(now);
    calendar.querySelector('h2').textContent = weekday[0].toUpperCase() + weekday.slice(1);
    const calendarDate=InfluencerTools.calendarInfo(now.getTime(),place.tz);
    calendar.querySelector('strong').textContent=calendarDate.week;
    calendar.querySelector('.calendarYear').textContent=calendarDate.year;
    const names = calendar.querySelector('b');
    read('https://sholiday.faboul.se/dagar/v2.1/' + date.replaceAll('-', '/'), signal)
      .then(data => {
        const day = data.dagar.find(entry => entry.datum === date);
        names.textContent = day.namnsdag.filter(Boolean).join(', ') || 'Ingen namnsdag';
      })
      .catch(() => { if (!signal.aborted) names.textContent = 'Kunde inte hämtas'; });
  }
  document.querySelector('#citySelect').addEventListener('change',render);
  document.querySelector('#viewMode').addEventListener('change',render);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden && document.body.dataset.view==='influencer')render();});
  setInterval(()=>{if(document.body.dataset.view==='influencer') render();}, 30*60*1000);
  const weight=document.querySelector('#proteinWeight');
  const goal=document.querySelector('#proteinGoal');
  const foods=document.querySelector('#proteinFoods');
  const streamUrl='https://tv.city.bg/play/tshls/citytv/index.m3u8';
  let player, stopCityTV, hlsLibrary;
  function syncCityButton(button){
    button.setAttribute('aria-pressed',String(Boolean(player)));
    button.setAttribute('aria-label',player?'Stoppa City TV':'Spela City TV');
  }
  function openCityTV(){
    if(player){stopCityTV();return;}
    const panel=document.createElement('div');
    player=panel;
    syncCityButton(foods.querySelector('[data-city-tv]'));
    panel.innerHTML='<video controls playsinline aria-label="City TV" style="display:block;width:100%;max-width:36rem;margin:auto;background:#111;aspect-ratio:16/9"></video><div class="cityTvActions"><button type="button" hidden>Bild i Bild</button></div><div role="status"></div>';
    foods.after(panel);
    const video=panel.querySelector('video');
    const pip=panel.querySelector('.cityTvActions button');
    const status=panel.querySelector('[role="status"]');
    let hls;
    function fallback(){
      if(player!==panel || status.firstChild)return;
      const link=document.createElement('a');
      link.href=streamUrl;
      link.textContent='Öppna City TV direkt';
      status.append(link);
    }
    function play(){
      video.play().catch(error=>{if(error.name!=='NotAllowedError')fallback();});
    }
    video.addEventListener('error',fallback);
    const standardPiP=()=>document.pictureInPictureEnabled && typeof video.requestPictureInPicture==='function';
    const safariPiP=()=>video.webkitSupportsPresentationMode?.('picture-in-picture') && typeof video.webkitSetPresentationMode==='function';
    video.addEventListener('playing',()=>{
      status.replaceChildren();
      if(!useFullscreen)pip.hidden=!(standardPiP() || safariPiP());
    });
    let useFullscreen=false;
    function offerNativePlayer(){
      if(player!==panel)return;
      if(typeof video.webkitEnterFullscreen==='function'){
        useFullscreen=true;
        pip.textContent='Öppna helskärm';
        status.textContent='Välj bild-i-bild-symbolen i spelaren om den visas.';
      }else status.textContent='Webbläsaren kunde inte starta bild i bild.';
    }
    pip.onclick=async()=>{
      if(useFullscreen){
        try{video.webkitEnterFullscreen();}catch{status.textContent='Använd helskärmssymbolen i videon.';}
        return;
      }
      if(standardPiP()){
        try{await video.requestPictureInPicture();return;}catch{/* Try Safari's video API below. */}
      }
      if(safariPiP()){
        try{
          video.webkitSetPresentationMode('picture-in-picture');
          setTimeout(()=>{
            if(video.webkitPresentationMode!=='picture-in-picture')offerNativePlayer();
          },1200);
          return;
        }catch{/* Offer the native player on the next tap. */}
      }
      offerNativePlayer();
    };
    stopCityTV=()=>{
      stopCityTV=null;
      player=null;
      hls?.destroy();
      video.pause();video.removeAttribute('src');video.load();
      panel.remove();
      const button=foods.querySelector('[data-city-tv]');
      if(button)syncCityButton(button);
    };
    if(video.canPlayType('application/vnd.apple.mpegurl')){
      video.src=streamUrl;
      play();
    }else{
      hlsLibrary??=new Promise((resolve,reject)=>{
        const script=document.createElement('script');
        script.src='https://cdn.jsdelivr.net/npm/hls.js@1.6.13/dist/hls.light.min.js';
        script.onload=()=>resolve(window.Hls);
        script.onerror=()=>{script.remove();reject(new Error('HLS'));};
        document.head.append(script);
      }).catch(error=>{hlsLibrary=null;throw error;});
      hlsLibrary.then(Hls=>{
        if(player!==panel)return;
        if(!Hls?.isSupported()){fallback();return;}
        hls=new Hls();
        hls.on(Hls.Events.ERROR,(_,data)=>{if(data.fatal)fallback();});
        hls.on(Hls.Events.MANIFEST_PARSED,play);
        hls.loadSource(streamUrl);
        hls.attachMedia(video);
      }).catch(fallback);
    }
    panel.scrollIntoView({block:'nearest'});
  }
  function updateProtein(){
    const kg=weight.valueAsNumber;
    foods.replaceChildren();
    if(!Number.isFinite(kg)||kg<1){
      stopCityTV?.();
      goal.textContent='Skriv din vikt i kilo';
      return;
    }
    const grams=kg*0.83;
    goal.textContent='≈ '+Math.round(grams)+' g protein';
    const hint=document.createElement('p');
    hint.textContent='Samma mängd protein i ett av dessa:';
    foods.append(hint);
    for(const [name,per100] of [['🥣 Kvarg',11],['🥄 Whey-pulver',80],['🍗 Kycklingfilé (rå vikt)',23]]){
      const row=document.createElement('div');
      const amount=' · '+Math.round(grams*100/per100)+' g';
      if(name==='🥣 Kvarg'){
        const button=document.createElement('button');
        button.type='button';button.className='studioEgg';button.dataset.cityTv='';
        button.textContent='🥣';syncCityButton(button);
        button.onclick=openCityTV;
        row.append(button,document.createTextNode(' Kvarg'+amount));
      }else row.textContent=name+amount;
      foods.append(row);
    }
    const eggs=document.createElement('div');
    const egg=document.createElement('button');
    egg.type='button';egg.className='studioEgg';egg.textContent='🥚';
    egg.setAttribute('aria-label','Öppna Mandelbrot');
    egg.setAttribute('aria-controls','fractalPanel');
    egg.setAttribute('aria-expanded',String(!document.getElementById('fractalPanel').hidden));
    egg.addEventListener('click',()=>window.toggleFractal(egg));
    eggs.append(egg,document.createTextNode(' Ägg · cirka '+Math.round(grams/6)+' st'));
    foods.append(eggs);
  }
  weight.addEventListener('input',updateProtein);
  for(const [id,step] of [['weightDown',-1],['weightUp',1]]){
    document.getElementById(id).addEventListener('click',()=>{
      weight.value=Math.max(1,Math.round(((weight.valueAsNumber||70)+step)*10)/10);
      updateProtein();
    });
  }
  updateProtein();
  render();
})();

