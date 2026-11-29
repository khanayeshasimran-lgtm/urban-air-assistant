// Languages the assistant can write its plan and answers in. The model is asked to reply in the chosen
// language; the built-in fallback guidance is English only, and the interface says so when that happens.
// Shared by the server (validation, prompts) and the browser (lang and dir attributes for screen readers).

/** @type {Readonly<Record<string, {name: string, native: string, dir: 'ltr' | 'rtl'}>>} */
export const LANGUAGES = Object.freeze({
  en: { name: 'English', native: 'English', dir: 'ltr' },
  hi: { name: 'Hindi', native: 'हिन्दी', dir: 'ltr' },
  bn: { name: 'Bengali', native: 'বাংলা', dir: 'ltr' },
  te: { name: 'Telugu', native: 'తెలుగు', dir: 'ltr' },
  mr: { name: 'Marathi', native: 'मराठी', dir: 'ltr' },
  ta: { name: 'Tamil', native: 'தமிழ்', dir: 'ltr' },
  gu: { name: 'Gujarati', native: 'ગુજરાતી', dir: 'ltr' },
  ur: { name: 'Urdu', native: 'اردو', dir: 'rtl' },
});

export const LANGUAGE_CODES = Object.freeze(Object.keys(LANGUAGES));
