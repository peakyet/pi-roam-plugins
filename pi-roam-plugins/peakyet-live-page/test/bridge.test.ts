import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { bundleAssets } from "../assets.ts";
import { BRIDGE_SCRIPT } from "../bridge.ts";
import { PROJECT_ROOT } from "../own.ts";
import { fitPane } from "../pane.ts";
import { connectReader } from "../reader-store.ts";

function checkPage(content: string) {
	const dir = mkdtempSync(join(tmpdir(), "live-page-"));
	try {
		const file = join(dir, "page.html");
		writeFileSync(file, content);
		const html = execFileSync(
			process.env.CHROMIUM_BIN ??
				(existsSync("/usr/bin/google-chrome-stable") ? "google-chrome-stable" : "google-chrome"),
			[
				"--headless",
				"--disable-gpu",
				// Keep the generated srcdoc fixture on the same virtual clock as --dump-dom.
				"--disable-features=IsolateSandboxedIframes",
				`--user-data-dir=${dir}/profile`,
				"--virtual-time-budget=10000",
				"--dump-dom",
				pathToFileURL(file).href,
			],
			{ encoding: "utf8", timeout: 20000, stdio: ["ignore", "pipe", "pipe"] },
		);
		assert.equal(html.match(/<title>(.*?)<\/title>/)?.[1], "passed");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

test("reader controls and math questions in Chrome", () => {
	checkPage(`<!doctype html><script>${BRIDGE_SCRIPT}</script>
<style>h1{height:1500px}section{height:1800px}</style>
<h1>Introduction</h1><section><h2>Example</h2><p>Find <span class="katex"><annotation>x^2</annotation><b>glyphs</b></span> here.</p><p hidden>secret</p></section>
<script>
const $=s=>document.querySelector(s);
const check=(ok,label)=>{if(!ok)throw Error(label)};
window.onerror=msg=>document.title=msg;
addEventListener('load',()=>{
 const math=$('.katex');
 let writes=0;
 new MutationObserver(()=>writes++).observe(math,{subtree:true,childList:true});
 const jump=$('.plp-dock select');
 check(jump.offsetWidth>0 && $('.plp-add').offsetWidth>0 && !$('.plp-tools').offsetWidth,'direct controls');
 jump.dispatchEvent(new PointerEvent("pointerdown"));
 check(jump.options.length===4,'headings');
 $('[aria-label="Zoom in"]').click();
 check(document.body.style.zoom==='1.1','zoom');
 $('[title="Reset zoom"]').click();
 jump.value='1';jump.dispatchEvent(new Event('change'));
 check(scrollY>1000,'navigation');
 let asks=0;
 addEventListener('message',e=>{
 const a=e.data.ask;
 check(a.snapshot.includes('Find '+String.fromCharCode(92)+'(x^2'+String.fromCharCode(92)+') here.'),'TeX: '+a.snapshot);
 check(!a.snapshot.includes('glyphs')&&!a.snapshot.includes('secret')&&!writes,'snapshot');
 if(++asks===1){
 check(a.askKind==='area','area');
 const r=new Range();r.setStart($('p').firstChild,2);r.setEnd($('p').lastChild,3);
 getSelection().addRange(r);
 document.dispatchEvent(new Event("selectionchange"));
 setTimeout(()=>{
 check($('.plp-pill').style.display==='block','selection');
 $('.plp-pill').click();send();
 },250);
 }else{
 check(a.askKind==='text'&&a.quote.startsWith('nd ')&&a.quote.endsWith(' he'),'partial quote: '+a.quote);
 document.title='passed';
 }
 });
 function send(){$('textarea').value='Why?';$('.plp-send').click()}
 $('.plp-launch').click();$('b').click();send();
});
</script>`);
});
test("sandboxed reader magnifies, saves, reopens and removes marks", () => {
	const lesson = `<!doctype html><script>${BRIDGE_SCRIPT.replace("decodeURIComponent(location.pathname)", "'/home/chun/work/peakyet/lesson.html'")}</script>
 <style>h1{height:1200px}section{height:1800px}</style>
 <h1>Intro</h1><section><h2>Section</h2><p>Consider <span class="katex"><b>xyz</b></span> here.</p></section>
 <script>
 const $=s=>document.querySelector(s);
 const check=(ok,label)=>{if(!ok)throw Error(label)};
 window.onerror=msg=>parent.postMessage(msg,'*');
 addEventListener('load',()=>setTimeout(()=>{
 if(window.name==='first'){
   const width=$('b').getBoundingClientRect().width;
   $('b').click();
   check($('dialog').open && $('dialog b').getBoundingClientRect().width>width*1.8,'lens');
   $('[aria-label="Enlarge equation"]').click();
   check($('dialog b').getBoundingClientRect().width>width*2.3,'zoom lens');
   $('dialog').close();
   scrollTo(0,1200);window.dispatchEvent(new Event('scroll'));
   $('.plp-add').click();
   const r=new Range();r.selectNodeContents($('p').firstChild);getSelection().addRange(r);
   $('.plp-save').click();
   check(CSS.highlights.get('plp-saved').size===1,'paint');
   setTimeout(()=>parent.postMessage('reopen','*'),400);
 }else{
   check(Math.abs(scrollY-1200)<3,'restore '+scrollY);
   check(CSS.highlights.get('plp-saved').size===1,'restore highlight');
   $('.plp-reader').click();
   check($('.plp-marks').innerText.includes('Consider'),'saved list');
   scrollTo(0,0);$('.plp-marks .plp-row button').click();
   check(Math.abs(scrollY-1200)<3,'bookmark');
   $('.plp-reader').click();
   $('.plp-marks button[aria-label]').click();$('.plp-marks button[aria-label]').click();
   check(!CSS.highlights.get('plp-saved').size,'remove');
   setTimeout(()=>parent.postMessage('done','*'),100);
 }
 },200));
 </script>`;
	checkPage(`<!doctype html><body><script>
 const connect=${connectReader.toString()};
 const openLesson=name=>{
 const frame=document.createElement('iframe');frame.name=name;frame.width='640';frame.height='500';frame.sandbox='allow-scripts';
 frame.srcdoc=${JSON.stringify(lesson).replaceAll("</script>", "<\\/script>")};document.body.replaceChildren(frame);
 };
 window.onerror=msg=>document.title=msg;
 addEventListener('message',e=>{
 if(e.data.kind==='reader')connect(e.ports[0],'test',e.data.path);
 else if(e.data==='reopen')openLesson('second');
 else if(e.data==='done')document.title=localStorage.getItem('peakyet.reader.v1:test:/lesson.html:marks')==='[]'?'passed':'not removed';
 else document.title=e.data;
 });openLesson('first');
 </script>`);
});

test("sandboxed lesson loads sibling CSS and deferred JS without downloading files from the frame", async () => {
	const files = new Map([
		[`${PROJECT_ROOT}/shared/lesson.css`, "body { color: rgb(15, 30, 45) }"],
		[`${PROJECT_ROOT}/topic/demo.js`, `document.querySelector('output').textContent='drawn'`],
	]);
	const page = await bundleAssets(
		`<!doctype html>
 <meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src data:;script-src 'unsafe-inline' data:">
 <link href='../shared/lesson.css?v=1' rel="stylesheet">
 <script defer src="./demo.js"></script>
 <output></output>
 <script>onload=()=>parent.postMessage(document.querySelector('output').textContent==='drawn' && getComputedStyle(document.body).color==='rgb(15, 30, 45)'?'passed':'asset failure','*')</script>`,
		`${PROJECT_ROOT}/topic/demo.html`,
		async (path) => Buffer.from(files.get(path) ?? ""),
	);
	checkPage(`<!doctype html><body><script>onmessage=e=>document.title=e.data;
 const frame=document.createElement('iframe');frame.sandbox='allow-scripts';
 frame.srcdoc=${JSON.stringify(page).replaceAll("</script>", "<\\/script>")};document.body.append(frame);</script>`);
});

test("leaves CDN URLs, inline content and paths outside the project alone", async () => {
	const html = `<script defer src="https://unpkg.com/katex@latest/dist/katex.min.js"></script>
 <script>const markup='<link rel="stylesheet" href="demo.css">';</script>
 <!-- <script src="missing.js"></script> -->
 <script src="../elsewhere.js"></script>`;
	assert.equal(
		await bundleAssets(html, `${PROJECT_ROOT}/demo.html`, async () => assert.fail("unexpected file read")),
		html,
	);
});

test("hidden preview gets a non-zero fallback and fills the measured pane despite nested wrappers", () => {
	checkPage(`<!doctype html><div data-files-shown="live" style="height:510px;overflow:auto;display:none"><div><div>
 <div id="live" style="position:relative;height:70vh"><iframe style="position:absolute;height:100%;border:0"></iframe></div>
 </div></div></div><script>
 const fit=${fitPane.toString()};
 const pane=document.querySelector('[data-files-shown]');
 const frame=document.querySelector('iframe');
 const live=document.querySelector('#live');
 const cleanup=fit(live);
 pane.style.display='block';
 if(!frame.clientHeight)throw Error('blank before measurement');
 cleanup();
 for(const height of [510,250,670]){
 pane.style.height=height+'px';
 const stop=fit(live);
 if(frame.clientHeight!==height)throw Error('wrong height');
 stop();
 }
 document.title='passed';
 </script>`);
});
