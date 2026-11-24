/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Translate the template before the page saves or clones it for each block set.
document.documentElement.lang = chrome.i18n.getMessage("managementLanguage");
for (const element of document.querySelectorAll("[data-i18n]")) {
	element.textContent = chrome.i18n.getMessage(element.dataset.i18n);
}
for (const attribute of ["title", "placeholder", "alt"]) {
	const key = "data-i18n-" + attribute;
	for (const element of document.querySelectorAll("[" + key + "]")) {
		element.setAttribute(attribute, chrome.i18n.getMessage(element.getAttribute(key)));
	}
}

const dialogOKLabel = chrome.i18n.getMessage("dialogOK");
const dialogCancelLabel = chrome.i18n.getMessage("cancelAction");
if (typeof $ !== "undefined") {
	$.ui.dialog.prototype.options.closeText = chrome.i18n.getMessage("dialogClose");
}
