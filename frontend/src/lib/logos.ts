/** Where the logo of a fund house, bank or company comes from. The pictures belong to their owners and are only linked to. */

// A fixed version each, so a picture can't change by itself
const BANKS = "https://cdn.jsdelivr.net/gh/praveenpuglia/indian-banks@3f23351ce2262900e645d5ba6e9eee052847ce01/assets/logos";
const BRANDS = "https://cdn.jsdelivr.net/npm/@thesvg/static@4.1.8/dist/svg";
const BRANDFETCH = "https://cdn.brandfetch.io";

/** Names of banks, with the start of their IFSC code. A bank's fund house uses the same mark. */
const BANK_MARKS: [RegExp, string][] = [
  [/\bhdfc\b/i, "hdfc"],
  [/\b(sbi|state bank of india)\b/i, "sbin"],
  [/\bicici\b|^bharat 22\b/i, "icic"],
  [/\bkotak\b/i, "kkbk"],
  [/\baxis\b/i, "utib"],
  [/\bbandhan\b|^idfc fixed term/i, "bdbl"], // the fund house that was IDFC's
  [/\bidfc\b/i, "idfb"],
  [/\bindusind\b/i, "indb"],
  [/\byes bank\b/i, "yesb"],
  [/\b(pnb|punjab national bank)\b/i, "punb"],
  [/\b(bank of baroda|baroda bnp paribas)\b/i, "barb"],
  [/\bbank of india\b/i, "bkid"], // after the State Bank of India, before the Union Bank
  [/\bcanara\b/i, "cnrb"],
  [/\bunion bank\b|^union (?!pacific)/i, "ubin"],
  [/\bindian bank\b/i, "idib"],
  [/\bindian overseas bank\b/i, "ioba"],
  [/\bcentral bank of india\b/i, "cbin"],
  [/\bbank of maharashtra\b/i, "mahb"],
  [/\buco bank\b/i, "ucba"],
  [/\bpunjab (and|&) sind\b/i, "psib"],
  [/\bidbi\b/i, "ibkl"],
  [/\bfederal bank\b/i, "fdrl"],
  [/\bsouth indian bank\b/i, "sibl"],
  [/\bkarur vysya\b/i, "kvbl"],
  [/\bkarnataka bank\b/i, "karb"],
  [/\bcity union\b/i, "ciub"],
  [/\bcsb bank\b/i, "csbk"],
  [/\bdcb bank\b/i, "dcbl"],
  [/\brbl\b/i, "ratn"],
  [/\btamilnad mercantile\b/i, "tmbl"],
  [/\bdhanlaxmi|dhanalakshmi\b/i, "dlxb"],
  [/\bjammu (and|&) kashmir bank\b/i, "jaka"],
  [/\bau small\b/i, "aubl"],
  [/\bequitas\b/i, "esfb"],
  [/\bujjivan\b/i, "ujvn"],
  [/\besaf\b/i, "esmf"],
  [/\bjana small\b/i, "jsfb"],
  [/\bsuryoday\b/i, "sury"],
  [/\butkarsh\b/i, "utks"],
  [/\bunity small\b/i, "unba"],
  [/\bpaytm\b/i, "pytm"],
  [/\bindia post|post office\b/i, "ipos"],
  [/\bstandard chartered\b/i, "scbl"],
  [/\bcitibank\b/i, "citi"],
  [/\bdeutsche bank\b/i, "deut"],
  [/\bdbs\b/i, "dbss"],
  [/\bhsbc\b/i, "hsbc"],
];

/** A folder of thesvg, with the picture in it unless that is the default one. */
const BRAND_MARKS: [RegExp, string][] = [
  [/\b(tata consultancy|tcs)\b/i, "tata-consultancy-services"],
  [/\btata\b/i, "tata"],
  [/\btech mahindra\b/i, "tech-mahindra"],
  [/\bmahindra (?!manulife)/i, "mahindra"],
  [/\breliance industries\b/i, "reliance-industries-limited"],
  [/\binfosys\b/i, "infosys"],
  [/\bwipro\b/i, "wipro"],
  [/\bhcl tech/i, "hcl"],
  [/\bairtel\b/i, "airtel"],
  [/\bmaruti suzuki\b/i, "maruti-suzuki"],
  [/\bbajaj auto\b/i, "bajaj-auto"],
  [/\bzerodha\b/i, "zerodha"],
  [/\bjio\b(?! ?(blackrock|financial))/i, "jio"],
  [/\bvodafone\b/i, "vodafone"],
  [/\b(american express|amex)\b/i, "american-express"],
  [/\bphonepe\b/i, "phonepe"],
  [/\b(google pay|gpay)\b/i, "google-pay"],
  // What people pay for every month
  [/\bnetflix\b/i, "netflix"],
  [/\bspotify\b/i, "spotify"],
  [/\byoutube\b/i, "youtube"],
  [/\b(amazon )?prime( video)?$/i, "amazon-prime"],
  [/\baudible\b/i, "audible"],
  [/\bamazon\b/i, "amazon/icon"],
  [/\bicloud\b/i, "icloud"],
  [/\bapple\b/i, "apple/dark"],
  [/\bgoogle one\b/i, "google-one"],
  [/\bgoogle\b/i, "google"],
  [/\bmicrosoft\b/i, "microsoft"],
  [/\b(openai|chatgpt)\b/i, "openai"],
  [/\bclaude\b/i, "claude"],
  [/\badobe\b/i, "adobe"],
  [/\bcanva\b/i, "canva"],
  [/\blinkedin\b/i, "linkedin"],
  [/\bplaystation\b/i, "playstation"],
  [/\bxbox\b/i, "xbox"],
  [/\bswiggy\b/i, "swiggy"],
];

/**
 * Fund houses by the website that AMFI lists for them, or an ISIN. Not every fund house has a square mark at Brandfetch,
 * so the company behind it can come second, and a picture on the house's own website can stand in. Funds are found by their names too, which don't always start with the house.
 */
const FUND_HOUSES: [RegExp, ...string[]][] = [
  [/\baditya birla\b/i, "mutualfund.adityabirlacapital.com"],
  // Brandfetch shows nothing for its website or its listed company, so its own icon comes first. Older funds are still called Reliance.
  [/\b(nippon ?(india|amc|life india)|nip ind|cpse etf)\b|^reliance .*\b(fund|plan|series|fof|scheme)\b/i, "https://mf.nipponindiaim.com/SiteCollectionImages/SiteImages/favicon.ico", "nipponindiaim.com", "INE298J01013"],
  [/\buti\b/i, "utimf.com"],
  [/\bdsp\b/i, "dspim.com"],
  [/\b(franklin|templeton)\b/i, "franklintempletonindia.com"],
  [/\b(edelweiss|edelamc)\b|^bharat bond\b/i, "edelweissmf.com"],
  [/\bmirae(amc)?\b/i, "miraeassetmf.co.in"],
  [/\bsundaram\b/i, "sundarammutual.com"],
  [/\binvesco\b/i, "invescomutualfund.com"],
  [/\bmotilal(amc)?\b/i, "motilaloswalmf.com", "motilaloswalgroup.com"],
  [/\blic (mutual|mf)\b/i, "licmf.com"],
  [/\bgroww\b/i, "growwmf.in", "groww.in"],
  [/\bpgim\b/i, "pgimindia.com", "pgim.com"],
  [/\bjm financial\b|^jm /i, "jmfinancialmf.com"],
  [/\b360 one\b/i, "360.one"], // before quant, for its Quant Fund
  [/\bquantum\b/i, "quantumamc.com"],
  [/\bquant\b/i, "quantmutual.com"],
  [/\bmahindra ?manulife\b/i, "mahindramanulife.com"],
  [/\biti mutual\b|^iti /i, "itiamc.com"],
  [/\bbajaj finserv\b/i, "bajajamc.com", "bajajfinserv.in"],
  [/\bwhiteoak\b/i, "whiteoakamc.com"],
  [/\bnavi\b/i, "navimutualfund.com", "navi.com"],
  [/\bwealth company\b/i, "wealthcompanyamc.in"],
  [/\btrust ?(mutual|mf)\b/i, "trustmf.com"],
  [/\bshriram\b/i, "shriramamc.in"],
  [/\btaurus\b/i, "taurusmutualfund.com"],
  [/\bjio ?blackrock\b/i, "jioblackrockamc.com"],
  [/\bhelios\b/i, "heliosmf.in"],
  [/\bsamco\b/i, "samcomf.com", "samco.in"],
  [/\b(ppfas|parag parikh)\b/i, "ppfas.com"],
  [/\babakkus\b/i, "abakkusmf.com"],
  [/\bangel one\b/i, "angelonemf.com", "angelone.in"],
  [/\balphagrep\b/i, "alphagrepmf.ai"],
  [/^choice\b/i, "choicemf.com", "choiceindia.com"],
  [/\bcapitalmind\b/i, "capitalmindmf.com"],
  [/\bold bridge\b/i, "oldbridgemf.com"],
  [/\bcarnelian\b/i, "carnelianmf.com"],
  [/\bask mutual\b|^ASK /, "askmutualfund.com"],
  [/\bunifi\b/i, "unifimf.com"],
  [/\bmonarch\b/i, "monarchamc.in"],
  [/\bnj (mutual|mf)\b|^NJ /, "njmutualfund.com"],
];

const find = (list: [RegExp, ...string[]][], name: string) => list.find(([words]) => words.test(name))?.slice(1) as string[] | undefined;

/** The places to look for a logo, best first. Brandfetch has most of them, but only answers with a client ID. */
export function logoAddresses(name: string, isin?: string | null, clientId?: string | null): string[] {
  const bank = find(BANK_MARKS, name)?.[0];
  const brand = find(BRAND_MARKS, name)?.[0];
  const house = find(FUND_HOUSES, name) ?? [];
  const own = house.filter((place) => place.startsWith("https://"));
  const places = [isin, ...house.filter((place) => !own.includes(place))]
    .filter((place): place is string => !!place && !!clientId)
    .map((place) => `${BRANDFETCH}/${place.includes(".") ? "domain" : "isin"}/${place}`);
  // Some have only a mark for light backgrounds, which Brandfetch calls dark, and some only a wide logo
  const picture = (kind: string) => places.map((place) => `${place}/${kind}?c=${encodeURIComponent(clientId!)}`);
  return [
    bank && `${BANKS}/${bank}/symbol.svg`,
    brand && `${BRANDS}/${brand.includes("/") ? brand : `${brand}/default`}.svg`,
    ...own,
    ...picture("w/96/h/96/fallback/404/icon"),
    ...picture("w/96/h/96/theme/dark/fallback/404/icon"),
    ...picture("w/192/h/96/theme/dark/fallback/404/logo"),
  ].filter((address): address is string => !!address);
}

/** Two letters for when there is no logo, such as "PP" for PPFAS and "EM" for Edelweiss Mutual Fund. */
export function initialsOf(name: string): string {
  const words = name
    .replace(/[^\p{L}\p{N} ]/gu, " ")
    .split(/\s+/)
    .filter(Boolean);
  const [first = "?", second] = words;
  return (second ? first[0] + second[0] : first.slice(0, 2)).toUpperCase();
}
