// EEA countries currently available for Stripe account onboarding.
// Iceland remains part of the EEA card-pricing region, but is not currently
// listed as a supported Stripe account country.
export const EEA_PAYOUT_COUNTRY_CODES = [
  "AT","BE","BG","HR","CY","CZ","DK","EE","FI","FR","DE","GR","HU","IE",
  "IT","LV","LI","LT","LU","MT","NL","NO","PL","PT","RO","SK","SI","ES","SE",
] as const;

// Full EEA membership, used only to recognise EEA card-origin pricing.
export const EEA_CARD_COUNTRY_CODES = [
  ...EEA_PAYOUT_COUNTRY_CODES,
  "IS",
] as const;

type TesterTipPayoutCountryOption = readonly [code: string, name: string];
type TesterTipPayoutCountryGroup = {
  readonly label: string;
  readonly countries: readonly TesterTipPayoutCountryOption[];
};

export const TESTER_TIP_PAYOUT_COUNTRY_GROUPS: readonly TesterTipPayoutCountryGroup[] = [
  { label: "United Kingdom", countries: [["GB", "United Kingdom"]] },
  {
    label: "EEA / Europe",
    countries: [
      ["AT", "Austria"], ["BE", "Belgium"], ["BG", "Bulgaria"], ["HR", "Croatia"],
      ["CY", "Cyprus"], ["CZ", "Czechia"], ["DK", "Denmark"], ["EE", "Estonia"],
      ["FI", "Finland"], ["FR", "France"], ["DE", "Germany"], ["GR", "Greece"],
      ["HU", "Hungary"], ["IE", "Ireland"], ["IT", "Italy"],
      ["LV", "Latvia"], ["LI", "Liechtenstein"], ["LT", "Lithuania"],
      ["LU", "Luxembourg"], ["MT", "Malta"], ["NL", "Netherlands"], ["NO", "Norway"],
      ["PL", "Poland"], ["PT", "Portugal"], ["RO", "Romania"], ["SK", "Slovakia"],
      ["SI", "Slovenia"], ["ES", "Spain"], ["SE", "Sweden"],
    ],
  },
  { label: "United States", countries: [["US", "United States"]] },
  { label: "Canada", countries: [["CA", "Canada"]] },
] as const;

export const TESTER_TIP_PAYOUT_COUNTRIES = TESTER_TIP_PAYOUT_COUNTRY_GROUPS.flatMap(
  group => group.countries.map(([code]) => code),
);
