// The opaque-origin preview cannot use localStorage. Keep each channel bound to one
// lesson, and persist only numeric anchors (never the passage or a signed URL).
export function connectReader(port: MessagePort, machine: string, path: unknown) {
	if (
		typeof path !== "string" ||
		path.length > 2048 ||
		!/^\/(?!\/).*\.html?$/i.test(path) ||
		path.split("/").includes("..")
	) {
		port.close();
		return;
	}
	const key = `peakyet.reader.v1:${machine}:${path}`;
	const fail = () => port.postMessage({ error: true });
	port.onmessage = ({ data }) => {
		if (data?.kind !== "marks" && data?.kind !== "position") return;
		const value = data.value;
		if (
			typeof value !== "string" ||
			value.length > (data.kind === "marks" ? 65536 : 2048) ||
			!/^[\d,.[\]e+-]+$/.test(value)
		) {
			fail();
			return;
		}
		try {
			localStorage.setItem(`${key}:${data.kind}`, value);
		} catch {
			fail();
		}
	};
	try {
		port.postMessage({
			marks: localStorage.getItem(`${key}:marks`),
			position: localStorage.getItem(`${key}:position`),
		});
	} catch {
		fail();
	}
	return () => port.close();
}
