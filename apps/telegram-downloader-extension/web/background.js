import { pilotClient } from '../web.mjs';
chrome.action.onClicked.addListener(async tab => {
  if (!pilotClient(tab.url)) {
    await chrome.action.setBadgeText({tabId:tab.id,text:"TG?"});
    return;
  }
  await chrome.sidePanel.setOptions({tabId:tab.id,path:"index.html?tab="+tab.id,enabled:true});
  await chrome.sidePanel.open({tabId:tab.id});
});
