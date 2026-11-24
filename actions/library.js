/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import {
	deleteAction, errorText, msg, nameOf, onLibraryChange, positions, readLibrary,
	saveAction, scenes, setPosition, setScene, stepOf
} from "./store.js";

const get = id => document.getElementById(id);
const sceneSelect = get("library-scene");
const list = get("action-list");
const search = get("action-search");
const dialog = get("action-editor");
const status = get("library-status");
const fileInput = get("recording-file");
const params = new URLSearchParams(location.search);
let requestedEdit = params.get("edit");
let state;
let editing;
let requestNumber = 0;

function openEditor(action) {
	editing = action;
	get("editor-form").reset();
	get("editor-title").textContent = msg(action ? "actionEdit" : "actionAdd");
	get("action-name").value = action ? nameOf(action) : "";
	get("action-step").value = action ? stepOf(action) : "";
	get("action-mode").value = action?.mode ?? "reminder";
	get("audio-fields").hidden = get("action-mode").value !== "audio";
	const recording = action?.recording;
	get("current-recording").hidden = !recording;
	get("current-recording").textContent = recording ? msg("actionCurrentFile", recording.name) : "";
	get("remove-recording-field").hidden = !recording;
	get("remove-recording").disabled = false;
	get("delete-action").hidden = !action;
	get("editor-error").textContent = "";
	dialog.showModal();
}

function addRow(action, scene) {
	const row = document.createElement("li");
	row.dataset.action = action.id;
	const details = document.createElement("div");
	const title = document.createElement("strong");
	const name = nameOf(action);
	title.textContent = name;
	details.append(title);
	for (const text of [stepOf(action), action.mode === "audio"
		? (action.recording ? msg("actionCurrentFile", action.recording.name) : msg("actionNoFile")) : ""]) {
		if (!text) continue;
		const line = document.createElement("p");
		line.textContent = text;
		details.append(line);
	}
	const controls = document.createElement("div");
	controls.className = "row-controls";
	const select = document.createElement("select");
	select.setAttribute("aria-label", msg("actionPositionFor", name));
	for (const [value, key] of Object.entries(positions)) select.add(new Option(msg(key), value));
	const pair = state.pairs[scene];
	select.value = Object.keys(pair).find(slot => pair[slot] === action.id) ?? "shelf";
	select.onchange = () => applySelection(setPosition(scene, action.id, select.value), msg("actionPositionSaved", name));
	const edit = document.createElement("button");
	edit.type = "button";
	edit.textContent = msg("actionEdit");
	edit.setAttribute("aria-label", msg("actionEditNamed", name));
	edit.onclick = () => openEditor(action);
	controls.append(select, edit);
	row.append(details, controls);
	list.append(row);
}

function focusRow(id, tag = "select") {
	const row = [...list.children].find(item => item.dataset.action === id);
	row?.querySelector(tag)?.focus({ preventScroll: true });
}

function renderRows() {
	if (!state) return;
	const active = document.activeElement;
	const focusId = active.closest("li[data-action]")?.dataset.action;
	get("search-field").hidden = state.actions.length <= 6;
	if (get("search-field").hidden) search.value = "";
	const query = search.value.trim().toLocaleLowerCase();
	list.replaceChildren();
	for (const action of state.actions) {
		if (nameOf(action).toLocaleLowerCase().includes(query)) addRow(action, state.scene);
	}
	if (!list.childElementCount) {
		const empty = document.createElement("li");
		empty.textContent = msg(query ? "actionNoMatches" : "actionEmptyLibrary");
		list.append(empty);
	}
	if (focusId) focusRow(focusId, active.localName);
}

async function refresh() {
	const currentRequest = ++requestNumber;
	try {
		const latest = await readLibrary();
		if (requestNumber !== currentRequest) return;
		state = latest;
		sceneSelect.value = state.scene;
		get("add-action").disabled = false;
		renderRows();
		if (requestedEdit) {
			const selected = state.actions.find(action => action.id === requestedEdit);
			requestedEdit = null;
			if (selected) {
				openEditor(selected);
				if (selected.mode === "audio") fileInput.focus();
			} else {
				status.textContent = msg("actionChanged");
			}
		}
	} catch (error) {
		if (currentRequest === requestNumber) status.textContent = errorText(error);
	}
}

async function applySelection(change, message) {
	try {
		await change;
		await refresh();
		status.textContent = message;
	} catch (error) {
		await refresh();
		status.textContent = errorText(error);
	}
}

for (const [value, key] of Object.entries(scenes)) sceneSelect.add(new Option(msg(key), value));
sceneSelect.onchange = () => applySelection(setScene(sceneSelect.value), msg("actionSceneSaved"));
search.oninput = renderRows;
get("add-action").onclick = () => openEditor();
get("cancel-edit").onclick = () => dialog.close();
get("action-mode").onchange = event => { get("audio-fields").hidden = event.target.value !== "audio"; };
fileInput.onchange = () => {
	get("remove-recording").disabled = !!fileInput.files.length;
	if (fileInput.files.length) get("remove-recording").checked = false;
};
dialog.oncancel = event => { if (get("editor-fields").disabled) event.preventDefault(); };

get("editor-form").onsubmit = event => {
	event.preventDefault();
	const name = get("action-name").value.trim();
	const fields = {
		name, step: get("action-step").value, mode: get("action-mode").value,
		file: fileInput.files[0], removeRecording: get("remove-recording").checked
	};
	finishEdit(saveAction(editing?.id, editing?.revision, fields), msg(editing ? "actionSaved" : "actionAdded", name));
};

get("delete-action").onclick = () => {
	if (window.confirm(msg("actionConfirmDelete", nameOf(editing)))) {
		finishEdit(deleteAction(editing.id, editing.revision), msg("actionDeleted", nameOf(editing)));
	}
};

async function finishEdit(change, message) {
	get("editor-fields").disabled = true;
	try {
		const id = await change;
		search.value = "";
		dialog.close();
		await refresh();
		status.textContent = message;
		if (id) focusRow(id);
		else get("add-action").focus();
	} catch (error) {
		get("editor-error").textContent = errorText(error);
	} finally {
		get("editor-fields").disabled = false;
	}
}

get("return-to-block").hidden = params.get("from") !== "block";
get("return-to-block").onclick = () => window.close();
onLibraryChange(refresh);
refresh();
