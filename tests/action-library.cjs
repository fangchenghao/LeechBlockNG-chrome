// Browser regression test. Put playwright-core on Node's module path and set
// LEECHBLOCK_TEST_CHROME to Chrome for Testing, then run node --test on this file.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { chromium } = require("playwright-core");

function sampleWav() {
	const dataSize = 8000 * 8;
	const file = Buffer.alloc(44 + dataSize, 128);
	file.write("RIFF", 0);
	file.writeUInt32LE(36 + dataSize, 4);
	file.write("WAVEfmt ", 8);
	file.writeUInt32LE(16, 16);
	file.writeUInt16LE(1, 20);
	file.writeUInt16LE(1, 22);
	file.writeUInt32LE(8000, 24);
	file.writeUInt32LE(8000, 28);
	file.writeUInt16LE(1, 32);
	file.writeUInt16LE(8, 34);
	file.write("data", 36);
	file.writeUInt32LE(dataSize, 40);
	return file;
}

test("the library works across blocked pages and survives a browser restart", async t => {
	const dir = await fs.mkdtemp(path.join(os.tmpdir(), "lb-actions-"));
	const extension = path.resolve(__dirname, "..");
	const issues = [];
	let context;
	async function launch() {
		context = await chromium.launchPersistentContext(path.join(dir, "profile"), {
			executablePath: process.env.LEECHBLOCK_TEST_CHROME,
			ignoreDefaultArgs: ["--disable-extensions"],
			args: ["--disable-extensions-except=" + extension, "--load-extension=" + extension, "--lang=zh-CN"],
			locale: "zh-CN", headless: true
		});
		context.setDefaultTimeout(10000);
		context.on("page", page => page.on("pageerror", error => issues.push(error.message)));
		const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker");
		return worker.evaluate(() => chrome.runtime.getURL(""));
	}
	t.after(async () => {
		try { await context?.close(); } finally { await fs.rm(dir, { recursive: true, force: true }); }
	});
	const base = await launch();
	const options = await context.newPage();
	await options.goto(base + "options.html");
	const names = await options.evaluate(() => Object.fromEntries(
		["actionRead", "actionViolin", "actionRun", "actionResearch", "actionDuplicate"].map(
			key => [key, chrome.i18n.getMessage(key)])));
	const host = "stream.action-library.test";
	await options.locator("#sites1").fill(host);
	await options.locator("#allDay1").click();
	for (let day = 0; day < 7; day++) await options.locator("#day" + day + "1").check();
	await options.locator("#saveOptions").click();
	await options.waitForFunction(host => chrome.storage.local.get("sites1").then(data => data.sites1 === host), host);

	async function visitBlockedSite() {
		const page = await context.newPage();
		await page.route("http://" + host + "/**", route => route.fulfill({ contentType: "text/html", body: "test site" }));
		await page.goto("http://" + host + "/video").catch(error => {
			if (!error.message.includes("ERR_ABORTED")) throw error;
		});
		await page.locator("#lbBlockedURL").filter({ hasText: host }).waitFor();
		assert.match(page.url(), /\/blocked\.html\?/);
		return page;
	}
	const blocked = await visitBlockedSite();
	const cards = page => page.locator(".action-card h3");
	const waitCards = (page, titles) => page.waitForFunction(titles =>
		JSON.stringify([...document.querySelectorAll(".action-card h3")].map(el => el.textContent)) === JSON.stringify(titles), titles);
	await waitCards(blocked, [names.actionRead, names.actionViolin]);
	assert.equal(await blocked.locator(".action-card button, .action-card audio").count(), 0);

	const [library] = await Promise.all([context.waitForEvent("page"), blocked.locator('.action-card a[href*="edit=violin"]').click()]);
	const file = path.join(dir, "practice.wav");
	await fs.writeFile(file, sampleWav());
	await library.locator("#recording-file").setInputFiles(file);
	const save = () => library.locator('#editor-form button[type="submit"]').click();
	await save();
	await library.locator("dialog").waitFor({ state: "hidden" });
	await fs.unlink(file);
	const player = blocked.locator(".action-playback button:enabled");
	await player.waitFor();
	assert.equal(await blocked.locator("audio").evaluate(audio => audio.paused && audio.currentTime === 0), true);
	await player.click();
	await blocked.waitForFunction(() => document.querySelector("audio").currentTime > 0);
	await player.click();
	await blocked.waitForFunction(() => document.querySelector("audio").paused);

	const cliPage = await context.newPage();
	await options.evaluate(() => chrome.declarativeNetRequest.updateDynamicRules({ addRules: [{
		id: 71, action: { type: "redirect", redirect: { extensionPath: "/agent-blocked.html" } },
		condition: { requestDomains: ["cli.action-library.test"], resourceTypes: ["main_frame"] }
	}] }));
	await cliPage.goto("http://cli.action-library.test/");
	await waitCards(cliPage, [names.actionRead, names.actionViolin]);
	assert.equal(cliPage.url(), base + "agent-blocked.html");
	await cliPage.locator("#blocked-actions select").selectOption("desk");
	await waitCards(blocked, [names.actionResearch, names.actionRead]);
	const position = id => library.locator('li[data-action="' + id + '"] select');
	await library.waitForFunction(() => document.getElementById("library-scene").value === "desk");
	await position("run").selectOption("main");
	await waitCards(blocked, [names.actionRun, names.actionRead]);
	assert.equal(await position("research").inputValue(), "shelf");
	await position("read").selectOption("main");
	await waitCards(blocked, [names.actionRead]);
	await position("read").selectOption("shelf");
	await blocked.locator(".action-cards > p").waitFor();
	assert.equal(await cards(blocked).count(), 0);
	await library.locator("#library-scene").selectOption("home");
	await waitCards(cliPage, [names.actionRead, names.actionViolin]);

	for (const name of ["Journal", "Stretch", "Water the plants"]) {
		await library.locator("#add-action").click();
		await library.locator("#action-name").fill(name);
		await save();
		await library.locator("dialog").waitFor({ state: "hidden" });
	}
	await library.locator("#action-search").fill("plants");
	assert.deepEqual(await library.locator("#action-list strong").allTextContents(), ["Water the plants"]);
	await library.locator("#add-action").click();
	await library.locator("#action-name").fill("Journal");
	await save();
	await library.locator("#editor-error").filter({ hasText: names.actionDuplicate }).waitFor();
	await library.locator("#cancel-edit").click();
	const returned = library.waitForEvent("close");
	await library.locator("#return-to-block").click();
	await returned;
	await blocked.locator("#blocked-actions select").selectOption("desk");
	await cliPage.locator(".action-cards > p").waitFor();

	await context.close();
	assert.equal(await launch(), base);
	const restarted = await visitBlockedSite();
	await restarted.locator(".action-cards > p").waitFor();
	assert.equal(await restarted.locator("#blocked-actions select").inputValue(), "desk");
	await restarted.locator("#blocked-actions select").selectOption("home");
	await waitCards(restarted, [names.actionRead, names.actionViolin]);
	await restarted.locator(".action-playback button:enabled").waitFor();
	assert.equal(await restarted.locator("audio").evaluate(audio => audio.paused && audio.currentTime === 0), true);
	await restarted.locator(".action-playback button").click();
	await restarted.waitForFunction(() => document.querySelector("audio").currentTime > 0);
	await restarted.locator("#blocked-actions select").selectOption("desk");
	await restarted.locator(".action-cards > p").waitFor();
	assert.equal(await restarted.locator("audio").count(), 0);
	assert.deepEqual(issues, []);
});
