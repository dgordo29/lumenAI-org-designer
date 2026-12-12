// External on purpose: CSP script-src 'self' allows no inline code.
document.getElementById('retry').addEventListener('click', () => location.reload());
window.addEventListener('online', () => location.reload());
