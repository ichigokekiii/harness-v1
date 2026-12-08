/** The most characters one shape's text, one log line and a board title may hold. The server refuses more, so the editor never writes more. */
export const MAX_TEXT = 100_000;

/** The most shapes one board holds. The server refuses more, so Paste and Duplicate stop short of it. */
export const MAX_SHAPES = 2000;

/** The most items one log step holds. The server refuses more. */
export const MAX_ITEMS = 200;

/** The text cut to `MAX_TEXT`. Text that already fits comes back as it is. */
export const clipText = (text: string): string => (text.length > MAX_TEXT ? text.slice(0, MAX_TEXT) : text);
