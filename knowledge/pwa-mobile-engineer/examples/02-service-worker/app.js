// Example 2 page script: register the SW and run the user-confirmed update flow.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', async () => {
    const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    let userAskedReload = false;
    const banner = document.getElementById('update');
    const showUpdate = (worker) => {
      banner.hidden = false;
      document.getElementById('reload').onclick = () => {
        userAskedReload = true;
        worker.postMessage({ type: 'SKIP_WAITING' });
      };
    };
    if (reg.waiting && navigator.serviceWorker.controller) showUpdate(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const nw = reg.installing;
      nw.addEventListener('statechange', () => {
        // "installed" with an existing controller = an update is waiting
        if (nw.state === 'installed' && navigator.serviceWorker.controller) showUpdate(nw);
      });
    });
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloaded || !userAskedReload) return; // first-install claim: don't reload
      reloaded = true;
      location.reload();
    });
  });
}
