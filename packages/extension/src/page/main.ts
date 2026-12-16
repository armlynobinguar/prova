import { Capture } from './capture.ts';
import { PageChannel } from './channel.ts';
import { hookFetch } from './fetch.ts';
import { hookXhr } from './xhr.ts';

// Runs inside the page, before its own scripts, on the sites you allowed and nowhere else.
const channel = new PageChannel(document);
const hook = { capture: new Capture(channel), channel, base: () => document.baseURI };
hookFetch(window, hook);
hookXhr(XMLHttpRequest, hook);
