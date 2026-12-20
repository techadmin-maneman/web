// The city a pincode is in, by India Post's district (docs/decisions/0424-a-city-with-no-pincode.md): the directory
// names districts, and people name cities. A district is called by its own name but where the city people would say is
// another, as Gurugram district is Gurgaon. Where we hold a pincode, its city in the service area wins over this.

/** A district as the directory names it, in capitals, with its state. */
export interface District {
  readonly district: string;
  readonly state: string;
}

/** A city anyone in India may be in, and its state. */
export interface IndiaCity {
  readonly name: string;
  readonly state: string;
}

/** Every district of the state is one city. */
const ONE_CITY_STATES: Readonly<Record<string, string>> = { DELHI: "Delhi", GOA: "Goa" };

/** The districts whose city goes by another name, by state. */
const CITY_OF_DISTRICT: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  "ANDHRA PRADESH": {
    "EAST GODAVARI": "Rajahmundry",
    NTR: "Vijayawada",
    "SPSR NELLORE": "Nellore",
    VISAKHAPATANAM: "Visakhapatnam",
    "Y.S.R.": "Kadapa",
  },
  ASSAM: { "KAMRUP METRO": "Guwahati" },
  BIHAR: { "KAIMUR (BHABUA)": "Kaimur" },
  GUJARAT: { AHMADABAD: "Ahmedabad", KACHCHH: "Kutch", MAHESANA: "Mehsana" },
  HARYANA: { GURUGRAM: "Gurgaon" },
  JHARKHAND: { "EAST SINGHBUM": "Jamshedpur" },
  KARNATAKA: {
    "BENGALURU URBAN": "Bengaluru",
    "DAKSHINA KANNADA": "Mangaluru",
    DHARWAD: "Hubballi-Dharwad",
  },
  KERALA: { ERNAKULAM: "Kochi" },
  MAHARASHTRA: { "MUMBAI SUBURBAN": "Mumbai" },
  MANIPUR: { "IMPHAL EAST": "Imphal", "IMPHAL WEST": "Imphal" },
  MEGHALAYA: { "EAST KHASI HILLS": "Shillong" },
  ODISHA: { KHORDHA: "Bhubaneswar" },
  PUDUCHERRY: { PONDICHERRY: "Puducherry" },
  PUNJAB: { "S.A.S NAGAR": "Mohali", "SHAHID BHAGAT SINGH NAGAR": "Nawanshahr" },
  SIKKIM: { "EAST DISTRICT": "Gangtok" },
  "TAMIL NADU": { "THE NILGIRIS": "Ooty", TUTICORIN: "Thoothukudi" },
  TRIPURA: { "WEST TRIPURA": "Agartala" },
  "UTTAR PRADESH": {
    "GAUTAM BUDDHA NAGAR": "Noida",
    "KANPUR DEHAT": "Kanpur",
    "KANPUR NAGAR": "Kanpur",
  },
  UTTARAKHAND: { "UDAM SINGH NAGAR": "Rudrapur" },
  "WEST BENGAL": {
    "24 PARAGANAS NORTH": "North 24 Parganas",
    "24 PARAGANAS SOUTH": "South 24 Parganas",
    DARJEELING: "Siliguri",
    "PASCHIM BARDHAMAN": "Asansol-Durgapur",
  },
};

/** The smaller of two places of one name: its city says its state too, so each name is one place. */
const SAME_NAME: ReadonlySet<string> = new Set([
  "BIHAR|AURANGABAD",
  "HIMACHAL PRADESH|BILASPUR",
  "UTTAR PRADESH|BALRAMPUR",
  "UTTAR PRADESH|HAMIRPUR",
  "UTTAR PRADESH|PRATAPGARH",
]);

const SMALL_WORDS: ReadonlySet<string> = new Set(["and"]);

/** A name the directory spells in capitals, as a title: "JAMMU AND KASHMIR" → "Jammu and Kashmir". */
export const titledPlace = (name: string): string =>
  name
    .toLowerCase()
    .split(" ")
    .map((word) => (SMALL_WORDS.has(word) ? word : word.replace(/\b\p{L}/gu, (letter) => letter.toUpperCase())))
    .join(" ");

/** The city of a district, as people say it: Gurugram's is Gurgaon, Pune's is Pune. */
export function cityOfDistrict({ district, state }: District): string {
  const said = ONE_CITY_STATES[state] ?? CITY_OF_DISTRICT[state]?.[district];
  if (said !== undefined) return said;
  const own = titledPlace(district);
  return SAME_NAME.has(`${state}|${district}`) ? `${own}, ${titledPlace(state)}` : own;
}

/**
 * The districts a city's name may stand for, as the directory spells them: "Gurgaon" for GURUGRAM, "Aurangabad, Bihar"
 * for AURANGABAD. Where one is found, cityOfDistrict says whether it is that city's. None for a state that is one city.
 */
export function districtsCalled(city: string): string[] {
  const renamed = Object.values(CITY_OF_DISTRICT).flatMap((districts) =>
    Object.keys(districts).filter((district) => districts[district] === city),
  );
  const [own = city] = city.split(", ");
  return [...renamed, own.toUpperCase()];
}

/** The states that are one city, as cities. */
export const ONE_CITY: readonly IndiaCity[] = Object.entries(ONE_CITY_STATES).map(([state, name]) => ({
  name,
  state: titledPlace(state),
}));

/** The cities these districts are in, each once, by name. */
export function citiesOf(districts: readonly District[]): IndiaCity[] {
  const byName = new Map(
    districts.map((each) => [cityOfDistrict(each), { name: cityOfDistrict(each), state: titledPlace(each.state) }]),
  );
  return [...byName.values()].toSorted((a, b) => a.name.localeCompare(b.name));
}
