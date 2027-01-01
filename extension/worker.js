// An explicit toolbar or _execute_action invocation grants activeTab for THIS
// tab. The side panel is only a controller. Opening it never starts capture.
// An explicit toolbar or _execute_action invocation grants activeTab for THIS
// tab. The side panel is only a controller. Opening it never starts capture.
// A freshly opened panel may not have attached its runtime.onMessage listener
// yet when `open()` resolves; retry a few times while the message keeps
// reporting "Receiving end does not exist".
function notifyInvoked(windowId, attempt = 0) {
  chrome.runtime.sendMessage({ type: 'invoked', windowId }).catch(() => {
    if (attempt < 4) setTimeout(() => notifyInvoked(windowId, attempt + 1), 120);
  });
}
chrome.action.onClicked.addListener((tab) => {
  chrome.sidePanel
    .open({ windowId: tab.windowId })
    .then(() => notifyInvoked(tab.windowId))
    .catch(() => {});
});
