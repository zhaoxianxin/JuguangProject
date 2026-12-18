import runtime from "../config/runtime.json";
// The only editable service origin lives in config/runtime.json. No discovery or user-entered host.
export const API_ORIGIN = runtime.apiOrigin;
export const NATIVE_RUNTIME_VERSION = runtime.nativeRuntimeVersion;
export const CACHE_VERSION = runtime.cacheVersion;
