// Files mounts viewers hidden under an auto-height wrapper. Measure the scrolling
// area itself, never the wrapper or the iframe (either can depend on our height).
export function fitPane(node: HTMLDivElement | null) {
	const pane = node?.closest<HTMLElement>("[data-files-shown]");
	if (!node || !pane) return;
	const resize = () => {
		const height = pane.clientHeight;
		// Keep the fallback or last good size while the pane is hidden.
		if (height > 0) node.style.height = `${height}px`;
	};
	resize();
	const observer = new ResizeObserver(resize);
	observer.observe(pane);
	return () => observer.disconnect();
}
