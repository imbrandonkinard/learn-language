'use strict';

/** Single source of truth — background.js reads this via importScripts. */
globalThis.LL_DUOLINGO_CAPTURE_BUILD = '1.6.56';

(function installRuntimeBridge() {
  if (globalThis.__llRuntimeBridgeInstalled) return;
  globalThis.__llRuntimeBridgeInstalled = true;

  const runtime = chrome.runtime;
  const nativeSendMessage = runtime.sendMessage.bind(runtime);

  function disconnectedPayload() {
    return { ok: false, added: 0, error: 'Extension was reloaded — refresh this Duolingo tab (F5)' };
  }

  function runtimeAlive() {
    try {
      return Boolean(runtime.id);
    } catch {
      return false;
    }
  }

  runtime.sendMessage = function llSendMessage(message, optionsOrCallback, maybeCallback) {
    let options;
    let callback;
    if (typeof optionsOrCallback === 'function') {
      callback = optionsOrCallback;
    } else {
      options = optionsOrCallback;
      callback = maybeCallback;
    }

    if (!runtimeAlive()) {
      const payload = disconnectedPayload();
      if (callback) {
        queueMicrotask(() => callback(payload));
        return undefined;
      }
      return Promise.resolve(payload);
    }

    try {
      if (callback) {
        const maybePromise = nativeSendMessage(message, options, (...args) => {
          try {
            if (chrome.runtime.lastError) {
              queueMicrotask(() => callback(disconnectedPayload()));
              return;
            }
            callback(...args);
          } catch {
            queueMicrotask(() => callback(disconnectedPayload()));
          }
        });
        if (maybePromise && typeof maybePromise.then === 'function') {
          maybePromise.catch(() => {});
        }
        return undefined;
      }

      const maybePromise = nativeSendMessage(message, options);
      if (maybePromise && typeof maybePromise.then === 'function') {
        return maybePromise.catch(() => disconnectedPayload());
      }
      return maybePromise;
    } catch {
      const payload = disconnectedPayload();
      if (callback) {
        queueMicrotask(() => callback(payload));
        return undefined;
      }
      return Promise.resolve(payload);
    }
  };
})();
