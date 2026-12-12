// Example 2 offline page script: external, so the CSP keeps script-src 'self' with no inline code.
document.getElementById('retry').addEventListener('click', () => location.reload());
window.addEventListener('online', () => location.reload());
