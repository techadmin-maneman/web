// PostHog's session recorder (rrweb), its own chunk: loaded only for a session picked to be recorded, and before the
// library starts, as the library can fetch nothing at run time (docs/posthog/SPIKE.md).

import "posthog-js/dist/posthog-recorder.js";
