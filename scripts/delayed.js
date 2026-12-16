// eslint-disable-next-line import/no-cycle
import { sampleRUM } from './aem.js';

// Core Web Vitals RUM collection
sampleRUM('cwv');

// New Relic loads from scripts/analytics.js, only after analytics consent.

// add more delayed functionality here
/* Add in ALI ARMS RUM CODE */

/* END ALI ARMS RUM CODE */
