// A Click'n'Load form posted into a tab lands here. In the site's own tab, go back to the site; a
// tab opened just for the form has nothing to go back to and closes. Decided here because only
// this page knows for sure: the background sees the tab at varying points of the navigation.
if (history.length > 1) history.back()
else chrome.tabs.getCurrent().then((tab) => chrome.tabs.remove(tab.id))
