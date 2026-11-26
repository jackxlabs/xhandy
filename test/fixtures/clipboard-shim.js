// Test only: added to the e2e's disposable copy of the extension (test/e2e.mjs), never to the real manifest or package.
// Content scripts share one isolated world, so this is the only way a test can change what Xhandy's content script sees
// of the Clipboard API (the page's own JavaScript can't reach it). The e2e sets <html data-e2e-clipboard="..."> to any of:
//   reject   navigator.clipboard.writeText rejects, as when a page or the browser refuses the write
//   missing  navigator.clipboard is undefined
//   nocopy   document.execCommand('copy') fails
// Every write that goes through is recorded in <html data-e2e-copied> (the text), so the e2e can check it exactly.
(() => {
  const modes = () => (document.documentElement.dataset.e2eClipboard || '').split(/\s+/);
  const clipboard = Object.getOwnPropertyDescriptor(Navigator.prototype, 'clipboard');
  Object.defineProperty(Navigator.prototype, 'clipboard', { configurable: true, get() { return modes().includes('missing') ? undefined : clipboard.get.call(this); } });
  const write = Clipboard.prototype.writeText;
  Clipboard.prototype.writeText = function (text) {
    if (modes().includes('reject')) return Promise.reject(new DOMException('Write permission denied.', 'NotAllowedError'));
    return write.call(this, text).then(() => { document.documentElement.dataset.e2eCopied = text; });
  };
  const exec = Document.prototype.execCommand;
  Document.prototype.execCommand = function (name, ...rest) {
    if (name === 'copy' && modes().includes('nocopy')) return false;
    const done = exec.call(this, name, ...rest);
    const field = document.activeElement;
    if (name === 'copy' && done) document.documentElement.dataset.e2eCopied = field?.tagName === 'TEXTAREA' ? field.value.slice(field.selectionStart, field.selectionEnd) : String(getSelection());
    return done;
  };
})();
