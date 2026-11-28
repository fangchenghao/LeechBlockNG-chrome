// Run with node --test. The browser case uses the same setup as content-lifecycle.cjs.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");

const extension = path.resolve(__dirname, "..");
const lifecycle = fs.readFileSync(path.join(extension, "worker-lifecycle.js"), "utf8");

test("concurrent starts share one ticker, a failed start can retry, and other errors stay visible", async () => {
	const url = "chrome-extension://test/ticker.html";
	let clients = [{ url: "chrome-extension://test/options.html" }];
	let opens = 0;
	let failure = new Error("No SW");
	const chrome = { runtime: { getURL: () => url }, offscreen: {
		Reason: { WORKERS: "WORKERS" },
		async createDocument() {
			opens++;
			if (failure) throw failure;
			clients.push({ url });
		}
	} };
	// Exercise the original Chrome 109–115 client lookup as well.
	const create = vm.runInNewContext(lifecycle + "\ncreateTicker", {
		chrome, self: { clients: { matchAll: async () => clients } }
	});
	await assert.rejects(create(), failure);
	failure = null;
	await Promise.all([create(), create(), create()]);
	await create();
	assert.equal(opens, 2);
	clients = [];
	failure = new Error("Offscreen permission missing");
	await assert.rejects(create(), failure);
});

test("native reconnect handles shutdown during permission lookup or alarm creation and can reconnect", async () => {
	function event() {
		const listeners = [];
		return { addListener: listener => listeners.push(listener), fire: value => listeners.forEach(fn => fn(value)) };
	}
	const errors = [], alarms = [], ports = [];
	const stopped = new Error("No SW");
	let permissionError = stopped, alarmError, permitted = true, checks = 0;
	const chrome = {
		extension: { inIncognitoContext: false },
		permissions: { onAdded: event(), onRemoved: event(), async contains() {
			checks++;
			if (permissionError) throw permissionError;
			return permitted;
		} },
		alarms: { onAlarm: event(), async create(name) {
			if (alarmError) throw alarmError;
			alarms.push(name);
		}, clear: async () => true },
		storage: { local: { get: async () => ({ agentProfileId: "0123456789abcdef" }) } },
		webNavigation: { onCommitted: event(), onHistoryStateUpdated: event() },
		runtime: { onMessage: event(), sendMessage: async () => {}, connectNative() {
			const port = { onMessage: event(), onDisconnect: event(), postMessage() {}, disconnect() {} };
			ports.push(port);
			return port;
		} }
	};
	const agent = fs.readFileSync(path.join(extension, "agent-rules.js"), "utf8");
	vm.runInNewContext(lifecycle + "\n" + agent, { chrome, console: { error: (_, e) => errors.push(e) } });
	const settle = () => new Promise(resolve => setImmediate(resolve));
	await settle();
	assert.equal(checks, 1);
	assert.equal(ports.length, 0);
	permissionError = undefined;
	const alarm = { name: "agent-native-retry" };
	for (const failure of ["permission", "alarm", "unexpected", "offline"]) {
		chrome.alarms.onAlarm.fire(alarm);
		await settle();
		if (failure === "permission") permissionError = stopped;
		if (failure === "alarm") alarmError = stopped;
		if (failure === "unexpected") alarmError = new Error("Alarm quota exceeded");
		ports.at(-1).onDisconnect.fire();
		await settle();
		permissionError = alarmError = undefined;
	}
	assert.equal(ports.length, 4);
	assert.deepEqual(alarms, [alarm.name]);
	assert.deepEqual(errors.map(e => e.message), ["Alarm quota exceeded"]);
	permitted = false;
	chrome.permissions.onRemoved.fire({ permissions: ["nativeMessaging"] });
	chrome.alarms.onAlarm.fire(alarm);
	await settle();
	assert.equal(ports.length, 4);
});

test("a restarted worker reuses its ticker and restores a lost ticker with the saved settings", async t => {
	const { chromium } = require("playwright-core");
	const profile = fs.mkdtempSync(path.join(os.tmpdir(), "lb-worker-"));
	const context = await chromium.launchPersistentContext(profile, {
		executablePath: process.env.LEECHBLOCK_TEST_CHROME, headless: true,
		ignoreDefaultArgs: ["--disable-extensions"], args: ["--enable-unsafe-extension-debugging"]
	});
	t.after(async () => {
		try { await context.close(); } finally { fs.rmSync(profile, { recursive: true, force: true }); }
	});
	context.setDefaultTimeout(12000);
	const cdp = await context.browser().newBrowserCDPSession();
	const { id } = await cdp.send("Extensions.loadUnpacked", { path: extension });
	const options = await context.newPage();
	await options.goto("chrome-extension://" + id + "/options.html");
	const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker");
	const monitor = await context.newCDPSession(options);
	const errors = [];
	monitor.on("ServiceWorker.workerErrorReported", ({ errorMessage }) => errors.push(errorMessage.errorMessage));
	await monitor.send("ServiceWorker.enable");
	await options.evaluate(() => {
		window.lastInterval = 0;
		window.ticks = 0;
		chrome.runtime.onMessage.addListener(message => {
			if (message.type === "ticker") window.lastInterval = message.tickerSecs;
			if (message.type === "tick") window.ticks++;
		});
	});
	const host = "video.worker-lifecycle.test";
	await worker.evaluate(async host => {
		await chrome.storage.local.set({
			sites1: host, blockRE1: getRegExpSites(host, false).block,
			times1: ALL_DAY_TIMES, days1: Array(7).fill(true), processTabsSecs: "2"
		});
		retrieveOptions(true);
	}, host);
	await options.waitForFunction(() => window.lastInterval === 2 && window.ticks > 0);
	const tickerIds = () => options.evaluate(async () =>
		(await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] })).map(doc => doc.documentId));
	const original = await tickerIds();
	assert.equal(original.length, 1);
	await worker.evaluate(() => Promise.all([createTicker(), createTicker()]));
	const { targetInfos } = await cdp.send("Target.getTargets");
	const target = targetInfos.find(info => info.type === "service_worker" && info.url === worker.url());
	await options.evaluate(() => { window.lastInterval = 0; });
	await cdp.send("Target.closeTarget", { targetId: target.targetId });
	await options.waitForFunction(() => window.lastInterval === 2);
	assert.deepEqual(await tickerIds(), original);

	await options.evaluate(async () => {
		await chrome.offscreen.closeDocument();
		window.ticks = window.lastInterval = 0;
		await chrome.alarms.create("Alarm1", { when: Date.now() + 100 });
	});
	await options.waitForFunction(() => window.lastInterval === 2 && window.ticks > 0);
	const restored = await tickerIds();
	assert.equal(restored.length, 1);
	assert.notEqual(restored[0], original[0]);
	const site = await context.newPage();
	await site.route("http://" + host + "/**", route => route.fulfill({ contentType: "text/html", body: "video fixture" }));
	await site.goto("http://" + host + "/watch").catch(error => {
		if (!error.message.includes("ERR_ABORTED")) throw error;
	});
	await site.locator("#lbBlockedURL").filter({ hasText: host }).waitFor();
	assert.equal(new URL(site.url()).hostname, id);
	assert.deepEqual(errors, []);
});
