"use client";

import { useCallback, useState } from "react";

import { Button, ButtonLink } from "@/components/ui/Button";
import { formControl } from "@/components/ui/Form";
import { Modal } from "@/components/ui/Modal";
import { ACADEMIC_COUNTRY_NAME } from "@/lib/academicRequest";

/** Countries Lens Academic is not open to yet: choosing one explains that and keeps Australia. */
const OTHER_COUNTRIES = [
  "Afghanistan", "Albania", "Algeria", "Andorra", "Angola", "Antigua and Barbuda", "Argentina", "Armenia", "Austria",
  "Azerbaijan", "Bahamas", "Bahrain", "Bangladesh", "Barbados", "Belarus", "Belgium", "Belize", "Benin", "Bhutan",
  "Bolivia", "Bosnia and Herzegovina", "Botswana", "Brazil", "Brunei", "Bulgaria", "Burkina Faso", "Burundi",
  "Cambodia", "Cameroon", "Canada", "Cape Verde", "Central African Republic", "Chad", "Chile", "China", "Colombia",
  "Comoros", "Congo", "Costa Rica", "Côte d'Ivoire", "Croatia", "Cuba", "Cyprus", "Czechia",
  "Democratic Republic of the Congo", "Denmark", "Djibouti", "Dominica", "Dominican Republic", "Ecuador", "Egypt",
  "El Salvador", "Equatorial Guinea", "Eritrea", "Estonia", "Eswatini", "Ethiopia", "Fiji", "Finland", "France",
  "Gabon", "Gambia", "Georgia", "Germany", "Ghana", "Greece", "Grenada", "Guatemala", "Guinea", "Guinea-Bissau",
  "Guyana", "Haiti", "Honduras", "Hong Kong", "Hungary", "Iceland", "India", "Indonesia", "Iran", "Iraq", "Ireland",
  "Israel", "Italy", "Jamaica", "Japan", "Jordan", "Kazakhstan", "Kenya", "Kiribati", "Kosovo", "Kuwait",
  "Kyrgyzstan", "Laos", "Latvia", "Lebanon", "Lesotho", "Liberia", "Libya", "Liechtenstein", "Lithuania",
  "Luxembourg", "Macao", "Madagascar", "Malawi", "Malaysia", "Maldives", "Mali", "Malta", "Marshall Islands",
  "Mauritania", "Mauritius", "Mexico", "Micronesia", "Moldova", "Monaco", "Mongolia", "Montenegro", "Morocco",
  "Mozambique", "Myanmar", "Namibia", "Nauru", "Nepal", "Netherlands", "New Zealand", "Nicaragua", "Niger",
  "Nigeria", "North Korea", "North Macedonia", "Norway", "Oman", "Pakistan", "Palau", "Palestine", "Panama",
  "Papua New Guinea", "Paraguay", "Peru", "Philippines", "Poland", "Portugal", "Qatar", "Romania", "Russia",
  "Rwanda", "Saint Kitts and Nevis", "Saint Lucia", "Saint Vincent and the Grenadines", "Samoa", "San Marino",
  "São Tomé and Príncipe", "Saudi Arabia", "Senegal", "Serbia", "Seychelles", "Sierra Leone", "Singapore",
  "Slovakia", "Slovenia", "Solomon Islands", "Somalia", "South Africa", "South Korea", "South Sudan", "Spain",
  "Sri Lanka", "Sudan", "Suriname", "Sweden", "Switzerland", "Syria", "Taiwan", "Tajikistan", "Tanzania",
  "Thailand", "Timor-Leste", "Togo", "Tonga", "Trinidad and Tobago", "Tunisia", "Türkiye", "Turkmenistan", "Tuvalu",
  "Uganda", "Ukraine", "United Arab Emirates", "United Kingdom", "United States", "Uruguay", "Uzbekistan",
  "Vanuatu", "Vatican City", "Venezuela", "Vietnam", "Yemen", "Zambia", "Zimbabwe",
];

/**
 * Country on the Lens Academic request: locked to Australia. Picking another country opens a note that it isn't
 * eligible yet, and the field stays on Australia (the server refuses any other country too).
 */
export function CountryField() {
  const [notYet, setNotYet] = useState<string | null>(null);
  const close = useCallback(() => setNotYet(null), []);

  return (
    <>
      <select
        id="country"
        name="country"
        className={formControl}
        value={ACADEMIC_COUNTRY_NAME}
        onChange={(e) => {
          if (e.target.value !== ACADEMIC_COUNTRY_NAME) setNotYet(e.target.value);
        }}
      >
        <option value={ACADEMIC_COUNTRY_NAME}>{ACADEMIC_COUNTRY_NAME}</option>
        <optgroup label="Not available yet">
          {OTHER_COUNTRIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </optgroup>
      </select>

      {notYet && (
        <Modal onClose={close} className="w-[min(92vw,460px)]">
          <h2 className="font-heading text-[19px] font-bold text-text-main">Not available in {notYet} yet</h2>
          <p className="mt-3 text-[14px] leading-[1.7] text-text-muted">
            {`Lens Academic is open to Australian universities and academic institutions only for now, so institutions in ${notYet} aren't eligible yet. We plan to open more countries; contact us if you'd like to hear when.`}
          </p>
          <div className="mt-5 flex flex-wrap justify-end gap-3">
            <ButtonLink href="/contact" variant="secondary">
              Contact us
            </ButtonLink>
            <Button type="button" onClick={close}>
              OK
            </Button>
          </div>
        </Modal>
      )}
    </>
  );
}
