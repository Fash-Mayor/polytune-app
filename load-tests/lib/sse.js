export function parseFetchLyricsSse(bodyText) {
  const events = [];
  let hasMeta = false;
  let hasDone = false;
  let lineCount = 0;
  let errorCode = null;
  let parseErrors = 0;

  if (typeof bodyText !== "string" || !bodyText.trim()) {
    return { events, hasMeta, hasDone, lineCount, errorCode, parseErrors: 1 };
  }

  for (const rawLine of bodyText.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || !line.startsWith("data:")) continue;
    const jsonPart = line.slice(5).trim();
    if (!jsonPart || jsonPart === "[DONE]") continue;

    let evt;
    try {
      evt = JSON.parse(jsonPart);
    } catch {
      parseErrors += 1;
      continue;
    }

    events.push(evt);
    if (evt.meta === true || evt.type === "meta" || (evt.meta && typeof evt.meta === "object")) {
      hasMeta = true;
    }
    if (Array.isArray(evt.items)) {
      lineCount += evt.items.length;
    } else if (evt.item && typeof evt.item === "object") {
      lineCount += 1;
    } else if (typeof evt.o === "string") {
      lineCount += 1;
    }
    if (evt.done === true) {
      hasDone = true;
    }
    if (evt.error) {
      errorCode = evt.code || evt.error;
    }
  }

  return { events, hasMeta, hasDone, lineCount, errorCode, parseErrors };
}
