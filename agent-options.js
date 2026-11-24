/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */

const agentPermission = { permissions: ["nativeMessaging"] };

async function updateAgentControls() {
	const toggle = document.getElementById("agentToggle");
	const status = document.getElementById("agentStatus");
	const list = document.getElementById("agentDomains");
	if (!toggle) return;
	const label = key => chrome.i18n.getMessage(key);
	if (chrome.extension.inIncognitoContext) {
		status.textContent = label("agentRegular");
		return;
	}
	try {
		const [allowed, state, rules] = await Promise.all([
			chrome.permissions.contains(agentPermission),
			chrome.runtime.sendMessage({ type: "agent-ui", op: "status" }),
			chrome.runtime.sendMessage({ type: "agent-ui", op: "list" })
		]);
		if (!state?.ok || !rules?.ok) throw Error(state?.error || rules?.error || label("storageError"));
		toggle.textContent = label(allowed ? "agentDisable" : "agentEnable");
		toggle.dataset.enabled = String(allowed);
		toggle.disabled = false;
		status.textContent = allowed ? (state.result.connected
			? chrome.i18n.getMessage("agentConnected", state.result.profile)
			: chrome.i18n.getMessage("agentWaiting", chrome.runtime.id)) : "";
		list.replaceChildren();
		for (const domain of rules.result.domains) {
			const item = document.createElement("li");
			const remove = document.createElement("button");
			remove.type = "button";
			remove.textContent = label("agentRemove");
			remove.setAttribute("aria-label", label("agentRemove") + " " + domain);
			remove.onclick = async () => {
				try {
					const response = await chrome.runtime.sendMessage({
						type: "agent-ui", op: "unblock", domains: [domain], dryRun: false
					});
					if (!response?.ok) throw Error(response?.error || label("storageError"));
					await updateAgentControls();
				} catch (error) { status.textContent = error.message; }
			};
			item.append(domain + " ", remove);
			list.append(item);
		}
		if (!rules.result.domains.length) {
			const empty = document.createElement("li");
			empty.textContent = label("agentEmpty");
			list.append(empty);
		}
	} catch (error) { status.textContent = error.message; }
}

function initAgentControls() {
	const toggle = document.getElementById("agentToggle");
	toggle.onclick = async () => {
		try {
			if (toggle.dataset.enabled === "true") await chrome.permissions.remove(agentPermission);
			else await chrome.permissions.request(agentPermission);
			await updateAgentControls();
		} catch (error) { document.getElementById("agentStatus").textContent = error.message; }
	};
	updateAgentControls();
}

chrome.runtime.onMessage.addListener(message => {
	if (message.type === "agent-list-changed") updateAgentControls();
});
