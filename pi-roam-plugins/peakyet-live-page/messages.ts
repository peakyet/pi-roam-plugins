// The plugin's texts people read.

import { livePagePlugin } from "./plugin.ts";

export const messages = livePagePlugin.messages({
	en: {
		viewerTitle: "Live page",
		pickAnother: "Choose another file",
		restrictedHtml: "Choose an HTML file inside the peakyet project.",
		restricted: "Live page preview works only for files inside the peakyet project.",
		noPageAddress: "Pi gave no page address for this file, so it cannot be previewed live.",
		noSend: "You may not send messages in this session.",
		noSignIn: "Live preview needs a person's sign-in.",
	},
	de: {
		viewerTitle: "Lebende Seite",
		pickAnother: "Andere Datei wählen",
		restrictedHtml: "Wähle eine HTML-Datei im peakyet-Projekt.",
		restricted: "Die lebende Seitenvorschau gilt nur für Dateien im Projekt peakyet.",
		noPageAddress: "Pi gab für diese Datei keine Seitenadresse, sie lässt sich nicht lebend ansehen.",
		noSend: "Du darfst in dieser Sitzung keine Nachrichten senden.",
		noSignIn: "Die lebende Vorschau braucht die Anmeldung einer Person.",
	},
});
