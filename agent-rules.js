/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

(() => {
	const host = "cn.leechblock.agent";
	const permission = { permissions: ["nativeMessaging"] };
	const ruleId = 730001;
	const retryAlarm = "agent-native-retry";
	const dnr = chrome.declarativeNetRequest;
	let port = null;
	let connecting = false;
	let ready = false;
	let profile = "";
	let domainCache;

	function domainName(input) {
		if (typeof input !== "string" || input.length > 255 ||
				/[\s/:@\\%?#*\[\]\u0000-\u001f\u007f]/u.test(input)) {
			throw Error("Enter a domain name without a URL, path or wildcard.");
		}
		let domain = new URL("https://" + input).hostname.toLowerCase().replace(/\.$/, "");
		let labels = domain.split(".");
		if (domain.length > 253 || labels.length < 2 || /^\d+$/.test(labels.at(-1)) ||
				!labels.every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) {
			throw Error("Invalid domain name.");
		}
		return domain;
	}

	function matches(hostname, domain) {
		return hostname === domain || hostname.endsWith("." + domain);
	}

	function informOptions() {
		chrome.runtime.sendMessage({ type: "agent-list-changed" }).catch(() => {});
	}

	async function readDomains() {
		let rules = await dnr.getDynamicRules();
		return rules.find(rule => rule.id === ruleId)?.condition.requestDomains || [];
	}

	// Serialize the actual read-modify-write, including requests from the options page.
	function run(request, sourcePort) {
		return navigator.locks.request("leechblock-agent-domains", async () => {
			if (sourcePort && (sourcePort !== port || !ready ||
					!await chrome.permissions.contains(permission))) {
				throw Error("The local CLI is disconnected.");
			}
			let domains = await readDomains();
			switch (request.op) {
				case "status":
					return { version: chrome.runtime.getManifest().version, profile, connected: ready,
						count: domains.length };
				case "list":
					return { domains };
				case "check": {
					let domain = domainName(request.domain);
					let matched = domains.filter(entry => matches(domain, entry));
					return { domain, blockedByAgent: matched.length > 0, matched };
				}
				case "block":
				case "unblock":
					break;
				default:
					throw Error("Unknown LeechBlock command.");
			}
			if (!Array.isArray(request.domains) || !request.domains.length ||
					request.domains.length > 100 || typeof request.dryRun !== "boolean") {
				throw Error("Specify 1 to 100 domains and a boolean dryRun.");
			}
			let input = [...new Set(request.domains.map(domainName))];
			let adding = request.op === "block";
			let changed = input.filter(domain => domains.includes(domain) !== adding);
			let next = adding ? [...domains, ...changed] : domains.filter(domain => !changed.includes(domain));
			if (next.length > 500) throw Error("The all-day list supports up to 500 domains.");
			if (changed.length && !request.dryRun) {
				let addRules = next.length ? [{
					id: ruleId, priority: 1,
					action: { type: "redirect", redirect: { extensionPath: "/agent-blocked.html" } },
					condition: { requestDomains: next.sort(), regexFilter: "^https?://", resourceTypes: ["main_frame"] }
				}] : [];
				await dnr.updateDynamicRules({ removeRuleIds: [ruleId], addRules });
				domainCache = Promise.resolve(next);
				informOptions();
				if (adding) await redirectOpenTabs(changed).catch(() => {});
			}
			return { changed, count: next.length, dryRun: request.dryRun };
		});
	}

	async function redirectOpenTabs(domains) {
		let tabs = await chrome.tabs.query({ url: ["https://*/*", "http://*/*"] });
		await Promise.allSettled(tabs.filter(tab => {
			let hostname = new URL(tab.url).hostname.toLowerCase().replace(/\.$/, "");
			return domains.some(domain => matches(hostname, domain));
		}).map(tab => redirectIfCurrent(tab.id, tab.url)));
	}

	async function redirectIfCurrent(id, expectedURL) {
		let tab = await chrome.tabs.get(id);
		if (tab.url === expectedURL && (!tab.pendingUrl || tab.pendingUrl === expectedURL)) {
			await chrome.tabs.update(id, { url: chrome.runtime.getURL("agent-blocked.html") });
		}
	}

	// Restored documents and pages served entirely by a service worker can skip the network.
	async function checkDocument(event) {
		if (event.frameId !== 0) return;
		let domains;
		if (chrome.extension.inIncognitoContext) {
			domains = await readDomains();
		} else {
			domainCache ??= readDomains().catch(error => { domainCache = null; throw error; });
			domains = await domainCache;
		}
		if (!domains.length) return;
		let hostname = new URL(event.url).hostname.toLowerCase().replace(/\.$/, "");
		if (domains.some(domain => matches(hostname, domain))) {
			await redirectIfCurrent(event.tabId, event.url);
		}
	}

	function reply(request, sourcePort) {
		return run(request, sourcePort).then(
			result => ({ ok: true, result }),
			error => ({ ok: false, error: String(error.message || error) })
		);
	}

	async function connect() {
		if (port || connecting || chrome.extension.inIncognitoContext) return;
		connecting = true;
		try {
			if (!await chrome.permissions.contains(permission)) return;
			let stored = await chrome.storage.local.get("agentProfileId");
			profile = stored.agentProfileId;
			if (typeof profile !== "string" || !/^[a-f0-9]{16}$/.test(profile)) {
				profile = crypto.randomUUID().replace(/-/g, "").slice(0, 16);
				await chrome.storage.local.set({ agentProfileId: profile });
			}
			let connection = chrome.runtime.connectNative(host);
			connection.onMessage.addListener(async message => {
				if (connection !== port) return;
				if (message.ready === true) {
					ready = true;
					informOptions();
				} else if (Number.isSafeInteger(message.id) && message.request) {
					let response = await reply(message.request, connection);
					if (connection === port) connection.postMessage({ id: message.id, ...response });
				}
			});
			connection.onDisconnect.addListener(() => {
				void chrome.runtime.lastError;
				if (connection !== port) return;
				port = null;
				ready = false;
				informOptions();
				retry();
			});
			connection.postMessage({ protocol: 1, profile });
			port = connection;
		} catch (error) {
			if (!isStoppedWorker(error)) {
				reportWorkerError(error);
				await retry();
			}
		} finally {
			connecting = false;
		}
	}

	async function retry() {
		try {
			if (await chrome.permissions.contains(permission) && !port) {
				await chrome.alarms.create(retryAlarm, { delayInMinutes: 1 });
			}
		} catch (error) {
			reportWorkerError(error);
		}
	}

	chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
		if (message.type !== "agent-ui" || sender.id !== chrome.runtime.id ||
				sender.url?.split(/[?#]/)[0] !== chrome.runtime.getURL("options.html")) return;
		if (!["status", "list", "unblock"].includes(message.op) || chrome.extension.inIncognitoContext) return;
		reply(message, null).then(sendResponse);
		return true;
	});
	chrome.permissions.onAdded.addListener(change => {
		if (change.permissions?.includes("nativeMessaging")) connect();
	});
	chrome.permissions.onRemoved.addListener(change => {
		if (!change.permissions?.includes("nativeMessaging")) return;
		let previous = port;
		port = null;
		ready = false;
		previous?.disconnect();
		chrome.alarms.clear(retryAlarm).catch(reportWorkerError);
		informOptions();
	});
	chrome.alarms.onAlarm.addListener(alarm => { if (alarm.name === retryAlarm) connect(); });
	const webPages = { url: [{ schemes: ["http", "https"] }] };
	const onDocument = event => checkDocument(event).catch(() => {});
	chrome.webNavigation.onCommitted.addListener(onDocument, webPages);
	chrome.webNavigation.onHistoryStateUpdated.addListener(onDocument, webPages);
	connect();
})();
