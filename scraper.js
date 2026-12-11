// NYC Bike Wrapped: reads your Citi Bike ride history and hands it to your Wrapped.
// Run it on https://account.citibikenyc.com/ride-history (bookmark or console).
// It only reads the page. Card numbers are dropped. Nothing is sent anywhere
// except to the Wrapped tab it opens (or a file it downloads).
(async () => {
  const HOME = '__HOME__'; // filled in by the Wrapped page
  if (!/citibikenyc\.com$/.test(location.hostname)) {
    if (confirm('Open your Citi Bike ride history first, log in, then click this bookmark again. Go there now?')) location.href = 'https://account.citibikenyc.com/ride-history';
    return;
  }
  if (window.__bwRunning) return; window.__bwRunning = true;
  const out = /^https?:/.test(HOME) ? window.open(HOME + '#receive', 'bikewrapped') : null;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const count = (s, sub) => s.split(sub).length - 1;

  // progress box
  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;z-index:2147483647;right:16px;bottom:16px;max-width:340px;padding:16px 18px;border-radius:14px;background:#06123d;color:#fff;font:600 15px/1.4 system-ui,sans-serif;box-shadow:0 8px 30px #0006';
  document.body.appendChild(box);
  const say = (t) => { box.textContent = '🚲 ' + t; };

  function findCards() {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const anchors = [];
    while (walker.nextNode()) {
      const el = walker.currentNode.parentElement;
      if (!walker.currentNode.nodeValue.includes('Duration')) continue;
      if (!el || el.closest('script,style,noscript') || box.contains(el) || !el.getClientRects().length) continue;
      anchors.push(el);
    }
    const cards = [], pairs = [];
    for (const a of anchors) {
      let el = a;
      while (el.parentElement && el.parentElement !== document.body && count(el.parentElement.textContent || '', 'Duration:') <= 1) el = el.parentElement;
      if (!cards.includes(el)) { cards.push(el); pairs.push({ card: el, anchor: a }); }
    }
    return pairs;
  }
  const isOpen = (card) => /Ended at|Total/.test(card.innerText);

  // 1. load every ride: scroll down and press any "load more" button until nothing new appears
  say('Loading all your rides…');
  let n = findCards().length, still = 0;
  for (let i = 0; i < 300 && still < 4; i++) {
    // the "Show more" control: a button, link, or any small element with that label
    const more = [...document.querySelectorAll('button,a,[role=button],div,span,p')].reverse().find((b) => /^(show|load|see|view) more( rides| trips)?$|^more rides$/i.test((b.innerText || '').trim()) && b.getClientRects().length && !b.disabled && !box.contains(b));
    if (more) more.click();
    window.scrollTo(0, document.documentElement.scrollHeight);
    document.querySelectorAll('*').forEach((el) => { if (el.scrollHeight > el.clientHeight + 50 && /(auto|scroll)/.test(getComputedStyle(el).overflowY)) el.scrollTop = el.scrollHeight; });
    await sleep(more ? 1500 : 700);
    const m = findCards().length;
    still = m > n ? 0 : still + (more ? 0.25 : 1); n = m; // with a Show more button on screen, keep trying longer
    say(`Loading all your rides… ${n} so far`);
  }
  window.scrollTo(0, 0);
  if (!n) { say("Couldn't find any rides on this page. Are you logged in, on the ride history page?"); window.__bwRunning = false; return; }

  // 2. open each ride and read it
  async function waitOpen(i, ms) {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      let c = all[i] && all[i].card;
      if (!c || !c.isConnected) { all = findCards(); c = all[i] && all[i].card; }
      if (c && isOpen(c)) return c;
      await sleep(80);
    }
    return null;
  }
  const rides = [];
  let all = findCards();
  for (let i = 0; i < n; i++) {
    if (!all[i] || !all[i].card.isConnected) all = findCards();
    const pair = all[i]; if (!pair) break;
    let { card, anchor } = pair, opened = isOpen(card) ? card : null;
    if (!opened) {
      // try the toggle that worked last time first, then the likely ones
      const cand = [...card.querySelectorAll('[aria-expanded], button, [role="button"]'), anchor, ...card.querySelectorAll('svg')]
        .map((t) => t.closest('button,[role=button]') || t).filter((t, k, a) => a.indexOf(t) === k);
      if (window.__bwHow != null && cand[window.__bwHow]) cand.unshift(cand.splice(window.__bwHow, 1)[0]);
      for (const t of cand) {
        t.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        opened = await waitOpen(i, 1500);
        if (opened) { window.__bwHow = [...card.querySelectorAll('[aria-expanded], button, [role="button"]'), anchor, ...card.querySelectorAll('svg')].map((x) => x.closest('button,[role=button]') || x).filter((x, k, a) => a.indexOf(x) === k).indexOf(t); break; }
      }
    }
    const text = (opened || pair.card).innerText.split('\n').map((l) => l.trim()).filter(Boolean)
      .filter((l) => !/card ending in/i.test(l)).join('\n');
    rides.push({ index: i, expanded: !!opened, text });
    say(`Reading ride ${i + 1} of ${n}…`);
    await sleep(20);
  }

  // 3. hand them over: to the Wrapped tab if it opened, else as a file
  const download = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(rides)], { type: 'application/json' }));
    a.download = 'citibike-rides.json'; a.click();
  };
  let acked = false;
  window.addEventListener('message', (e) => { if (e.data && e.data.type === 'bw-ack') acked = true; });
  if (out && !out.closed) {
    const target = new URL(HOME).origin;
    for (let i = 0; i < 40 && !acked; i++) { try { out.postMessage({ type: 'bw-rides', rides }, target); } catch (e) {} await sleep(500); }
  }
  if (acked) { say(`Done! ${rides.length} rides sent to your Wrapped tab.`); try { out.focus(); } catch (e) {} }
  else { download(); say(`Saved ${rides.length} rides as citibike-rides.json. Drop that file on the Wrapped page.`); }
  window.__bwRunning = false;
})();
