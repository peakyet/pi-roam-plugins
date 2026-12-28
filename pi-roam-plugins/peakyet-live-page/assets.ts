import { dirname, resolve } from "node:path";
import { inProject } from "./own.ts";

/** Chord does not serve byte downloads to opaque frames. Package local lesson
 * styles and scripts before delivery, preserving script order and defer semantics. */
export async function bundleAssets(
	html: string,
	path: string,
	read: (path: string, limit: number) => Promise<Buffer | undefined>,
) {
	const tags = /<!--[\s\S]*?-->|<(script|style|textarea|title|link)\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi;
	let from = 0,
		result = "",
		budget = 8 * 1024 * 1024;
	const assets = new Map<string, string | undefined>();
	for (let match = tags.exec(html); match; match = tags.exec(html)) {
		const kind = match[1]?.toLowerCase();
		if (!kind) continue;
		if (kind !== "link") {
			const end = new RegExp(`</${kind}\\s*>`, "ig");
			end.lastIndex = tags.lastIndex;
			tags.lastIndex = end.exec(html) ? end.lastIndex : html.length;
		}
		if (kind !== "link" && kind !== "script") continue;
		const tag = match[0];
		const attrs = Array.from(tag.matchAll(/\s+([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g));
		const attr = (name: string) => attrs.find((a) => a[1]?.toLowerCase() === name);
		const value = (a: RegExpMatchArray | undefined) => a?.[2] ?? a?.[3] ?? a?.[4] ?? "";
		if (kind === "link" && !value(attr("rel")).toLowerCase().split(/\s+/).includes("stylesheet")) continue;
		const target = attr(kind === "link" ? "href" : "src");
		const url = value(target);
		if (!target || !url || /^\s*(?:[a-z][\w+.-]*:|[\\/])/i.test(url)) continue;
		let file: string;
		try {
			file = resolve(dirname(path), decodeURIComponent(url.split(/[?#]/)[0] ?? ""));
		} catch {
			continue;
		}
		if (!inProject(file) || !(kind === "link" ? /\.css$/i : /\.m?js$/i).test(file)) continue;
		let data = assets.get(file);
		if (!assets.has(file)) {
			if (assets.size >= 32 || budget < 64) continue;
			assets.set(file, undefined);
			const bytes = await read(file, Math.floor(((budget - 60) * 3) / 4));
			if (!bytes) continue;
			data = `data:${kind === "link" ? "text/css" : "text/javascript"};charset=utf-8;base64,${bytes.toString("base64")}`;
			assets.set(file, data);
		}
		if (!data || data.length > budget) continue;
		budget -= data.length;
		const start = match.index + target.index + target[0].indexOf("=") + 1;
		result += `${html.slice(from, start)}"${data}"`;
		from = match.index + target.index + target[0].length;
	}
	return result + html.slice(from);
}
