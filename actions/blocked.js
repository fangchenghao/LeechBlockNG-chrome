/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { errorText, msg, nameOf, onLibraryChange, readLibrary, readRecording, scenes, setScene, stepOf } from "./store.js";

function element(tag, text, className) {
	const node = document.createElement(tag);
	if (text) node.textContent = text;
	if (className) node.className = className;
	return node;
}

function libraryLink(label, edit) {
	const url = new URL(chrome.runtime.getURL("action-library.html"));
	url.searchParams.set("from", "block");
	if (edit) url.searchParams.set("edit", edit);
	const link = element("a", msg(label));
	link.href = url.href;
	link.target = "_blank";
	link.rel = "noopener";
	return link;
}

function mount(root) {
	const title = element("h2");
	title.id = "actions-heading";
	root.setAttribute("aria-labelledby", title.id);
	const cards = element("div", "", "action-cards");
	const footer = element("footer");
	const label = element("label", msg("actionScene"));
	const scene = element("select");
	for (const [value, key] of Object.entries(scenes)) scene.add(new Option(msg(key), value));
	label.append(" ", scene);
	footer.append(label, libraryLink("actionOpen"));
	const status = element("p", "", "action-status");
	status.setAttribute("role", "status");
	root.append(title, cards, footer, status);

	const players = new Map();
	let signature;
	let requestNumber = 0;

	function releasePlayer(audio) {
		const url = players.get(audio);
		if (!url) return;
		players.delete(audio);
		audio.onerror = null;
		audio.pause();
		audio.removeAttribute("src");
		audio.load();
		URL.revokeObjectURL(url);
	}

	function clearCards() {
		for (const audio of players.keys()) releasePlayer(audio);
		cards.replaceChildren();
	}

	async function addPlayer(card, action) {
		const recording = action.recording;
		const audio = element("audio");
		audio.preload = "none";
		const button = element("button", msg("actionPlay"));
		button.type = "button";
		button.disabled = true;
		const line = element("div", "", "action-playback");
		line.append(button, element("span", recording.name), audio);
		card.append(line);

		function unavailable() {
			releasePlayer(audio);
			if (line.isConnected) {
				line.setAttribute("role", "status");
				line.replaceChildren(element("span", msg("actionPlaybackError")), libraryLink("actionEdit", action.id));
			}
		}
		try {
			const blob = await readRecording(recording.key);
			if (!line.isConnected) return;
			if (!blob) return unavailable();
			const url = URL.createObjectURL(blob);
			players.set(audio, url);
			audio.src = url;
			audio.onerror = unavailable;
			audio.onplay = () => {
				for (const other of players.keys()) if (other !== audio) other.pause();
				button.textContent = msg("actionPause");
			};
			audio.onpause = audio.onended = () => { button.textContent = msg("actionPlay"); };
			button.onclick = () => {
				if (audio.paused) {
					audio.play().catch(error => {
						if (error.name !== "AbortError") unavailable();
					});
				} else {
					audio.pause();
				}
			};
			button.disabled = false;
		} catch {
			unavailable();
		}
	}

	function addCard(slot, action) {
		const card = element("article", "", "action-card");
		card.dataset.slot = slot;
		card.append(element("p", msg(slot === "main" ? "actionMainHeading" : "actionOtherHeading"), "action-slot"),
			element("h3", nameOf(action)));
		const step = stepOf(action);
		if (step) card.append(element("p", step));
		cards.append(card);
		if (action.mode !== "audio") return;
		if (action.recording) {
			addPlayer(card, action);
		} else {
			card.append(libraryLink("actionAttach", action.id));
		}
	}

	async function refresh() {
		const currentRequest = ++requestNumber;
		try {
			const state = await readLibrary();
			if (currentRequest !== requestNumber) return;
			scene.value = state.scene;
			const pair = Object.entries(state.pairs[state.scene])
				.map(([slot, id]) => [slot, state.actions.find(action => action.id === id)])
				.filter(([, action]) => action);
			const nextSignature = JSON.stringify([state.scene, pair]);
			if (signature !== nextSignature) {
				clearCards();
				title.textContent = msg(["actionEmptyHeading", "actionOneHeading", "actionTwoHeading"][pair.length]);
				if (!pair.length) cards.append(element("p", msg("actionEmpty")));
				for (const [slot, action] of pair) addCard(slot, action);
				signature = nextSignature;
			}
			status.textContent = "";
		} catch (error) {
			if (currentRequest === requestNumber) status.textContent = errorText(error);
		}
		root.hidden = false;
	}

	scene.onchange = async () => {
		try {
			await setScene(scene.value);
			await refresh();
		} catch (error) {
			await refresh();
			status.textContent = errorText(error);
		}
	};
	onLibraryChange(refresh);
	window.addEventListener("pagehide", () => {
		requestNumber++;
		signature = undefined;
		clearCards();
	});
	refresh();
}

if (window.top === window.self) mount(document.getElementById("blocked-actions"));
