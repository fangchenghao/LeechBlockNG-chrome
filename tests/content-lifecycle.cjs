// The browser case uses the same Chrome for Testing setup as action-library.cjs.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");

const extension = path.resolve(__dirname, "..");

test("page messages preserve replies and retire only an invalid extension context", async () => {
	const source = await fs.readFile(path.join(extension, "page-messaging.js"), "utf8");
	const invalidated = new Error("Extension context invalidated.");
	for (const fail of ["missing ID", "synchronous throw", "rejected promise"]) {
		const runtime = { id: "extension", sendMessage: async message => message };
		const { sendPageMessage, signal } = vm.runInNewContext(
			source + "\n;({ sendPageMessage, signal: pageLifetime.signal })", { chrome: { runtime }, AbortController });
		const noReceiver = new Error("Could not establish connection. Receiving end does not exist.");
		runtime.sendMessage = async () => { throw noReceiver; };
		await assert.rejects(sendPageMessage("ping"), noReceiver);
		assert.equal(signal.aborted, false);
		runtime.sendMessage = async message => message;
		assert.equal(await sendPageMessage("reply"), "reply");

		if (fail === "missing ID") {
			delete runtime.id;
			runtime.sendMessage = () => assert.fail("An invalid runtime must not be called");
		} else if (fail === "synchronous throw") {
			runtime.sendMessage = () => { throw invalidated; };
		} else {
			runtime.sendMessage = () => Promise.reject(invalidated);
		}
		assert.equal(await sendPageMessage("focus"), undefined, fail);
		assert.equal(signal.aborted, true, fail);
		runtime.sendMessage = () => assert.fail("A retired script must stay silent");
		await sendPageMessage("blur");
	}
});

test("reloading with open tabs retires old listeners and restores blocking on navigation", async t => {
	const { chromium } = require("playwright-core");
	const profile = await fs.mkdtemp(path.join(os.tmpdir(), "lb-lifecycle-"));
	const context = await chromium.launchPersistentContext(profile, {
		executablePath: process.env.LEECHBLOCK_TEST_CHROME, headless: true,
		ignoreDefaultArgs: ["--disable-extensions"], args: ["--enable-unsafe-extension-debugging"]
	});
	t.after(async () => {
		try { await context.close(); } finally { await fs.rm(profile, { recursive: true, force: true }); }
	});
	context.setDefaultTimeout(10000);
	const cdp = await context.browser().newBrowserCDPSession();
	const { id } = await cdp.send("Extensions.loadUnpacked", { path: extension });
	const siteURL = "http://site.lifecycle.test/watch";
	const videoHost = "video.lifecycle.test";
	const optionsURL = "chrome-extension://" + id + "/options.html";
	const options = await context.newPage();
	await options.goto(optionsURL);
	await options.locator("#sites1").fill(videoHost);
	await options.locator("#allDay1").click();
	for (let day = 0; day < 7; day++) await options.locator("#day" + day + "1").check();
	await options.locator("#saveOptions").click();
	await options.waitForFunction(host => chrome.storage.local.get("sites1").then(data => data.sites1 === host), videoHost);

	await context.route("http://*.lifecycle.test/**", route => route.fulfill({
		contentType: "text/html",
		body: '<p id="lbBlockedURL"></p><input id="lbPasswordInput"><button id="lbPasswordSubmit">Submit</button>'
	}));
	const site = await context.newPage();
	const custom = await context.newPage();
	const errors = [];
	for (const page of [site, custom]) page.on("pageerror", error => errors.push(error.message));
	await site.goto(siteURL);
	await custom.goto("http://site.lifecycle.test/lb-custom?1&http://" + videoHost + "/");
	await custom.locator("#lbBlockedURL").filter({ hasText: videoHost }).waitFor();
	await options.evaluate(async url => {
		const [tab] = await chrome.tabs.query({ url });
		await chrome.tabs.sendMessage(tab.id, { type: "timer", text: "01:00", size: 0, location: 0 });
	}, siteURL);
	await site.locator(".leechblock-timer").waitFor({ state: "attached" });
	await site.locator("input").fill("unsent draft");

	const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker");
	const closed = worker.waitForEvent("close");
	assert.equal((await cdp.send("Extensions.loadUnpacked", { path: extension })).id, id);
	await closed;
	await site.evaluate(() => {
		for (const type of ["blur", "focus", "blur"]) window.dispatchEvent(new Event(type));
	});
	await custom.locator("button").click();
	assert.equal(await site.locator("input").inputValue(), "unsent draft");
	assert.deepEqual(errors, []);
	await site.locator(".leechblock-timer").waitFor({ state: "detached" });

	// A fresh document sends focus events again, and the saved rule still blocks its site.
	const observer = await context.newPage();
	await observer.goto(optionsURL);
	await observer.evaluate(url => {
		window.focusReports = [];
		chrome.runtime.onMessage.addListener((message, sender) => {
			if (sender.url === url && message.type === "focus") window.focusReports.push(message.focus);
		});
	}, siteURL);
	await site.reload();
	await site.evaluate(() => {
		window.dispatchEvent(new Event("focus"));
		window.dispatchEvent(new Event("blur"));
	});
	await observer.waitForFunction(() => window.focusReports.slice(-2).join() === "true,false");

	// Navigate as the worker restarts. The rule applies on this first visit even
	// when Chrome delivers the content script's messages before its tab events.
	const nextWorkerClosed = context.serviceWorkers()[0].waitForEvent("close");
	await cdp.send("Extensions.loadUnpacked", { path: extension });
	await nextWorkerClosed;
	await site.goto("http://" + videoHost + "/").catch(error => {
		if (!error.message.includes("ERR_ABORTED")) throw error;
	});
	await site.locator("#lbBlockedURL").filter({ hasText: videoHost }).waitFor();
	assert.equal(new URL(site.url()).hostname, id);
	assert.deepEqual(errors, []);
});
