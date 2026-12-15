export const EEA_COUNTRY_CODES = [
  "AT","BE","BG","HR","CY","CZ","DK","EE","FI","FR","DE","GR","HU","IS","IE",
  "IT","LV","LI","LT","LU","MT","NL","NO","PL","PT","RO","SK","SI","ES","SE",
] as const;

export const TESTER_TIP_PAYOUT_COUNTRY_GROUPS = [
  { label: "United Kingdom", countries: [["GB", "United Kingdom"]] },
  {
    label: "EEA / Europe",
    countries: [
      ["AT", "Austria"], ["BE", "Belgium"], ["BG", "Bulgaria"], ["HR", "Croatia"],
      ["CY", "Cyprus"], ["CZ", "Czechia"], ["DK", "Denmark"], ["EE", "Estonia"],
      ["FI", "Finland"], ["FR", "France"], ["DE", "Germany"], ["GR", "Greece"],
      ["HU", "Hungary"], ["IS", "Iceland"], ["IE", "Ireland"], ["IT", "Italy"],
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
