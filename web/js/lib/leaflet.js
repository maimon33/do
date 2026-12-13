// Leaflet, loaded only when a map is shown (dynamic import → its own chunk in the build).
// The relative path works in both places: esbuild resolves it on disk, and the dev server serves /node_modules/leaflet/.
export * from '../../../node_modules/leaflet/dist/leaflet-src.esm.js';
