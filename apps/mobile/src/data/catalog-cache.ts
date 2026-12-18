import AsyncStorage from "@react-native-async-storage/async-storage";
import { API_ORIGIN, CACHE_VERSION } from "../config";
import { CatalogCache } from "./cache-core";
export const catalogCache = new CatalogCache(
  AsyncStorage,
  API_ORIGIN,
  CACHE_VERSION,
);
