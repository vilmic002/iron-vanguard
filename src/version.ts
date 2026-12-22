declare const __VERSION__: string;
/** Branch of a test version; empty in the published game */
declare const __BRANCH__: string;
declare const __BUILT__: string;

const built = new Date(__BUILT__).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });

/** What exactly is running, in the time zone of the player */
export const VERSION: readonly string[] = __BRANCH__ ? [`Version ${__VERSION__}, test`, __BRANCH__, `Built ${built}`] : [`Version ${__VERSION__}`, built];
