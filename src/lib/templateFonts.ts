import {
  DM_Sans,
  EB_Garamond,
  Fraunces,
  Lato,
  Libre_Baskerville,
  Lora,
  Merriweather,
  Montserrat,
  Newsreader,
  Playfair_Display,
  Plus_Jakarta_Sans,
  Source_Sans_3,
  Source_Serif_4,
} from "next/font/google";

/**
 * The template fonts (contract 13zz11, look fields), self-hosted by next/font so readers' browsers never call Google.
 * Outfit and Inter are the site's own fonts, loaded in the root layout. None is preloaded: a browser downloads a
 * font only on a page that uses it. Each sets a CSS variable named in templateDocument.ts (fontVariable).
 */
// next/font reads these options at build time, so each call spells them out (no shared object or spread).
const plusJakarta = Plus_Jakarta_Sans({ subsets: ["latin"], display: "swap", preload: false, variable: "--font-tpl-plus-jakarta-sans" });
const dmSans = DM_Sans({ subsets: ["latin"], display: "swap", preload: false, variable: "--font-tpl-dm-sans" });
const sourceSans = Source_Sans_3({ subsets: ["latin"], display: "swap", preload: false, variable: "--font-tpl-source-sans-3" });
const lato = Lato({ subsets: ["latin"], display: "swap", preload: false, weight: ["400", "700", "900"], variable: "--font-tpl-lato" });
const montserrat = Montserrat({ subsets: ["latin"], display: "swap", preload: false, variable: "--font-tpl-montserrat" });
const playfair = Playfair_Display({ subsets: ["latin"], display: "swap", preload: false, variable: "--font-tpl-playfair-display" });
const lora = Lora({ subsets: ["latin"], display: "swap", preload: false, variable: "--font-tpl-lora" });
const merriweather = Merriweather({ subsets: ["latin"], display: "swap", preload: false, variable: "--font-tpl-merriweather" });
const sourceSerif = Source_Serif_4({ subsets: ["latin"], display: "swap", preload: false, variable: "--font-tpl-source-serif-4" });
const newsreader = Newsreader({ subsets: ["latin"], display: "swap", preload: false, variable: "--font-tpl-newsreader" });
const fraunces = Fraunces({ subsets: ["latin"], display: "swap", preload: false, variable: "--font-tpl-fraunces" });
const ebGaramond = EB_Garamond({ subsets: ["latin"], display: "swap", preload: false, variable: "--font-tpl-eb-garamond" });
const libreBaskerville = Libre_Baskerville({ subsets: ["latin"], display: "swap", preload: false, variable: "--font-tpl-libre-baskerville" });

/** The class names that define every template font variable; set once on <html>. */
export const templateFontVariables = [
  plusJakarta,
  dmSans,
  sourceSans,
  lato,
  montserrat,
  playfair,
  lora,
  merriweather,
  sourceSerif,
  newsreader,
  fraunces,
  ebGaramond,
  libreBaskerville,
]
  .map((f) => f.variable)
  .join(" ");
