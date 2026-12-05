// The EARTH intro (public/earth.html) is served at / until this cookie is set. Its "Enter the market" and
// "Skip intro" links go to /enter, which sets it on the server: that works even when the intro's script never
// ran (no JS, CDN blocked), and Safari keeps a server-set cookie for its full life, not just 7 days.
export const INTRO_COOKIE = 'cm_intro';
export const INTRO_MAX_AGE = 60 * 60 * 24 * 365;
