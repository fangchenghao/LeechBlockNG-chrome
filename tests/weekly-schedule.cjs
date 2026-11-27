// Run with node --test. The browser case uses the same prerequisites as action-library.cjs.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const common = fs.readFileSync(path.join(root, "common.js"), "utf8");
const { cleanOptions, getWeeklyPeriods, isInDayPeriods, nextTimeInPeriods, parseScheduleTimes } =
	vm.runInNewContext(common + "\n;({ cleanOptions, getWeeklyPeriods, isInDayPeriods, nextTimeInPeriods, parseScheduleTimes })", { Date });
const fullWeek = Array(7).fill(true);
const weekend = {
	enabled: true, rules: {
		6: { mode: "allow", times: "1800-2000" },
		0: { mode: "allow", times: "1000-1100,1900-2000" }
	}
};
const local = (day, hour = 0, minute = 0, second = 0) => new Date(2026, 10, day, hour, minute, second);

test("weekly windows meet exactly at their boundaries, including midnight and next week", () => {
	const opts = { days1: fullWeek, times1: "0000-2400", weeklySchedule1: weekend };
	const { blocked, allowed } = getWeeklyPeriods(opts, 1);
	for (const [date, expectBlock] of [
		[local(23), true], [local(27, 23, 59, 59), true], [local(28), true],
		[local(28, 17, 59, 59), true], [local(28, 18), false], [local(28, 19, 59, 59), false],
		[local(28, 20), true], [local(29, 9, 59), true], [local(29, 10), false],
		[local(29, 11), true], [local(29, 19), false], [local(30), true]
	]) {
		assert.equal(isInDayPeriods(blocked, date), expectBlock, date.toString());
		assert.equal(isInDayPeriods(allowed, date), !expectBlock, date.toString());
	}
	assert.equal(+nextTimeInPeriods(allowed, local(23, 9)), +local(28, 18));
	assert.equal(+nextTimeInPeriods(blocked, local(28, 18)), +local(28, 20));
	assert.equal(+nextTimeInPeriods(allowed, local(29, 20)), +local(35, 18));
	const always = getWeeklyPeriods({ ...opts, weeklySchedule1: { enabled: false } }, 1);
	assert.equal(nextTimeInPeriods(always.allowed, local(27)), null);
});

test("legacy schedules, unchecked days and multiple local time formats", () => {
	const opts = { numSets: "1", times1: "1100-1200" };
	cleanOptions(opts);
	const { blocked } = getWeeklyPeriods(opts, 1);
	assert.equal(isInDayPeriods(blocked, local(27, 11)), true);
	assert.equal(+nextTimeInPeriods(blocked, local(27, 12)), +local(30, 11));
	opts.weeklySchedule1 = { enabled: true, rules: {
		0: { mode: "all" }, 1: { mode: "block", times: "2300-2400" }, 2: { mode: "all" }
	} };
	const custom = getWeeklyPeriods(opts, 1);
	assert.equal(isInDayPeriods(custom.blocked, local(29, 12)), false);
	assert.equal(+nextTimeInPeriods(custom.allowed, local(23, 23)), +local(25));
	assert.equal(parseScheduleTimes(" 9:00 - 10:00，09:30-12:00, 11:30–13:00 "), "0900-1300");
	for (const text of ["24:01-25:00", "16:99-18:00", "20:00-20:00", "23:00-03:00", "09:00-"]) {
		assert.equal(parseScheduleTimes(text), null, text);
	}
});

test("upcoming periods follow the local clock through skipped and repeated hours", () => {
	const original = process.env.TZ;
	process.env.TZ = "America/New_York";
	try {
		const { blocked } = getWeeklyPeriods({ days1: fullWeek, times1: "0130-0145,0230-0245" }, 1);
		// 02:30 is skipped at the spring transition.
		assert.equal(+nextTimeInPeriods(blocked, new Date("2026-03-08T01:55:00-05:00")),
			+new Date("2026-03-09T01:30:00-04:00"));
		// 01:30 occurs again at the autumn transition.
		assert.equal(+nextTimeInPeriods(blocked, new Date("2026-11-01T01:55:00-04:00")),
			+new Date("2026-11-01T01:30:00-05:00"));
	} finally {
		if (original === undefined) delete process.env.TZ;
		else process.env.TZ = original;
	}
});

test("save a weekly schedule, visit the site on different days, and restore the settings from a backup", async t => {
	const { chromium } = require("playwright-core");
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lb-week-"));
	const context = await chromium.launchPersistentContext(path.join(dir, "profile"), {
		executablePath: process.env.LEECHBLOCK_TEST_CHROME,
		args: ["--disable-extensions-except=" + root, "--load-extension=" + root],
		ignoreDefaultArgs: ["--disable-extensions"], headless: true
	});
	t.after(async () => {
		try { await context.close(); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
	});
	context.setDefaultTimeout(8000);
	const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker");
	const base = await worker.evaluate(() => chrome.runtime.getURL(""));
	const options = await context.newPage();
	await options.goto(base + "options.html");
	const row = day => options.locator('#days1 .schedule-day[data-day="' + day + '"]');
	const input = day => row(day).locator(".day-periods");
	const mode = day => row(day).locator("select");
	const host = "stream.weekly-schedule.test";
	async function save() {
		const old = await options.locator("#weeklySchedule1").elementHandle();
		await options.locator("#saveOptions").click();
		await options.waitForFunction(el => !el.isConnected, old);
	}
	async function dismiss(id) {
		await options.locator(".ui-dialog").filter({ has: options.locator(id) })
			.locator(".ui-dialog-buttonpane button").click();
	}
	await options.locator("#sites1").fill(host);
	await options.locator("#allDay1").click();
	await options.locator("#activeBlock1").check();
	await options.locator("#weeklySchedule1").check();
	assert.equal(await mode(6).isDisabled(), true);
	for (const day of [6, 0]) {
		await options.locator("#day" + day + "1").check();
		await mode(day).selectOption("allow");
	}
	await input(0).fill("10:00-11:00，19:00-20:00");
	for (const invalid of ["", "23:00-04:00"]) {
		await input(6).fill(invalid);
		await options.locator("#saveOptions").click();
		await options.locator("#alertBadSchedule").waitFor();
		assert.equal(await worker.evaluate(async () => (await chrome.storage.local.get("sites1")).sites1), undefined);
		await dismiss("#alertBadSchedule");
	}
	await input(6).fill("18:00-20:00");
	await save();
	assert.deepEqual(await worker.evaluate(async () => (await chrome.storage.local.get("weeklySchedule1")).weeklySchedule1), weekend);
	assert.deepEqual(await worker.evaluate(async () => (await chrome.storage.sync.get("weeklySchedule1")).weeklySchedule1), weekend);

	const streamURL = "http://" + host + "/watch";
	await context.route(streamURL, route => route.fulfill({ contentType: "text/html", body: "<h1>Video fixture</h1>" }));
	async function visit(date, nextOpen) {
		await worker.evaluate(ms => { Date.now = () => ms; }, +date);
		const page = await context.newPage();
		await page.goto(streamURL).catch(error => { if (!error.message.includes("ERR_ABORTED")) throw error; });
		if (nextOpen) {
			await page.locator("#lbBlockedURL").filter({ hasText: host }).waitFor();
			assert.equal(await worker.evaluate(() => +getUnblockTime(1)), +nextOpen);
			const expected = await page.evaluate(([now, end]) =>
				new Date(end).toDateString() === new Date(now).toDateString()
					? new Date(end).toLocaleTimeString() : new Date(end).toLocaleString(), [+date, +nextOpen]);
			await page.waitForFunction(text => document.querySelector("#lbUnblockTime")?.textContent === text, expected);
		} else {
			await page.getByRole("heading", { name: "Video fixture" }).waitFor();
			assert.equal(page.url(), streamURL);
		}
		await page.close();
	}
	await visit(local(23, 12), local(28, 18));
	await visit(local(28, 17, 59, 59), local(28, 18));
	await visit(local(28, 18), null);
	await visit(local(28, 20), local(29, 10));
	await visit(local(29, 10), null);
	await visit(local(29, 11), local(29, 19));
	await visit(local(30), local(35, 18));

	await worker.evaluate(ms => { Date.now = () => ms; }, +local(28, 19, 59, 59));
	const openStream = await context.newPage();
	await openStream.goto(streamURL);
	await openStream.getByRole("heading", { name: "Video fixture" }).waitFor();
	await worker.evaluate(ms => { Date.now = () => ms; }, +local(28, 20));
	await openStream.locator("#lbBlockedURL").filter({ hasText: host }).waitFor();
	await openStream.close();

	// Simulate an exhausted weekly budget. Its Sunday reset lands in the next
	// day's blocked period, so OR and AND reopen at different times.
	const limits = await worker.evaluate(({ saturday, sunday, streamURL }) => {
		const original = gOptions;
		const clock = Date.now;
		const id = -1;
		try {
			Date.now = () => saturday;
			gOptions = { ...original, limitMins1: "1", limitPeriod1: "604800", timedata1: Array(9).fill(0) };
			const data = gOptions.timedata1;
			data[2] = getTimePeriodStart(saturday / 1000, gOptions.limitPeriod1);
			data[3] = 60;
			const either = +getUnblockTime(1);
			gOptions.conjMode1 = true;
			const both = +getUnblockTime(1);
			data[3] = 0;
			initTab(id);
			gTabs[id].url = streamURL;
			updateTimeData(id, 10, 10);
			const duringBlock = data[3];
			Date.now = () => saturday + 3600000;
			updateTimeData(id, 10, 10);
			const duringAllowance = data[3];
			gOptions.conjMode1 = false;
			data[4] = sunday / 1000;
			return { either, both, forced: +getUnblockTime(1), duringBlock, duringAllowance };
		} finally {
			gOptions = original;
			Date.now = clock;
			delete gTabs[id];
		}
	}, { saturday: +local(28, 17, 30), sunday: +local(29, 12), streamURL });
	assert.deepEqual(limits, {
		either: +local(29, 10), both: +local(28, 18), forced: +local(29, 19), duringBlock: 10, duringAllowance: 10
	});

	// Preserve inactive weekday overrides and move them with their set.
	await options.locator("#weeklySchedule1").uncheck();
	await save();
	assert.equal(await mode(6).isVisible(), false);
	await options.locator("#weeklySchedule1").check();
	assert.equal(await input(6).inputValue(), "18:00-20:00");
	await options.locator("#moveSetR1").click();
	assert.equal(await options.locator('#days2 [data-day="6"] .day-periods').inputValue(), "18:00-20:00");
	await options.locator("#moveSetL2").click();
	await save();

	await options.locator("#tabGeneral a").click();
	const download = options.waitForEvent("download");
	await options.locator("#exportOptions").click();
	const file = path.join(dir, "weekly.txt");
	await (await download).saveAs(file);
	assert.match(fs.readFileSync(file, "utf8"), /^weeklySchedule1=\{.+\}$/m);
	await dismiss("#alertExportSuccess");
	await options.locator("#tabBlockSet1 a").click();
	await mode(6).selectOption("all");
	await options.locator("#tabGeneral a").click();
	await options.locator("#importFile").setInputFiles(file);
	await options.locator("#importOptions").click();
	await dismiss("#alertImportSuccess");
	await options.locator("#tabBlockSet1 a").click();
	assert.equal(await mode(6).inputValue(), "allow");
	assert.equal(await input(0).inputValue(), "10:00-11:00,19:00-20:00");

	// Import a pre-weekly-schedule backup on top of an edited weekly form.
	const legacy = fs.readFileSync(file, "utf8").replace(/^weeklySchedule\d+=.*\r?\n/gm, "");
	await options.locator("#tabGeneral a").click();
	await options.locator("#importFile").setInputFiles({ name: "legacy.txt", mimeType: "text/plain", buffer: Buffer.from(legacy) });
	await options.locator("#importOptions").click();
	await dismiss("#alertImportSuccess");
	await options.locator("#tabBlockSet1 a").click();
	assert.equal(await options.locator("#weeklySchedule1").isChecked(), false);
	assert.equal(await options.locator("#times1").inputValue(), "0000-2400");

	// The options lock uses the same per-day schedule as navigation.
	await worker.evaluate(async () => { await chrome.storage.local.set({ prevOpts1: true }); });
	for (const [date, locked] of [[local(28, 17), true], [local(28, 18), false]]) {
		const pane = await context.newPage();
		await pane.addInitScript(ms => { Date.now = () => ms; }, +date);
		await pane.goto(base + "options.html");
		await pane.locator("#sites1").waitFor();
		assert.equal(await pane.locator("#weeklySchedule1").isDisabled(), locked);
		assert.equal(await pane.locator('#days1 [data-day="6"] .day-periods').isDisabled(), locked);
		await pane.close();
	}

	// An older storage snapshot must not leave the previous weekend openings in memory.
	await options.evaluate(async () => {
		await chrome.storage.local.remove("weeklySchedule1");
		await chrome.runtime.sendMessage({ type: "options" });
	});
	await options.reload();
	await options.locator("#weeklySchedule1").waitFor();
	await worker.evaluate(ms => { Date.now = () => ms; }, +local(28, 18));
	const oldSchedule = await context.newPage();
	await oldSchedule.goto(streamURL).catch(error => { if (!error.message.includes("ERR_ABORTED")) throw error; });
	await oldSchedule.locator("#lbBlockedURL").filter({ hasText: host }).waitFor();
	assert.equal(await worker.evaluate(() => getUnblockTime(1)), null);
});
