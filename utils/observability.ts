const MAX_STACK_CHARS = 1500;
const MAX_CONTEXT_STR_CHARS = 1500;

export type ErrorContext = Record<string, unknown>;

export type ErrorPayload = {
  error: Error;
  name: string;
  message: string;
  stack?: string;
  isFatal?: boolean;
  context: ErrorContext;
};

export type ErrorReporter = (payload: ErrorPayload) => void;

const reporters = new Set<ErrorReporter>();

function redactSensitiveText(input: string): string {
  return input
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, "Bearer [REDACTED]")
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, "[JWT_REDACTED]");
}

function normalizeError(raw: unknown): Error {
  if (raw instanceof Error) {
    return raw;
  }
  if (typeof raw === "string") {
    return new Error(raw || "Unknown error");
  }
  try {
    return new Error(JSON.stringify(raw) ?? String(raw));
  } catch {
    return new Error(String(raw ?? "Unknown error"));
  }
}

function sanitizeContext(raw?: ErrorContext): ErrorContext {
  if (!raw) return {};
  const cleaned: ErrorContext = {};
  for (const [key, value] of Object.entries(raw)) {
    if (value === undefined) continue;
    if (typeof value === "string") {
      cleaned[key] = redactSensitiveText(value).slice(0, MAX_CONTEXT_STR_CHARS);
    } else if (
      typeof value === "number" ||
      typeof value === "boolean" ||
      value === null
    ) {
      cleaned[key] = value;
    } else {
      try {
        cleaned[key] = redactSensitiveText(String(value)).slice(
          0,
          MAX_CONTEXT_STR_CHARS,
        );
      } catch {
        // Ignore unserializable values
      }
    }
  }
  return cleaned;
}

export function registerErrorReporter(reporter: ErrorReporter): () => void {
  reporters.add(reporter);
  return () => {
    reporters.delete(reporter);
  };
}

export function captureClientError(
  rawError: unknown,
  context?: ErrorContext & { isFatal?: boolean },
): void {
  const error = normalizeError(rawError);
  const { isFatal, ...restContext } = context ?? {};
  const sanitizedContext = sanitizeContext(restContext);
  const safeMessage = redactSensitiveText(error.message || "Unknown error").slice(
    0,
    MAX_CONTEXT_STR_CHARS,
  );
  const safeStack =
    typeof error.stack === "string" && error.stack.length > 0
      ? redactSensitiveText(error.stack).slice(0, MAX_STACK_CHARS)
      : undefined;

  const payload: ErrorPayload = {
    error,
    name: error.name || "Error",
    message: safeMessage,
    stack: safeStack,
    isFatal: typeof isFatal === "boolean" ? isFatal : undefined,
    context: sanitizedContext,
  };

  for (const reporter of Array.from(reporters)) {
    try {
      reporter(payload);
    } catch {
      // Observability reporters must never throw back into app code
    }
  }
}

type RnErrorUtils = {
  getGlobalHandler?: () => ((error: unknown, isFatal?: boolean) => void) | undefined;
  setGlobalHandler?: (handler: (error: unknown, isFatal?: boolean) => void) => void;
};

let activeGlobalHandlersCleanup: (() => void) | null = null;
let globalHandlerRefCount = 0;

/**
 * Installs non-invasive global error handlers for React Native (`ErrorUtils`)
 * and Web (`window.error` / `unhandledrejection`), chaining to any existing
 * handler so default crash reporting and RedBox behavior remain intact.
 */
export function installGlobalErrorHandlers(): () => void {
  globalHandlerRefCount += 1;
  if (activeGlobalHandlersCleanup) {
    let released = false;
    return () => {
      if (released) return;
      released = true;
      globalHandlerRefCount = Math.max(0, globalHandlerRefCount - 1);
      if (globalHandlerRefCount === 0 && activeGlobalHandlersCleanup) {
        activeGlobalHandlersCleanup();
        activeGlobalHandlersCleanup = null;
      }
    };
  }

  const cleanups: (() => void)[] = [];

  const errorUtils = (globalThis as { ErrorUtils?: RnErrorUtils }).ErrorUtils;
  if (
    errorUtils &&
    typeof errorUtils.getGlobalHandler === "function" &&
    typeof errorUtils.setGlobalHandler === "function"
  ) {
    const previousHandler = errorUtils.getGlobalHandler();
    const wrappedHandler = (error: unknown, isFatal?: boolean) => {
      captureClientError(error, {
        source: "ErrorUtils",
        isFatal: Boolean(isFatal),
      });
      if (typeof previousHandler === "function") {
        previousHandler(error, isFatal);
      }
    };
    errorUtils.setGlobalHandler(wrappedHandler);
    cleanups.push(() => {
      if (
        errorUtils.getGlobalHandler?.() === wrappedHandler &&
        previousHandler
      ) {
        errorUtils.setGlobalHandler?.(previousHandler);
      }
    });
  }

  const win = (globalThis as { window?: any }).window;
  if (win && typeof win.addEventListener === "function") {
    const onWindowError = (event: any) => {
      captureClientError(event?.error ?? event?.message ?? "Uncaught error", {
        source: "window.error",
        isFatal: true,
      });
    };
    const onUnhandledRejection = (event: any) => {
      captureClientError(event?.reason ?? "Unhandled promise rejection", {
        source: "unhandledrejection",
        isFatal: false,
      });
    };
    win.addEventListener("error", onWindowError);
    win.addEventListener("unhandledrejection", onUnhandledRejection);
    cleanups.push(() => {
      win.removeEventListener?.("error", onWindowError);
      win.removeEventListener?.("unhandledrejection", onUnhandledRejection);
    });
  }

  activeGlobalHandlersCleanup = () => {
    for (const fn of cleanups) {
      try {
        fn();
      } catch {
        // Ignore cleanup failures
      }
    }
  };

  let released = false;
  return () => {
    if (released) return;
    released = true;
    globalHandlerRefCount = Math.max(0, globalHandlerRefCount - 1);
    if (globalHandlerRefCount === 0 && activeGlobalHandlersCleanup) {
      activeGlobalHandlersCleanup();
      activeGlobalHandlersCleanup = null;
    }
  };
}
