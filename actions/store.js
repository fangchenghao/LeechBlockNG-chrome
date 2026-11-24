/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

export const msg = (key, values) => chrome.i18n.getMessage(key, values);
export const scenes = { desk: "actionDesk", home: "actionHome" };
export const positions = { shelf: "actionShelf", main: "actionMain", other: "actionOther" };

const presets = {
	research: ["actionResearch", "actionResearchStep"],
	read: ["actionRead", "actionReadStep"],
	violin: ["actionViolin", "actionViolinStep"],
	run: ["actionRun", "actionRunStep"]
};
const changes = new BroadcastChannel("leechblock-action-library");
let connection;

export function nameOf(action) {
	return action.name ?? msg(presets[action.id][0]);
}

export function stepOf(action) {
	return action.step ?? msg(presets[action.id][1]);
}

function initialLibrary() {
	return {
		scene: "home",
		pairs: {
			desk: { main: "research", other: "read" },
			home: { main: "read", other: "violin" }
		},
		actions: Object.keys(presets).map(id => ({
			id, mode: id === "violin" ? "audio" : "reminder", revision: 0
		}))
	};
}

function openDatabase() {
	if (!connection) {
		connection = new Promise((resolve, reject) => {
			const request = indexedDB.open("leechblock-actions", 1);
			request.onupgradeneeded = () => {
				const db = request.result;
				db.createObjectStore("recordings");
				db.createObjectStore("library").add(initialLibrary(), "settings");
			};
			request.onsuccess = () => {
				const db = request.result;
				db.onversionchange = () => {
					db.close();
					connection = undefined;
				};
				resolve(db);
			};
			request.onerror = () => {
				connection = undefined;
				reject(request.error);
			};
		});
	}
	return connection;
}

async function read(store, key) {
	const db = await openDatabase();
	return new Promise((resolve, reject) => {
		const request = db.transaction(store).objectStore(store).get(key);
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
	});
}

export const readLibrary = () => read("library", "settings");
export const readRecording = key => read("recordings", key);

export function onLibraryChange(refresh) {
	changes.addEventListener("message", refresh);
	window.addEventListener("pageshow", refresh);
}

// Read the latest settings inside the write transaction. Concurrent tabs can
// change different selections without overwriting one another or orphaning audio.
async function update(edit, withRecordings = false) {
	const db = await openDatabase();
	await new Promise((resolve, reject) => {
		const tx = db.transaction(withRecordings ? ["library", "recordings"] : ["library"], "readwrite");
		const library = tx.objectStore("library");
		const request = library.get("settings");
		let editError;
		request.onsuccess = () => {
			try {
				edit(request.result, tx);
				library.put(request.result, "settings");
			} catch (error) {
				editError = error;
				tx.abort();
			}
		};
		tx.onabort = () => reject(editError || tx.error);
		tx.oncomplete = () => resolve();
	});
	changes.postMessage("changed");
}

class ActionError extends Error {}

export function errorText(error) {
	return error instanceof ActionError ? error.message : msg("actionStorageError");
}

export function setScene(scene) {
	return update(state => {
		if (!Object.hasOwn(scenes, scene)) throw new ActionError(msg("actionChanged"));
		state.scene = scene;
	});
}

export function setPosition(scene, id, position) {
	return update(state => {
		const pair = state.pairs[scene];
		if (!pair || !Object.hasOwn(positions, position) || !state.actions.some(item => item.id === id)) {
			throw new ActionError(msg("actionChanged"));
		}
		for (const slot of ["main", "other"]) {
			if (pair[slot] === id) pair[slot] = null;
		}
		if (position !== "shelf") pair[position] = id;
	});
}

export async function saveAction(id, revision, { name, step, mode, file, removeRecording }) {
	name = name.trim();
	step = step.trim();
	if (!name) throw new ActionError(msg("actionNameRequired"));
	let recording;
	if (mode === "audio" && file) {
		if (!file.size || !(file.type.startsWith("audio/") || /\.(aac|aiff?|flac|m4a|mp3|oga|ogg|opus|wav|weba|webm)$/i.test(file.name))) {
			throw new ActionError(msg("actionInvalidAudio"));
		}
		// Copy the bytes while the chosen file is accessible. The recording must
		// still play after the original file is moved or the browser restarts.
		recording = await new Response(file.stream(), { headers: { "Content-Type": file.type } }).blob();
	}
	const actionId = id ?? crypto.randomUUID();
	await update((state, tx) => {
		const existing = state.actions.find(item => item.id === actionId);
		if (id && (!existing || existing.revision !== revision)) throw new ActionError(msg("actionChanged"));
		if (state.actions.some(item => item.id !== actionId && nameOf(item).toLocaleLowerCase() === name.toLocaleLowerCase())) {
			throw new ActionError(msg("actionDuplicate"));
		}
		const action = existing ?? { id: actionId, revision: 0 };
		if (!existing) state.actions.push(action);
		const preset = presets[actionId];
		action.name = preset && name === msg(preset[0]) ? undefined : name;
		action.step = preset && step === msg(preset[1]) ? undefined : step;
		action.mode = mode;
		action.revision++;
		const files = tx.objectStore("recordings");
		if (action.recording && (recording || (mode === "audio" && removeRecording))) {
			files.delete(action.recording.key);
			delete action.recording;
		}
		if (recording) {
			action.recording = { key: crypto.randomUUID(), name: file.name };
			files.add(recording, action.recording.key);
		}
	}, true);
	return actionId;
}

export function deleteAction(id, revision) {
	return update((state, tx) => {
		const action = state.actions.find(item => item.id === id);
		if (!action || action.revision !== revision) throw new ActionError(msg("actionChanged"));
		for (const pair of Object.values(state.pairs)) {
			if (pair.main === id) pair.main = null;
			if (pair.other === id) pair.other = null;
		}
		if (action.recording) tx.objectStore("recordings").delete(action.recording.key);
		state.actions = state.actions.filter(item => item.id !== id);
	}, true);
}
