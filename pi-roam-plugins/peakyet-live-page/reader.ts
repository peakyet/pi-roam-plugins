import { PROJECT_ROOT } from "./own.ts";
// Runs inside the preview bridge, sharing its controls and selection helpers.
export const READER_SCRIPT = `
    var extra = document.createElement('style');
    extra.textContent = [
      '::highlight(plp-saved){background:#ffe28a;color:#172033}',
      '#plp-host .plp-marks strong{font-size:14px}',
      '#plp-host .plp-marks button{font:500 13px/1.4 system-ui;text-align:left;padding:7px 10px}',
      '#plp-host .plp-marks button:first-child{flex:1;min-width:0}',
      '#plp-host .plp-save{background:#ffe28a;color:#172033}',
      '#plp-host dialog{color:#172033;background:white;border:0;border-radius:16px;padding:18px;width:fit-content;max-width:92vw;box-shadow:0 8px 48px #0004}',
      '#plp-host dialog::backdrop{background:#0f172a99}',
      '#plp-host .plp-formula{max-height:60vh;overflow:auto;padding:18px 8px;white-space:nowrap}',
      '#plp-host .plp-formula .katex{color:#172033}',
      '#plp-host dialog .plp-row{font:600 14px system-ui}',
      '#plp-host dialog button{background:#e2e8f0;color:#172033;min-height:36px}',
      '.katex, math{cursor:zoom-in} #plp-host .katex,#plp-host math{cursor:auto}'
    ].join(' ');
    document.head.append(extra);
    function control(label, action) {
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'plp-btn';
      button.textContent = label;
      button.addEventListener('click', action);
      return button;
    }

    // Use a top-layer dialog so the surrounding lesson and its scroll position stay intact.
    var lens = document.createElement('dialog');
    lens.setAttribute('aria-label','Magnified equation');
    var formula = document.createElement('div');
    formula.className = 'plp-formula';
    var controls = document.createElement('div');
    controls.className = 'plp-row';
    var scale = 2;
    var less = control('−', function(){ resizeLens(scale - .5); });
    var more = control('+', function(){ resizeLens(scale + .5); });
    less.setAttribute('aria-label','Shrink equation');
    more.setAttribute('aria-label','Enlarge equation');
    var amount = document.createElement('span');
    function resizeLens(next) {
      scale = next;
      formula.firstElementChild.style.zoom = String(scale);
      amount.textContent = scale * 100 + '%';
      less.disabled = scale <= 1;
      more.disabled = scale >= 4;
    }
    controls.append(less,amount,more,control('Close',function(){lens.close();}));
    lens.append(formula,controls);
    host.append(lens);
    lens.addEventListener('close',function(){formula.replaceChildren();});
    lens.addEventListener('click',function(e){if(e.target===lens)lens.close();});
    document.addEventListener('click', function(e){
      if (picking || chosen || e.defaultPrevented || inHost(e.target) || !getSelection().isCollapsed) return;
      var math = e.target.closest('.katex') || e.target.closest('math');
      if (!math || math.closest('button,a,input,label,summary,[contenteditable]')) return;
      hidePill(); closeReader();
      var copy = math.cloneNode(true);
      copy.style.fontSize = getComputedStyle(math).fontSize;
      copy.removeAttribute('id');
      copy.querySelectorAll('[id]').forEach(function(n){n.removeAttribute('id');});
      formula.replaceChildren(copy);
      resizeLens(2);
      lens.showModal();
      formula.scrollLeft = 0;
    });

    // Child indices resolve after KaTeX finishes. Check selected text before painting
    // so an edited lesson doesn't silently highlight a different passage.
    function pathOf(node) {
      var path = [];
      while(node && node !== document.body) {
        if(!node.parentNode) return [];
        path.push(Array.prototype.indexOf.call(node.parentNode.childNodes,node));
        node = node.parentNode;
      }
      return path.reverse();
    }
    function resolve(path) {
      if (!Array.isArray(path)) return null;
      return path.reduce(function(n,i){return n && n.childNodes[i];},document.body);
    }
    function fingerprint(range) {
      var value = range.toString(), result = 0;
      for (var i=0;i<value.length;i++) result = (Math.imul(result,31)+value.charCodeAt(i))|0;
      return result;
    }
    function rangeOf(mark) {
      try {
        var range = new Range();
        range.setStart(resolve(mark[1]),mark[2]);
        range.setEnd(resolve(mark[3]),mark[4]);
        if(!range.collapsed && fingerprint(range) === mark[5]) return range;
      } catch {}
      return null;
    }
    function position() {
      var span = document.scrollingElement.scrollHeight-innerHeight;
      var node = document.elementFromPoint(innerWidth/2,Math.round(innerHeight/4));
      if (!node || inHost(node)) node = document.body;
      node = node.closest('p,li,figure,pre,table,section,h1,h2,h3,.lab') || document.body;
      return [0,pathOf(node),Math.round(node.getBoundingClientRect().top),span>0?Math.max(0,Math.min(1,scrollY/span)):0];
    }
    function go(pos) {
      var node = resolve(pos[1]);
      var span = document.scrollingElement.scrollHeight-innerHeight;
      var y = node && node !== document.body && node.getClientRects().length ? scrollY + node.getBoundingClientRect().top - pos[2] : span*pos[3];
      window.scrollTo({top:pos[3]===0?0:pos[3]===1?span:y,behavior:'instant'});
    }

    var marks = [], port, active = false, moved = false, saveTimer;
    var saved = document.createElement('div');
    saved.className = 'plp-marks';
    var status = document.createElement('div');
    status.setAttribute('role','status');
    var list = document.createElement('div');
    var feedbackTimer;
    var add = control('',function(){
      closeReader();exitPicking();
      add.setAttribute('data-done','');
      add.querySelector('span').textContent='Added';
      clearTimeout(feedbackTimer);
      feedbackTimer=setTimeout(function(){
        add.removeAttribute('data-done');
        add.querySelector('span').textContent='Bookmark';
      },1500);
      var spot = position();
      if(marks.some(function(m){return !m[0] && Math.abs(m[3]-spot[3])<.0001;})) return;
      addMark(spot);
    });
    add.className='plp-add';
    iconButton(add,'Bookmark this spot','Bookmark','M6 3h12v18l-6-4-6 4z');
    dock.append(add,reader,launch);
    var title = document.createElement('strong');
    title.textContent='Bookmarks & highlights';
    var tip = document.createElement('div');
    tip.style.cssText = 'font-size:12px;color:#475569;margin-top:8px';
    tip.textContent = 'Select text to highlight it. Tap an equation to enlarge it.';
    saved.append(title,status,list,tip);
    tools.append(saved);
    function renderMarks() {
      list.replaceChildren();
      if (!marks.length) list.textContent='No saved passages yet.';
      var ranges = [];
      marks.forEach(function(mark,i){
        var range = mark[0] && rangeOf(mark);
        var label;
        if(mark[0]) {
          if(range) ranges.push(range);
          label = range ? cap(normalize(readText(elementOf(range.commonAncestorContainer),120,range)),72) : 'Highlight unavailable — text changed';
        } else {
          var anchor = resolve(mark[1]);
          var section = anchor && anchor.closest('section,article');
          var heading = section && section.querySelector('h1,h2,h3');
          label = Math.round(mark[3]*100)+'% · '+(heading?cap(normalize(readText(heading,65)),56):'Bookmark');
        }
        var item = document.createElement('div'); item.className = 'plp-row';
        var visit = control(label,function(){
          closeReader();
          if(!range) {go(mark);return;}
          var parent = elementOf(range.startContainer);
          while(parent){if(parent.tagName==='DETAILS')parent.open=true;parent=parent.parentElement;}
          window.scrollBy({top:range.getBoundingClientRect().top-innerHeight/3,behavior:'instant'});
        });
        if (mark[0]) {visit.style.background='#ffe28a';visit.disabled=!range;}
        var remove = control('×',function(){marks.splice(i,1);commit();});
        remove.setAttribute('aria-label','Remove '+label);
        item.append(visit,remove);list.append(item);
      });
      if(window.CSS && window.CSS.highlights) window.CSS.highlights.set('plp-saved',new Highlight(...ranges));
      add.disabled = marks.length>=100;
    }
    renderMarks();
    function sendState(kind,value){
      if(port) port.postMessage({kind:kind,value:JSON.stringify(value)});
    }
    function commit(){renderMarks();if(active)sendState('marks',marks);}
    function addMark(mark){
      if(marks.length>=100){status.textContent='Remove a saved item first (100 maximum).';return;}
      marks.push(mark);commit();
    }
    var paint = control('Highlight',function(){
      var sel = getSelection();
      if(!sel.rangeCount || sel.isCollapsed) return;
      var r = sel.getRangeAt(0);
      if(!document.body.contains(r.commonAncestorContainer) || inHost(r.startContainer) || inHost(r.endContainer)) return;
      addMark([1,pathOf(r.startContainer),r.startOffset,pathOf(r.endContainer),r.endOffset,fingerprint(r)]);
      sel.removeAllRanges();hidePill();
    });
    paint.className = 'plp-pill plp-save';
    paint.addEventListener('mousedown',function(e){e.preventDefault();});
    host.append(paint);

    function storePosition(){
      clearTimeout(saveTimer);
      if(active && moved) sendState('position',position());
    }
    window.addEventListener('scroll',function(){
      moved=true;
      clearTimeout(saveTimer);
      saveTimer=setTimeout(storePosition,180);
    },{passive:true});
    window.addEventListener('pagehide',storePosition);
    document.addEventListener('visibilitychange',function(){if(document.hidden)storePosition();});
    if(parent!==window){
      var channel = new MessageChannel();
      port = channel.port1;
      port.onmessage = function(e){
        if(e.data.error){status.textContent='Browser storage unavailable. Changes may not persist.';return;}
        function restore(){
          try{
            var changed = marks.length > 0;
            var prior = JSON.parse(e.data.marks || '[]');
            marks = prior.filter(Array.isArray).concat(marks).slice(0,100);
            renderMarks();
            if(changed)sendState('marks',marks);
            var last = JSON.parse(e.data.position || 'null');
            if(last && !location.hash && !moved && !scrollY)go(last);
          }catch{status.textContent='Could not restore saved reading data.';}
          active=true;
          if(moved)storePosition();
        }
        function loaded(){document.fonts.ready.then(restore);}
        if(document.readyState==='complete')loaded();else window.addEventListener('load',loaded,{once:true});
      };
      var path = decodeURIComponent(location.pathname).split('${PROJECT_ROOT}')[1];
      parent.postMessage({source:SOURCE,kind:'reader',path:path},'*',[channel.port2]);
    }
`;
