/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Chromium rejects API requests from a worker it has already stopped.
function isStoppedWorker(error) {
	return error?.message === "No SW";
}

function reportWorkerError(error) {
	if (!isStoppedWorker(error)) console.error("[LBNG]", error);
}

let tickerCreation;

function createTicker() {
	if (!tickerCreation) {
		tickerCreation = openTickerIfMissing().finally(() => { tickerCreation = undefined; });
	}
	return tickerCreation;
}

async function hasTicker(url) {
	if (chrome.runtime.getContexts) {
		const contexts = await chrome.runtime.getContexts({
			contextTypes: ["OFFSCREEN_DOCUMENT"], documentUrls: [url],
			incognito: chrome.extension.inIncognitoContext
		});
		return contexts.length > 0;
	}
	// Chrome 109–115 supports offscreen documents but not runtime.getContexts.
	const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
	return windows.some(client => client.url === url);
}

async function openTickerIfMissing() {
	const url = chrome.runtime.getURL("ticker.html");
	if (await hasTicker(url)) return;
	try {
		await chrome.offscreen.createDocument({
			url, reasons: [chrome.offscreen.Reason.WORKERS],
			justification: "Ticker needs to run in offscreen document"
		});
	} catch (error) {
		// The previous worker may have finished creating the ticker during startup.
		if (error?.message !== "Only a single offscreen document may be created." || !await hasTicker(url)) {
			throw error;
		}
	}
}
