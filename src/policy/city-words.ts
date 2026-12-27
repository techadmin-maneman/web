// The cities callers name, each with every way it is written: a city is one, whichever script and whichever of its names
// it is given in. What is told of a call is held against these (./said-names.ts, ./kept-callers.ts).

export const CITY_WORDS: readonly (readonly string[])[] = [
  ["delhi", "dilli", "दिल्ली"],
  ["gurgaon", "gurugram", "गुड़गांव", "गुड़गाँव", "गुरुग्राम"],
  ["noida", "नोएडा"],
  ["ghaziabad", "गाजियाबाद", "ग़ाज़ियाबाद"],
  ["faridabad", "फरीदाबाद", "फ़रीदाबाद"],
  ["mumbai", "मुंबई"],
  ["pune", "पुणे"],
  ["bangalore", "bengaluru", "बेंगलुरु"],
  ["hyderabad", "हैदराबाद"],
  ["chennai", "चेन्नई"],
  ["kolkata", "कोलकाता"],
  ["jaipur", "जयपुर"],
].map((names) => names.map((name) => name.normalize("NFC")));
