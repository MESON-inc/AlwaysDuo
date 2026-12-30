// Source launches use the DEV setting only. Packaging embeds the resolved values.
import {relayTarget} from "./environment.js";
export const {origin, environment} = relayTarget("dev", process.env.ALWAYSDUO_DEV_ORIGIN);
