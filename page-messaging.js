/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

const pageLifetime = new AbortController();

async function sendPageMessage(message) {
	if (pageLifetime.signal.aborted) return;

	try {
		if (chrome.runtime?.id) {
			return await chrome.runtime.sendMessage(message);
		}
	} catch (error) {
		if (error?.message !== "Extension context invalidated.") throw error;
	}

	// An open document can outlive the extension instance that injected its script.
	pageLifetime.abort();
}
