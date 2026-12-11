// Module startup can fail before the page has a chance to show its own error.
setTimeout(() => {
    const label = document.querySelector('.bcc-loading--page [data-loading-label]');
    if (!label) return;
    label.removeAttribute('data-loading-label');
    label.dataset.loadingNotice = '';
    label.closest('[role="status"]').removeAttribute('aria-label');
    label.textContent = location.protocol === 'file:'
        ? 'Open this page through BCC Hosting or a local web server.'
        : 'This page is taking longer than expected. Check your connection or refresh to try again.';
}, 8000);
