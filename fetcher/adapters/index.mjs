import hebcal from './hebcal.mjs';
import overpass from './overpass.mjs';
import ical from './ical.mjs';
import json from './json.mjs';
import tmdb from './tmdb.mjs';
import planet from './planet.mjs';
import seret from './seret.mjs';
import hotcinema from './hotcinema.mjs';
import leaan from './leaan.mjs';
import ticketmaster from './ticketmaster.mjs';
import curated from './curated.mjs';
import ai from './ai.mjs';
import client from './client.mjs';

export const ADAPTERS = Object.fromEntries([hebcal, overpass, ical, json, tmdb, planet, seret, hotcinema, leaan, ticketmaster, curated, ai, client].map((a) => [a.id, a]));

/** Public description for the admin UI (no functions). */
export const describeAdapters = () => Object.values(ADAPTERS).map(({ id, label, description, kinds, needsEnv = [], needsAi = false, mode = 'server', configSchema }) => ({ id, label, description, kinds, needsEnv, needsAi, mode, configSchema }));
